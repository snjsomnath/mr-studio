#!/usr/bin/env node

import { randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { arg, serverOptions } from './cli-config.ts';
import { createServer, SERVER_VERSION } from './server.ts';

const MCP_PATH = '/mcp';
const MAX_SESSIONS = 64;

interface Session {
  server: McpServer;
  transport: StreamableHTTPServerTransport;
}

export interface HttpServerOptions {
  apiKey?: string;
  host?: string;
  port?: number;
  project?: string;
  core?: string;
}

export interface RunningHttpServer {
  address: AddressInfo;
  close(): Promise<void>;
}

function respond(res: ServerResponse, status: number, message: string): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify({ error: message }));
}

function keyMatches(provided: string | undefined, expected: string): boolean {
  if (provided === undefined) return false;
  const actual = Buffer.from(provided);
  const wanted = Buffer.from(expected);
  return actual.length === wanted.length && timingSafeEqual(actual, wanted);
}

function apiKey(options: HttpServerOptions): string {
  const key = options.apiKey ?? process.env.MRSTUDIO_MCP_API_KEY;
  if (!key || Buffer.byteLength(key) < 32) {
    throw new Error('Set MRSTUDIO_MCP_API_KEY to a secret of at least 32 bytes before starting the HTTP server.');
  }
  return key;
}

export async function listenHttpServer(options: HttpServerOptions = {}): Promise<RunningHttpServer> {
  const key = apiKey(options);
  const host = options.host ?? process.env.MRSTUDIO_MCP_HTTP_HOST ?? '127.0.0.1';
  const port = options.port ?? Number(process.env.MRSTUDIO_MCP_HTTP_PORT ?? 3333);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('The MCP HTTP port must be an integer from 0 to 65535.');

  const configured = serverOptions();
  const mcpOptions = {
    ...configured,
    project: options.project ?? configured.project,
    core: options.core ?? configured.core,
    developer: false,
    restrictProjectPaths: true,
  };
  const sessions = new Map<string, Session>();

  const newSession = async (): Promise<Session> => {
    if (sessions.size >= MAX_SESSIONS) throw new Error('Too many active MCP sessions.');
    let session: Session | undefined;
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: randomUUID,
      onsessioninitialized: (id) => {
        if (!session) throw new Error('MCP session was initialized before its server was ready.');
        sessions.set(id, session);
      },
      onsessionclosed: (id) => {
        sessions.delete(id);
      },
    });
    const { server } = createServer(mcpOptions);
    session = { server, transport };
    await server.connect(transport);
    return session;
  };

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (!keyMatches(typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'] : undefined, key)) {
      respond(res, 401, 'Unauthorized');
      return;
    }

    let pathname: string;
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      respond(res, 400, 'Invalid request URL');
      return;
    }
    if (pathname !== MCP_PATH) {
      respond(res, 404, 'Not found');
      return;
    }
    if (!['POST', 'GET', 'DELETE'].includes(req.method ?? '')) {
      res.setHeader('allow', 'POST, GET, DELETE');
      respond(res, 405, 'Method not allowed');
      return;
    }

    const header = req.headers['mcp-session-id'];
    if (Array.isArray(header)) {
      respond(res, 400, 'Invalid MCP session ID');
      return;
    }
    let session: Session | undefined;
    if (header) {
      session = sessions.get(header);
      if (!session) {
        respond(res, 404, 'Unknown MCP session');
        return;
      }
    } else {
      if (req.method !== 'POST') {
        respond(res, 400, 'An MCP session ID is required');
        return;
      }
      try {
        session = await newSession();
      } catch (error) {
        respond(res, 503, error instanceof Error ? error.message : 'Could not create MCP session');
        return;
      }
    }

    try {
      await session.transport.handleRequest(req, res);
    } catch (error) {
      console.error(`mrstudio-mcp HTTP request failed: ${error instanceof Error ? error.message : String(error)}`);
      if (res.headersSent) res.destroy();
      else respond(res, 500, 'MCP request failed');
    } finally {
      if (!session.transport.sessionId) {
        await session.transport.close();
        await session.server.close();
      }
    }
  };

  const http = createHttpServer((req, res) => {
    void handle(req, res);
  });
  const listening = once(http, 'listening');
  http.listen(port, host);
  await listening;
  const address = http.address();
  if (!address || typeof address === 'string') throw new Error('MCP HTTP server did not bind to a TCP address.');

  return {
    address,
    async close() {
      await Promise.all([...sessions.values()].map(({ transport, server }) => Promise.all([transport.close(), server.close()])));
      http.close();
      await once(http, 'close');
    },
  };
}

async function main(): Promise<void> {
  if (process.argv.includes('--version')) {
    console.log(SERVER_VERSION);
    return;
  }
  if (process.argv.includes('--help')) {
    console.log(`mrstudio-mcp-http [--project <folder>] [--core <checkout>] [--host <address>] [--port <port>]
Runs MR Studio MCP over Streamable HTTP at /mcp.
Requires MRSTUDIO_MCP_API_KEY (at least 32 bytes); x-api-key is checked on every request.
Defaults to 127.0.0.1:3333. Tools are confined to the project folder.
Use a TLS tunnel or reverse proxy for remote access.`);
    return;
  }
  const running = await listenHttpServer({
    ...serverOptions(),
    host: arg('host') ?? process.env.MRSTUDIO_MCP_HTTP_HOST,
    port: arg('port') === undefined ? undefined : Number(arg('port')),
  });
  console.error(`mrstudio-mcp ${SERVER_VERSION}: Streamable HTTP at http://${running.address.address}:${running.address.port}${MCP_PATH}`);
  const shutdown = () => {
    void running.close().catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { listenHttpServer } from '../src/http.ts';

const API_KEY = 'test-key-with-at-least-thirty-two-bytes';

test('Streamable HTTP authenticates and reuses the table-creation tools', async () => {
  const project = mkdtempSync(join(tmpdir(), 'mrstudio-mcp-http-'));
  const outside = mkdtempSync(join(tmpdir(), 'mrstudio-mcp-http-outside-'));
  const running = await listenHttpServer({ apiKey: API_KEY, host: '127.0.0.1', port: 0, project });
  const url = new URL(`http://127.0.0.1:${running.address.port}/mcp`);
  const client = new Client({ name: 'test', version: '0.0.0' });
  try {
    const unauthorized = await fetch(url, { method: 'POST', body: '{}' });
    assert.equal(unauthorized.status, 401);

    await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { 'x-api-key': API_KEY } } }));
    const { tools } = await client.listTools();
    assert.ok(tools.some((tool) => tool.name === 'start_table'));
    assert.ok(tools.some((tool) => tool.name === 'read_doc'));

    const invalid = await client.callTool({ name: 'start_table', arguments: { dir: 'invalid' } });
    assert.equal(invalid.isError, true);
    assert.equal(existsSync(join(project, 'invalid', 'site.json')), false);

    const escaped = await client.callTool({
      name: 'start_table',
      arguments: { dir: '../outside', name: 'Outside', lon: 11.97, lat: 57.7, timezone: 'Europe/Stockholm' },
    });
    assert.equal(escaped.isError, true);
    assert.equal(existsSync(join(outside, 'site.json')), false);
    mkdirSync(join(outside, 'linked'), { recursive: true });
    symlinkSync(join(outside, 'linked'), join(project, 'escape'));
    const symlinkEscape = await client.callTool({
      name: 'start_table',
      arguments: { dir: 'escape/site', name: 'Outside', lon: 11.97, lat: 57.7, timezone: 'Europe/Stockholm' },
    });
    assert.equal(symlinkEscape.isError, true);
    assert.equal(existsSync(join(outside, 'linked', 'site', 'site.json')), false);

    const created = await client.callTool({
      name: 'start_table',
      arguments: {
        dir: 'haga',
        name: 'Haga',
        lon: 11.97,
        lat: 57.7,
        width_m: 1000,
        height_m: 600,
        timezone: 'Europe/Stockholm',
      },
    });
    assert.equal(created.isError, undefined);
    assert.equal((created.structuredContent as { ok?: boolean }).ok, true);
    assert.ok(existsSync(join(project, 'haga', 'site.json')));
  } finally {
    await client.close();
    await running.close();
    rmSync(project, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

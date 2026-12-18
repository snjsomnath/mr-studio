#!/usr/bin/env node
// mrstudio-mcp: the MR Studio MCP server over stdio.
//
//   mrstudio-mcp [--project <folder>] [--core <mr-studio checkout>] [--developer]
//
// --project  folder that relative site paths are resolved against (default: the working folder,
//            or the app's tables folder when a desktop client starts the server in home or /)
// --core     read layers and docs from a core checkout instead of the built-in snapshot
// --developer     also list the tools for code layers, services, feeds and the starter pack (#863)

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import { appTablesFolder, serverOptions } from './cli-config.ts';
import { createServer, SERVER_VERSION } from './server.ts';

async function main() {
  if (process.argv.includes('--version')) {
    console.log(SERVER_VERSION);
    return;
  }
  if (process.argv.includes('--help')) {
    console.log(`mrstudio-mcp [--project <folder>] [--core <mr-studio checkout>] [--developer]
Runs the MR Studio MCP server on stdio.
--developer lists the tools for code layers, services, feeds and the starter pack too.
Without --project it works in the current folder, or in ${appTablesFolder()} when started from the home folder.
Setup for each AI app: https://github.com/snjsomnath/mr-studio/blob/main/docs/MCP.md`);
    return;
  }
  const { server, catalog } = createServer(serverOptions());
  await server.connect(new StdioServerTransport());
  // stdout carries the protocol; logs go to stderr.
  console.error(`mrstudio-mcp ${SERVER_VERSION}: core ${catalog.version} (${catalog.source}${catalog.root ? ` at ${catalog.root}` : ''}), ${catalog.layers.length} layers`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

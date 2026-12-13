// The MR Studio MCP server: tools, prompts and resources over one core catalog.
// The tools live in ./tools, one file per family; this file puts them together.

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import type { Catalog } from './core.ts';
import { createKit, type ServerOptions } from './tools/kit.ts';
import { registerKnowledge } from './tools/knowledge.ts';
import { registerCapabilities } from './tools/capability-tools.ts';
import { registerExperiences } from './tools/experience-tools.ts';
import { registerTables } from './tools/table-tools.ts';
import { registerAddAndSet, registerDataAndPlaces, registerGroupsAndLooks } from './tools/layer-tools.ts';
import { registerChecks, registerDataIn } from './tools/data-tools.ts';
import { registerLayerDevelopment, registerServicesAndFeeds } from './tools/developer-tools.ts';
import { registerRequests } from './tools/request-tools.ts';
import { registerEditTasks, registerKeepTasks, registerStartTasks } from './tools/task-tools.ts';
import { registerPrompts, registerResources } from './tools/resources.ts';

export { SERVER_VERSION, type ToolError } from './tools/result.ts';
export { TASK_ANNOTATIONS, TOOL_NAMES, type ServerOptions } from './tools/kit.ts';

export function createServer(options: ServerOptions = {}): { server: McpServer; catalog: Catalog } {
  const kit = createKit(options);
  // In this order: a client lists tools, prompts and resources as they were registered.
  for (const register of [
    registerKnowledge,
    registerCapabilities,
    registerExperiences,
    registerTables,
    registerAddAndSet,
    registerDataAndPlaces,
    registerGroupsAndLooks,
    registerDataIn,
    registerChecks,
    registerLayerDevelopment,
    registerServicesAndFeeds,
    registerRequests,
    registerStartTasks,
    registerEditTasks,
    registerKeepTasks,
    registerPrompts,
    registerResources,
  ]) {
    register(kit);
  }
  return { server: kit.server, catalog: kit.catalog };
}

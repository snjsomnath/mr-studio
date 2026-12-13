// What every tool answers with: the result shape, replies and refusals.

import { z } from 'zod';

import { type Catalog, type LayerEntry } from '../core.ts';
import { layerNeeds } from '../analyses.ts';
import { type Issue } from '../site.ts';

// The package version (the core release it was built with), stamped in by scripts/build.mjs.
declare const __MRSTUDIO_SERVER_VERSION__: string | undefined;
export const SERVER_VERSION = typeof __MRSTUDIO_SERVER_VERSION__ === 'string' ? __MRSTUDIO_SERVER_VERSION__ : '0.0.0-dev';

export type Content = { content: { type: 'text'; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };

/**
 * Why a tool refused, in one shape for every tool (#325): a code a model can branch on, the
 * message in words, whether trying again differently can work, and what to do next.
 */
export interface ToolError {
  code: string;
  message: string;
  recoverable: boolean;
  next: string[];
}

/** Every tool's result carries at least these; the rest of the fields are the tool's own. */
export const RESULT = z.looseObject({
  ok: z.boolean().describe('false: refused or failed, see error'),
  summary: z.string().describe('One line on what happened'),
  error: z
    .object({ code: z.string(), message: z.string(), recoverable: z.boolean(), next: z.array(z.string()) })
    .optional(),
});

/** Every tool's `site`: the table folder (#858). */
export const SITE = z.string().describe('Table folder (holds site.json)');

export const ISSUE = z.object({ level: z.enum(['error', 'warning', 'note']), path: z.string(), message: z.string() });

/**
 * The main tools' own result fields (#858), on top of RESULT, so a client can rely on them. Each is
 * optional because a tool answers differently per action or part; the description says when.
 */
export const OUTPUT: Record<string, z.ZodTypeAny> = {
  // get_table: by part. summary: name, data, library, scene, issues; files: files; full: library, scene, issues, manifest.
  get_table: RESULT.extend({
    name: z.string().optional(),
    library: z.array(z.looseObject({ id: z.string(), use: z.string(), name: z.string() })).optional(),
    scene: z.record(z.string(), z.unknown()).optional(),
    issues: z.array(ISSUE).optional(),
    files: z.array(z.looseObject({ path: z.string(), kind: z.string(), used_by: z.array(z.string()) })).optional(),
  }),
  check_table: RESULT.extend({
    valid: z.boolean().optional(),
    issues: z.array(ISSUE).optional(),
    cli: z.looseObject({ ran: z.boolean(), ok: z.boolean().optional() }).optional(),
  }),
  plan_experience: RESULT.extend({
    verdict: z.enum(['buildable', 'buildable_with_setup', 'partly_buildable', 'needs_development']).optional(),
    next: z.array(z.string()).optional(),
  }),
};

export function asFields(data: unknown): Record<string, unknown> {
  if (data === undefined) return {};
  if (data && typeof data === 'object' && !Array.isArray(data)) return data as Record<string, unknown>;
  return { result: data };
}

/** Compact JSON: indentation nearly doubles a result's tokens (get_table 34 KB pretty, 18 KB compact) and models read either (#857). */
export function text(summary: string, data?: unknown): string {
  return data === undefined ? summary : `${summary}\n\n${typeof data === 'string' ? data : JSON.stringify(data)}`;
}

export function reply(summary: string, data?: unknown): Content {
  return { content: [{ type: 'text', text: text(summary, data) }], structuredContent: { ok: true, summary, ...asFields(data) } };
}

export function fail(message: string, data?: unknown, how: Partial<Omit<ToolError, 'message'>> = {}): Content {
  const error: ToolError = { code: how.code ?? 'refused', message, recoverable: how.recoverable ?? true, next: how.next ?? [] };
  const next = error.next.length ? `\nNext: ${error.next.join(' ')}` : '';
  return {
    content: [{ type: 'text', text: text(`${message}${next}`, data) }],
    structuredContent: { ok: false, summary: message, error, ...asFields(data) },
    isError: true,
  };
}

export function counts(issues: Issue[]): string {
  const e = issues.filter((i) => i.level === 'error').length;
  const w = issues.filter((i) => i.level === 'warning').length;
  return e ? `${e} error${e > 1 ? 's' : ''}, ${w} warning${w === 1 ? '' : 's'}` : w ? `valid, ${w} warning${w > 1 ? 's' : ''}` : 'valid';
}

/** What `mrstudio import --json` answers. */
export interface ImportReport {
  ok?: boolean;
  error?: string;
  summary?: string;
  issues?: { severity: string; message: string; fix?: string }[];
  preview?: unknown;
  [key: string]: unknown;
}

export function layerSummary(l: LayerEntry, catalog: Catalog) {
  const m = l.manifest;
  return {
    use: l.use,
    name: m.name,
    description: m.description,
    origin: l.origin,
    category: m.category,
    analysis: m.analysis,
    needs: layerNeeds(m, catalog.analyses),
    controls: (m.controls ?? []).map((c) => c.id),
    tools: (m.tools ?? []).map((t) => t.id ?? t.type),
    panels: (m.panels ?? []).map((p) => p.id),
  };
}

export const noCli = () =>
  fail('The mrstudio command line is not on this computer, so data cannot be brought in from here.', undefined, {
    code: 'no_cli',
    next: ['Install or update the MR Studio app (it ships the command line inside it), then in the app use Settings, Command line, Install command line tool so terminals find mrstudio; or set MRSTUDIO_CLI to an mrstudio program.', "Or add the data in the editor's Data step or Data › Add data, then call get_table (part files)."],
  });
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- results of many shapes pass through the task tools
export const sc = (out: Content) => (out.structuredContent ?? {}) as Record<string, any>;
export const firstText = (out: Content) => out.content[0]?.text ?? '';

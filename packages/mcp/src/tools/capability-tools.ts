// Capabilities (#326): what MR Studio can do, from the code.

import { z } from 'zod';

import { closestIds, didYouMeanLine, rank, type Capability } from '../capabilities.ts';
import { suggest } from '../suggest.ts';
import { findLayer } from '../site.ts';
import type { Control } from '../../../sdk/src/types.ts';
import { reply, fail } from './result.ts';
import { type Kit } from './kit.ts';

export const brief = (c: Capability) => ({
  id: c.id,
  name: c.name,
  status: c.status,
  ...(c.use ? { use: c.use } : {}),
  purpose: c.purpose ?? c.summary,
  ...(c.questions.length ? { questions: c.questions } : {}),
  surfaces: c.surfaces,
  ...(c.interactions.length ? { interactions: c.interactions } : {}),
  ...(c.requires.length ? { requires: c.requires } : {}),
  ...(c.pairs_with.length ? { pairs_with: c.pairs_with } : {}),
  ...(c.limitations.length ? { limitations: c.limitations } : {}),
  evidence: c.evidence,
});
export const KINDS = ['layer', 'block', 'kernel', 'site', 'constraint'] as const;
export const STATUSES = ['available', 'needs_setup', 'planned', 'unsupported'] as const;

/** find_capabilities, describe_capability, suggest_features. */
export function registerCapabilities(kit: Kit): void {
  const { catalog, at, tool, hinted, signalsFor, cardsFor, capabilitiesFor } = kit;
  tool(
    'find_capabilities',
    {
      title: 'Find what MR Studio can do for a goal',
      description:
        'Search everything MR Studio can do (layers, building blocks, kernels, site features) and what it cannot (planned items, constraints) for a goal, question or idea in plain words, e.g. "help residents see how a new development changes sun and wind". Returns ranked capabilities, each with why it matched, its status from the code (available, needs_setup, planned, unsupported), what it needs (data, keys, services), what the table, controller and phones do, what it pairs with, and the files that prove it. Use it before proposing an experience; a planned or unsupported capability is a development request, never something to configure. With site, requirements say whether that site meets them.',
      inputSchema: {
        goal: z.string().optional().describe('What the people at the table should see, understand or do, in plain words'),
        kind: z.enum(KINDS).optional().describe('Only this kind'),
        surface: z.enum(['table', 'controller', 'phone']).optional().describe('Only capabilities that use this surface'),
        status: z.enum(STATUSES).optional().describe('Only this status'),
        site: z.string().optional().describe('Site folder: check requirements against its data and services'),
        limit: z.number().int().positive().max(50).optional().describe('How many (default 12; all when no goal)'),
      },
    },
    async ({ goal, kind, surface, status, site, limit }) => {
      let caps = capabilitiesFor(site);
      if (kind) caps = caps.filter((c) => c.kind === kind);
      if (surface) caps = caps.filter((c) => Boolean(c.surfaces[surface]));
      if (status) caps = caps.filter((c) => c.status === status);
      if (!goal) {
        const list = caps.slice(0, limit ?? caps.length).map(brief);
        return reply(`${list.length} capabilit${list.length === 1 ? 'y' : 'ies'}${kind ? ` of kind ${kind}` : ''}.`, { matches: list });
      }
      const ranked = rank(caps, goal).slice(0, limit ?? 12);
      if (!ranked.length) {
        return reply('Nothing in MR Studio matches those words. If it is truly missing, it is a development request: request_feature (action search), then request_feature (action draft).', { matches: [] });
      }
      const matches = ranked.map((m) => ({ ...brief(m.capability), matched: m.why }));
      const counts = STATUSES.map((st) => [st, matches.filter((x) => x.status === st).length] as const).filter(([, n]) => n);
      return reply(`${matches.length} matches (${counts.map(([st, n]) => `${n} ${st}`).join(', ')}). Read purpose and questions to judge fit; a match on words is not a match on intent.`, {
        matches,
        patterns: 'mrstudio://patterns lists experience shapes (compare today and the proposal, map it together…) that combine these',
      });
    },
  );

  tool(
    'describe_capability',
    {
      title: 'Describe one capability',
      description: 'Everything known about one capability by id (from explore): purpose, questions it answers, status and why, requirements, surfaces, interactions, what it uses and pairs with, limits, example sites that use it, evidence files and related issues. For a layer, also its controls (the params a site sets).',
      inputSchema: {
        id: z.string().describe('e.g. "layer:sunlight", "block:phone-tools", "kernel:thermal", "site:ribbons", "constraint:table-3d"'),
        site: z.string().optional().describe('Site folder, to check requirements and include its own layers'),
      },
    },
    async ({ id, site }) => {
      const caps = capabilitiesFor(site);
      const key = id.includes(':') ? id : `layer:${id}`;
      const c = caps.find((x) => x.id === key || (x.use !== undefined && x.use === id));
      if (!c) {
        const near = closestIds(caps, id);
        return fail(`No capability '${id}'.${didYouMeanLine(near, id)}`, { similar: near }, { code: 'unknown_capability', next: ['Use one of the similar ids, or explore with a goal.'] });
      }
      const layer = c.kind === 'layer' && c.use ? findLayer(catalog, site ? at(site) : null, c.use) : undefined;
      const controls = layer ? (layer.manifest.controls ?? []).map((control) => {
        // Whichever kind of control it is: the fields some kinds have.
        const x = control as Control & { default?: unknown; options?: { value: string }[]; min?: number; max?: number };
        return { id: x.id, type: x.type, label: x.label, default: x.default, ...(x.phone ? { phone: true } : {}), ...(x.options ? { options: x.options.map((o) => o?.value ?? o) } : {}), ...(x.min !== undefined ? { min: x.min, max: x.max } : {}) };
      }) : undefined;
      const examples = (catalog.examples ?? []).filter((e) => c.examples.includes(e.path));
      return reply(`${c.name} (${c.id}): ${c.status}.`, { ...c, ...(controls ? { controls } : {}), example_sites: examples });
    },
  );

  tool(
    'suggest_features',
    {
      title: 'Suggest features that fit an idea',
      description:
        "Suggest 3 to 5 existing features that would help this idea and this table, including ones people would never search for (life on the map at rest, strips in the projector's margin, a second layer over the first, a guided tour with notes, a starter pack for designers). Give the person's goal in their words and the site: the table's shape, data, layers, languages and tour are read from site.json, and features already on are left out. Each suggestion has a one-line reason tied to the idea or the table, what it needs, and enable: the exact tool call that switches it on (or how, when nothing needs setting). Planned features that would fit come back as coming, with their issue. Offer suggestions to the person in a sentence each; never apply one they have not agreed to.",
      inputSchema: {
        goal: z.string().optional().describe('The idea in the person\'s words, e.g. "an exhibition about the new tram line for residents"'),
        site: z.string().optional().describe('Site folder: read what the table already has'),
        limit: z.number().int().min(1).max(8).optional().describe('How many (default 5)'),
      },
    },
    async ({ goal, site, limit }) => {
      if (!goal?.trim() && !site) return fail('Give a goal, a site, or both.', undefined, { code: 'nothing_to_go_on', next: ['Call again with the person\'s idea in their words, the site folder, or both.'] });
      const signals = site ? signalsFor(at(site)) : null;
      if (site && !signals) return fail(`No site at ${at(site)}.`, undefined, { code: 'no_site', next: ['Check the folder, or call with only a goal.'] });
      const { suggestions, coming } = suggest(cardsFor(site), goal ?? '', signals, site ?? null, limit ?? 5);
      if (!suggestions.length) return reply('Nothing else stands out for this idea and table. explore searches everything.', { suggestions, coming });
      for (const x of suggestions) hinted.add(x.id);
      const lines = suggestions.map((x, i) => `${i + 1}. ${x.name}: ${x.reason}.`);
      return reply(`${suggestions.length} feature${suggestions.length === 1 ? '' : 's'} that could help:\n${lines.join('\n')}${coming.length ? `\nComing: ${coming.map((c) => `${c.name} (#${c.issue})`).join(', ')}.` : ''}\nOffer these; switch one on only when the person says yes, with its enable call.`, { suggestions, coming });
    },
  );
}

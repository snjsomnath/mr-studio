// Experiences (#327): a plan in the person's words, assessed and built.

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

import { assessExperience, buildExperience, buildRequests, type BuildResult, type ExperiencePlan } from '../experience.ts';
import { availableLayers, readSite } from '../site.ts';
import { SITE, reply } from './result.ts';
import { type Kit } from './kit.ts';

export const STEP = z.object({
  title: z.string().describe('Short, in the person\'s words; becomes the step title on the controller'),
  want: z.string().optional().describe('What the table shows and people do in this step, in plain words'),
  use: z.string().optional().describe('The layer, if chosen with explore: "sunlight" or "layer:sunlight" for a package, or the id of a layer of the table drawn by blocks'),
  params: z.record(z.string(), z.unknown()).optional().describe('Settings for this step by control id (edit_layer (action describe))'),
  with: z.array(z.string()).optional().describe('Layers shown inside this one while it is open, e.g. ["transit"]'),
  controller: z.string().optional().describe('What the controller says for this step'),
  phone: z.string().optional().describe('What phones do in this step'),
  notes: z.string().optional().describe('The guide\'s words, shown only on the guide\'s phone'),
});
export const PLAN = {
  title: z.string().describe('The experience\'s name; a guided tour is named after it'),
  goal: z.string().describe('What people should leave understanding, having seen or having said'),
  audience: z.string().optional().describe('Who stands at the table, e.g. "residents at a workshop", "school classes"'),
  steps: z.array(STEP).min(1),
  at_rest: z.array(z.string()).optional().describe('Layers playing when nobody touches the controller, e.g. ["cars", "trees"]'),
  needs: z.array(z.string()).optional().describe('Other things the experience needs that are not a step, e.g. "people vote on each other\'s ideas"'),
  guided: z.boolean().optional().describe('Make a guided sequence of the steps (default: yes for two or more steps)'),
};

/** assess_experience, build_experience. */
export function registerExperiences(kit: Kit): void {
  const { catalog, at, tool, capabilitiesFor, editTable } = kit;
  const assessFor = (plan: ExperiencePlan, site?: string) => {
    const dir = site ? at(site) : null;
    return assessExperience(plan, capabilitiesFor(site), availableLayers(catalog, dir), Boolean(dir));
  };

  tool(
    'assess_experience',
    {
      title: 'Check an experience plan',
      description:
        'Check a whole experience against what MR Studio can do, before building it. A plan is a title, a goal, the audience, and steps: each step is what the table shows and people do (want, or a layer chosen with explore as use), its settings, layers inside it (with), what the controller says, what phones do, and notes for the guide. Add layers at rest and other needs. Returns, per step and need, the layer that serves it and why, alternatives, setup still needed (data, services), param problems, a constraint it runs into, and gaps with the kind of development request they need; and a verdict: buildable, buildable_with_setup, partly_buildable or needs_development. Writes nothing. Read read_doc "concepts" first.',
      inputSchema: { ...PLAN, site: z.string().optional().describe('Site folder: check data and services against it') },
    },
    async ({ site, ...plan }) => {
      const a = assessFor(plan as ExperiencePlan, site);
      // With a table, say what building would use as it is and what it would make (#1114),
      // worked out on a copy: nothing is written.
      let would = '';
      const dir = site ? at(site) : null;
      if (dir && existsSync(join(dir, 'site.json'))) {
        try {
          const dry = buildExperience(structuredClone(readSite(dir)), plan as ExperiencePlan, a, availableLayers(catalog, dir), catalog.analyses);
          Object.assign(a, { would_use: dry.reused, would_make: dry.built });
          would = `\nBuilding would use the table's own ${dry.reused.join(', ') || 'nothing'} and make ${dry.built.join(', ') || 'nothing new'}.`;
        } catch {
          // A table that cannot be read is reported by check_table; the plan still stands.
        }
      }
      return reply(`${a.summary}${would}\nNext: ${a.next.join(' ')}`, a);
    },
  );

  tool(
    'build_experience',
    {
      title: 'Build an experience plan',
      description:
        'Build the parts of an experience plan that exist, in one validated change to the site: a layer for each buildable step (an existing instance is reused), the layers inside them, the layers at rest, and, for two or more steps, a guided sequence (a slideshow named after the plan) with each step\'s settings, title, controller text and notes. Steps that need development or run into a constraint are skipped and listed with their gaps; nothing that does not exist is written. Call plan_experience first and show the person the result.',
      inputSchema: { site: SITE, ...PLAN },
    },
    async ({ site, ...plan }) => {
      const a = assessFor(plan as ExperiencePlan, site);
      let result: BuildResult | undefined;
      const out = await editTable(site, (m) => {
        // Worked out on a copy; the app then makes the same changes itself.
        const before = structuredClone(m);
        const built = (result = buildExperience(m, plan as ExperiencePlan, a, availableLayers(catalog, at(site)), catalog.analyses));
        if (!built.built.length && !m.layers?.length) return 'Nothing in this plan can be built yet; see plan_experience for the gaps.';
        return { requests: buildRequests(before, m), summary: `Built ${(plan as ExperiencePlan).title}`, issues: built.issues, message: () => built.message };
      });
      const sc = out.structuredContent as Record<string, unknown> | undefined;
      if (sc && result) {
        Object.assign(sc, { verdict: a.verdict, built: result.built, reused: result.reused, skipped: result.skipped, gaps: a.gaps, setup: a.setup });
        if (sc.ok && a.gaps.length) {
          sc.next = [`Show the person the ${a.gaps.length} gap${a.gaps.length === 1 ? '' : 's'}; with their yes, look for an existing issue with request_feature (action search), then draft a request for each with request_feature (action draft).`];
          (out.content[0] as { text: string }).text += `\nGaps: ${a.gaps.map((g) => `${g.for} (${g.kind})`).join('; ')}`;
        }
      }
      return out;
    },
  );
}

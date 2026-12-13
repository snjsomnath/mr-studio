// Development requests (#328): find what exists, draft, submit.

import { z } from 'zod';

import { rank } from '../capabilities.ts';
import { DEV_KINDS, DUPLICATE_AT, KIND_ALIASES, searchIssues, submitDevDraft, writeDevDraft, type DevKind, type DevRequest, type SubmitOutcome } from '../devrequests.ts';
import { CORE_REPO } from '../requests.ts';
import { readSite } from '../site.ts';
import { reply, fail } from './result.ts';
import { type Kit } from './kit.ts';

export const DRAFT_FIELDS = {
      kind: z.string().describe(`One of ${Object.keys(DEV_KINDS).join(', ')} (the older kinds and assess_experience's gap kinds are accepted)`),
      title: z.string().describe('Specific and short: "Voting on sketch marks from phones"'),
      context: z.string().describe('The site, the people at the table, and what they are trying to do'),
      user_story: z.string().describe('"As a <who>, I want <what>, so that <why>"'),
      proposal: z.string().describe('What should exist, in plain words'),
      experience: z.object({ table: z.string().optional(), controller: z.string().optional(), phone: z.string().optional() }).optional().describe('What each surface does with it'),
      technical: z.string().optional().describe('Blocks it could reuse, kernels, data, risks'),
      acceptance: z.array(z.string()).min(1).describe('Checks that say it is done'),
      dependencies: z.array(z.string()).optional(),
      limitations: z.string().optional().describe('What MR Studio does today and why that falls short'),
      references: z.array(z.string()).optional(),
      related_capabilities: z.array(z.string()).optional().describe('Capability ids it reuses or extends'),
      related_issues: z.array(z.object({ number: z.number().int(), why: z.string() })).optional().describe('Related issues this is not a duplicate of, and how it differs'),
      example: z.unknown().optional().describe('The layer.json or site.json fragment a team would write once it exists'),
      site: z.string().optional().describe('Site folder; the draft is saved in its requests/ folder'),
};

/** find_related_issues, draft_development_request, submit_development_request. */
export function registerRequests(kit: Kit): void {
  const { catalog, at, tool, capabilitiesFor } = kit;
  tool(
    'find_related_issues',
    {
      title: 'Find issues that already ask for this',
      description:
        `Before drafting a development request, look for what already exists: issues on ${CORE_REPO} (open and closed) that may ask for the same thing, ranked by how much of the title they share, and capabilities or planned roadmap items that cover it. An issue with similarity 0.6 or more is a likely duplicate: show it to the person and comment there instead of filing a new one. Reads GitHub's public search; signs in with GITHUB_TOKEN, GH_TOKEN or the gh CLI when available.`,
      inputSchema: {
        title: z.string().describe('What is missing, as an issue title would say it: "Voting on sketch marks from phones"'),
        context: z.string().optional().describe('A sentence or two more, used when the title is short'),
      },
    },
    async ({ title, context }) => {
      const found = await searchIssues(title, context ?? '');
      const caps = rank(capabilitiesFor(), `${title} ${context ?? ''}`).slice(0, 5).map((m) => ({ id: m.capability.id, name: m.capability.name, status: m.capability.status, matched: m.why }));
      const likely = found.issues.filter((i) => i.similarity >= DUPLICATE_AT);
      const summary = found.error
        ? `Could not search GitHub (${found.error.code}); check ${CORE_REPO} issues by hand before filing. ${caps.length} capabilities match.`
        : likely.length
          ? `#${likely[0]!.number} "${likely[0]!.title}" (${likely[0]!.state}) likely already asks for this.`
          : `${found.issues.length} related issue${found.issues.length === 1 ? '' : 's'}, none a likely duplicate.`;
      return reply(summary, { issues: found.issues, likely_duplicates: likely.map((i) => i.number), capabilities: caps, ...(found.error ? { github_error: found.error } : {}) });
    },
  );

  tool(
    'draft_development_request',
    {
      title: 'Draft a development request',
      description: `Write an actionable issue for the MR Studio core when an experience needs something it cannot do (a gap from plan_experience, or a planned or missing capability). Searches existing issues first and returns them: if one is a likely duplicate, do not file, comment there. Saves a markdown draft in <site>/requests/ and returns a prefilled issue link; nothing is sent. Kinds: ${Object.entries(DEV_KINDS).map(([k, v]) => `${k} (${v})`).join('; ')}. The issue gets the labels development-request, its kind and needs-triage.`,
      inputSchema: DRAFT_FIELDS,
    },
    async (args) => {
      const kind = (args.kind in DEV_KINDS ? args.kind : KIND_ALIASES[args.kind]) as DevKind | undefined;
      if (!kind) return fail(`'${args.kind}' is not a request kind.`, { kinds: Object.keys(DEV_KINDS) }, { code: 'invalid_params', next: [`Use one of ${Object.keys(DEV_KINDS).join(', ')}.`] });
      const dir = args.site ? at(args.site) : null;
      let siteName: string | undefined;
      if (dir) {
        try {
          siteName = readSite(dir).name;
        } catch {
          siteName = undefined;
        }
      }
      const found = await searchIssues(args.title, args.context);
      const draft = writeDevDraft({ ...args, kind, site: siteName ?? args.site } as DevRequest, catalog.version, dir);
      const likely = found.issues.filter((i) => i.similarity >= DUPLICATE_AT && !(args.related_issues ?? []).some((r) => r.number === i.number));
      const warn = likely.length ? ` Careful: #${likely[0]!.number} "${likely[0]!.title}" may already ask for this; show it to the person before filing.` : found.error ? ` GitHub could not be searched (${found.error.code}); check for duplicates by hand.` : '';
      return reply(
        `Drafted "${draft.title}" (${kind}).${draft.path ? ` Saved to ${draft.path}.` : ''}${warn} Show the person the draft; send it with request_feature (action submit) only after they say yes (one yes may cover several drafts).`,
        { path: draft.path, issue_link: draft.url, labels: draft.labels, body: draft.body, related_issues: found.issues, likely_duplicates: likely.map((i) => i.number), ...(found.error ? { github_error: found.error } : {}) },
      );
    },
  );

  tool(
    'submit_development_request',
    {
      title: 'Send development requests',
      description: `Open drafted development requests as GitHub issues on ${CORE_REPO}. Only after the person has read the drafts and said yes; one yes may cover the batch. Each draft is checked against existing issues again first and refused as possible_duplicate unless its number is in not_duplicate_of. Signs in with GITHUB_TOKEN, GH_TOKEN or the gh CLI; without one, or when GitHub refuses, nothing is sent and the prefilled link is returned. An issue number and link are reported only when GitHub returned them.`,
      inputSchema: {
        paths: z.array(z.string()).min(1).describe('Draft paths in <site>/requests/'),
        not_duplicate_of: z.array(z.number().int()).optional().describe('Issue numbers the person agreed these are not duplicates of'),
      },
    },
    async ({ paths, not_duplicate_of }) => {
      const results: SubmitOutcome[] = [];
      for (const p of paths) results.push(await submitDevDraft(at(p), not_duplicate_of ?? []));
      const sent = results.filter((r): r is Extract<SubmitOutcome, { submitted: true }> => r.submitted);
      const held = results.filter((r): r is Extract<SubmitOutcome, { submitted: false }> => !r.submitted);
      const summary = `${sent.length ? `Sent ${sent.map((r) => `#${r.number}`).join(', ')}.` : 'Nothing was sent.'}${held.length ? ` Not sent: ${held.map((r) => `${r.path.split(/[\\/]/).pop()} (${r.error.code})`).join(', ')}.` : ''}`;
      if (!sent.length) {
        const first = held[0]!;
        return fail(summary, { submitted: [], results }, { code: first.error.code, recoverable: first.error.recoverable, next: first.error.next });
      }
      return reply(summary, { submitted: sent.map(({ number, url, title }) => ({ number, url, title })), results });
    },
  );
}

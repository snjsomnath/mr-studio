// Experience plans (#327): a group's story at the table, written as steps, checked against the
// capability catalogue, then built as far as the code allows. A plan says what people should
// see and do; assess says, step by step, what exists, what needs setup and what needs
// development; build writes only the parts that exist, in one validated change.

import { closestIds, rank, tokens, type Capability } from './capabilities.ts';
import { checkParams, type Issue, type SiteManifest } from './site.ts';
import type { LayerEntry } from './core.ts';
import type { Card, Layer } from '../../sdk/src/site-types.ts';
import { freeId, groupsOf, place } from './model.ts';
import { settingsToData, type Analysis } from './analyses.ts';

export interface PlanStep {
  title: string;
  /** What the table shows and people do, in plain words. Used to find a layer when `use` is not given. */
  want?: string;
  /** A layer (`sunlight`, `./layers/x`, or a layer of the site drawn by blocks) or capability id (`layer:sunlight`) chosen with explore. */
  use?: string;
  /** Settings for this step, by control id. */
  params?: Record<string, unknown>;
  /** Layers shown inside this one while it is open (public transport inside a sun study). */
  with?: string[];
  /** What the controller says for this step (its description). */
  controller?: string;
  /** What phones do in this step. */
  phone?: string;
  /** The guide's words for this step, shown only on the guide's phone. */
  notes?: string;
}

export interface ExperiencePlan {
  title: string;
  /** What people should leave understanding, having seen or having said. */
  goal: string;
  audience?: string;
  steps: PlanStep[];
  /** Layers playing at rest, when nobody touches the controller (cars, trees, street life). */
  at_rest?: string[];
  /** Anything else the experience needs that is not a step: "people vote on each other's ideas". */
  needs?: string[];
  /** Make a guided sequence of the steps (default: true when there are two or more). */
  guided?: boolean;
}

/** Words in a step that point at a setting, and the controls they point at (by id). */
const SETTING_WORDS: { words: RegExp; control: RegExp; because: string }[] = [
  { words: /\b(\d{1,2}(:\d\d)?\s*(am|pm|h\b|o'clock)?|at \d|morning|noon|midday|afternoon|evening|sunset|sunrise|dawn|dusk|night|hour|time of day)\b/i, control: /^(hour|time)$/i, because: 'the step names a time of day' },
  { words: /\b(january|february|march|april|may|june|july|august|september|october|november|december|midsummer|solstice|equinox|summer|winter|spring|autumn|date)\b/i, control: /^(date|month)$/i, because: 'the step names a day or season' },
  { words: /\b(height|tall|taller|storeys?|stories|floors?|higher)\b/i, control: /height/i, because: 'the step names a building height' },
];

/** Layers that show only what is placed inside them. */
const COMPARERS = ['swipe', 'lens'];

export type StepStatus = 'buildable' | 'needs_setup' | 'needs_development' | 'unsupported';
/** The development request kinds (devrequests.ts) a gap can need. */
export type GapKind = 'layer-enhancement' | 'new-layer' | 'block' | 'kernel' | 'site-setting' | 'interaction' | 'data-integration';

export interface Gap {
  /** The step title or need it comes from. */
  for: string;
  kind: GapKind;
  summary: string;
  /** Capabilities a request would reuse or extend. */
  related: string[];
}

export interface StepReport {
  index: number;
  title: string;
  status: StepStatus;
  /** The layer that serves it, when one does. */
  layer?: { use: string; name: string; capability: string; why: string[] };
  alternatives: { id: string; name: string; status: string }[];
  with: { use: string; ok: boolean; why?: string }[];
  setup: { what: string; how: string }[];
  issues: Issue[];
  gap?: Gap;
  /** A constraint the wording runs into ("3D", "text on the table"). */
  constraint?: { id: string; name: string; instead: string };
  /** Settings the step's words point at (a time, a date, a height) that the plan leaves at their defaults (#853). */
  suggested_params?: { id: string; label: string; because: string }[];
}

export interface NeedReport {
  need: string;
  status: StepStatus;
  covered_by?: { id: string; name: string };
  gap?: Gap;
}

export type Verdict = 'buildable' | 'buildable_with_setup' | 'partly_buildable' | 'needs_development';

export interface Assessment {
  verdict: Verdict;
  summary: string;
  steps: StepReport[];
  at_rest: { use: string; ok: boolean; why?: string }[];
  needs: NeedReport[];
  gaps: Gap[];
  setup: { what: string; how: string }[];
  next: string[];
}

/** A word's stem, enough to see that "voting" and "vote", or "comments" and "commenting", are the same. */
function stem(word: string): string {
  return word.replace(/(ing|ed|es|s|e)$/, '');
}
const stems = (text: string) => new Set(tokens(text).map(stem).filter((w) => w.length >= 3));

const MIN_SCORE = 3;

/** The layer capability a step names, by layer id, use or capability id. */
function named(caps: Capability[], use: string): Capability | undefined {
  const id = use.includes(':') ? use : `layer:${use}`;
  return caps.find((c) => c.id === id || (c.kind === 'layer' && c.use === use));
}

/** Words of `asked` that a capability's limits name and its purpose does not: the thing it cannot do. */
function limitHit(cap: Capability, asked: string): string | null {
  const want = stems(asked);
  const has = stems(`${cap.purpose ?? ''} ${cap.questions.join(' ')} ${cap.summary}`);
  for (const limit of cap.limitations) {
    const hit = [...stems(limit)].filter((w) => want.has(w) && !has.has(w) && w.length >= 3);
    if (hit.length) return limit;
  }
  return null;
}

/** Words every step uses, which say nothing about 3D, text or hands (#964: "pick a building on table or phone" is not 3D). */
const EVERYDAY = /\b(tables?|buildings?|phones?|controllers?|maps?|people)\b/gi;

function constraintFor(caps: Capability[], text: string): Capability | undefined {
  const hit = rank(caps.filter((c) => c.kind === 'constraint'), text.replace(EVERYDAY, ' '))[0];
  return hit && hit.score >= MIN_SCORE ? hit.capability : undefined;
}

/** What a request for something missing would be, from what the catalogue does have. */
function gapFor(caps: Capability[], forWhat: string, text: string): Gap {
  const ranked = rank(caps, text);
  const planned = ranked.find((m) => m.capability.status === 'planned' && m.score >= MIN_SCORE);
  if (planned) {
    const kind: GapKind = planned.capability.kind === 'kernel' ? 'kernel' : planned.capability.kind === 'block' ? 'block' : 'new-layer';
    return { for: forWhat, kind, summary: `On the roadmap but not built: ${planned.capability.name}.`, related: [planned.capability.id] };
  }
  const asked = new Set(tokens(text));
  const covers = (m: { why: string[] }) => new Set(m.why.map((w) => w.split('→')[0]!)).size / Math.max(1, asked.size);
  const parts = ranked.filter((m) => (m.capability.kind === 'block' || m.capability.kind === 'kernel') && m.capability.status !== 'planned' && m.score >= MIN_SCORE / 2);
  const together = new Set(parts.flatMap((m) => m.why.map((w) => w.split('→')[0]!)));
  if (parts.length && (together.size / Math.max(1, asked.size) >= 0.5 || parts.some((m) => covers(m) >= 0.5)))
    return { for: forWhat, kind: 'new-layer', summary: 'No layer does this, but the pieces exist; a new core layer could compose them.', related: parts.slice(0, 4).map((m) => m.capability.id) };
  return { for: forWhat, kind: 'block', summary: 'Nothing in the core does this yet; it needs a new building block or kernel.', related: [] };
}

function setupOf(cap: Capability, siteKnown: boolean): { what: string; how: string }[] {
  return cap.requires
    .filter((r) => r.kind !== 'kernel' && r.kind !== 'key' && (siteKnown ? r.met === false || (r.met === undefined && r.kind !== 'data') : true))
    .map((r) => ({ what: `${cap.name}: ${r.kind} ${r.what}`, how: r.how }));
}

/** Checks a plan against the catalogue. `layers` resolves `use` values to layer.json for params. */
export function assessExperience(plan: ExperiencePlan, caps: Capability[], layers: LayerEntry[], siteKnown: boolean): Assessment {
  const layerCaps = caps.filter((c) => c.kind === 'layer');
  const layerOf = (use: string) => layers.find((l) => (l.origin === 'core' ? l.id : l.use) === use || l.use === use);
  const resolveUse = (use: string) => {
    const cap = named(caps, use);
    return cap?.kind === 'layer' ? cap : undefined;
  };

  const steps: StepReport[] = plan.steps.map((step, index) => {
    const text = [step.title, step.want, step.controller, step.phone].filter(Boolean).join('. ');
    const report: StepReport = { index, title: step.title, status: 'buildable', alternatives: [], with: [], setup: [], issues: [] };
    const constraint = constraintFor(caps, text);
    if (constraint) report.constraint = { id: constraint.id, name: constraint.name, instead: constraint.limitations[0] ?? '' };

    let cap: Capability | undefined;
    let why: string[] = [];
    if (step.use) {
      cap = resolveUse(step.use);
      if (!cap) {
        const other = named(caps, step.use);
        if (other && other.kind !== 'layer') {
          report.alternatives = rank(layerCaps, `${other.name} ${other.summary}`).slice(0, 3).map((m) => ({ id: m.capability.id, name: m.capability.name, status: m.capability.status }));
        } else {
          report.alternatives = closestIds(layerCaps, step.use, 3).map((id) => ({ id, name: layerCaps.find((c) => c.id === id)!.name, status: layerCaps.find((c) => c.id === id)!.status }));
        }
        report.issues.push({ level: 'error', path: `steps[${index}].use`, message: other && other.kind !== 'layer' ? `'${step.use}' is a ${other.kind}, not a layer; a step shows a layer. Closest layers: ${report.alternatives.map((a) => a.id).join(', ')}` : `No layer '${step.use}'.` });
      } else why = ['named in the plan'];
    } else {
      const ranked = rank(layerCaps, text);
      // A layer that only shares a few words is not a match (#964): energy flows are not Sunlight
      // because both mention hours and play. It must cover enough of the step, and not be far
      // behind a block or site feature that fits it better (the network motion, entities, ribbons).
      const best = ranked[0];
      const parts = rank(caps.filter((c) => c.kind !== 'layer' && c.kind !== 'constraint' && c.status !== 'planned'), text);
      const asked = new Set(tokens(text));
      const covered = best ? new Set(best.why.map((w) => w.split('→')[0]!).filter((w) => !w.match(EVERYDAY))).size / Math.max(1, asked.size) : 0;
      if (best && best.score >= MIN_SCORE && covered >= 0.25 && !(parts[0] && parts[0].score >= 2 * best.score)) {
        cap = best.capability;
        why = best.why;
      } else if (parts[0] && parts[0].score >= 2 * MIN_SCORE) {
        report.alternatives = ranked.slice(0, 3).map((m) => ({ id: m.capability.id, name: m.capability.name, status: m.capability.status }));
        const fit = parts.filter((m, i) => m.score >= parts[0]!.score / 2 && parts.findIndex((o) => o.capability.name === m.capability.name) === i).slice(0, 4);
        report.status = constraint ? 'unsupported' : 'needs_development';
        if (!constraint)
          report.gap = {
            for: step.title,
            kind: 'new-layer',
            summary: `No layer does this, but ${fit.map((m) => m.capability.name).join(', ')} ${fit.length === 1 ? 'does' : 'do'}: make it a layer drawn by blocks with design_look (looks and motions) or a site code layer (entities, panels, services).`,
            related: fit.map((m) => m.capability.id),
          };
        return report;
      }
      report.alternatives = ranked.slice(cap ? 1 : 0, cap ? 4 : 3).map((m) => ({ id: m.capability.id, name: m.capability.name, status: m.capability.status }));
    }

    // Wording that runs into a constraint ("in 3D") is not served by whichever layer shares a word with it.
    if (constraint && !step.use) {
      report.status = 'unsupported';
      report.alternatives = [];
      return report;
    }
    if (!cap) {
      report.status = constraint ? 'unsupported' : 'needs_development';
      if (!constraint) report.gap = gapFor(caps, step.title, text);
      return report;
    }
    report.layer = { use: cap.use ?? cap.id.slice(6), name: cap.name, capability: cap.id, why };
    const limit = limitHit(cap, text);
    if (limit) report.gap = { for: step.title, kind: 'layer-enhancement', summary: `${cap.name} cannot do this yet: ${limit}`, related: [cap.id] };

    const layer = layerOf(report.layer.use);
    if (layer && step.params) report.issues.push(...checkParams(layer, step.params, `steps[${index}].params`).issues);
    if (layer) {
      const set = new Set(Object.keys(step.params ?? {}));
      const hits = SETTING_WORDS.filter((w) => w.words.test(text)).flatMap((w) =>
        (layer.manifest.controls ?? []).filter((c: { id: string }) => w.control.test(c.id) && !set.has(c.id)).map((c: { id: string; label?: string }) => ({ id: c.id, label: c.label ?? c.id, because: w.because })),
      );
      if (hits.length) report.suggested_params = hits;
    }
    report.setup = setupOf(cap, siteKnown);
    for (const use of step.with ?? []) {
      const inner = resolveUse(use);
      report.with.push(inner ? { use: inner.use ?? use, ok: true } : { use, ok: false, why: `No layer '${use}'` });
    }

    // Swipe and lens compare layers placed inside them; with none they show nothing (#853).
    if (COMPARERS.includes(report.layer.use) && !(step.with ?? []).length)
      report.issues.push({ level: 'error', path: `steps[${index}].with`, message: `${cap.name} shows only the layers placed inside it: name them in "with", for example ["plan", "basemap"] (the two states to compare).` });
    if (report.issues.some((i) => i.level === 'error') || report.with.some((w) => !w.ok)) report.status = 'needs_development';
    if (report.issues.some((i) => i.level === 'error')) report.gap ??= { for: step.title, kind: 'layer-enhancement', summary: `Fix the step first: ${report.issues.filter((i) => i.level === 'error').map((i) => i.message).join('; ')}`, related: [cap.id] };
    // A limit the layer cannot meet yet is development, not a buildable step (#853): plan_experience (build true) skips it.
    else if (report.gap) report.status = 'needs_development';
    else if (report.setup.length) report.status = 'needs_setup';
    return report;
  });

  const restSetup: { what: string; how: string }[] = [];
  const at_rest = (plan.at_rest ?? []).map((use) => {
    const cap = resolveUse(use);
    if (cap) restSetup.push(...setupOf(cap, siteKnown));
    return cap ? { use: cap.use ?? use, ok: true } : { use, ok: false, why: `No layer '${use}'; closest ${closestIds(layerCaps, use, 3).join(', ')}` };
  });

  const usable = caps.filter((c) => c.kind !== 'constraint' && c.status !== 'planned');
  const needs: NeedReport[] = (plan.needs ?? []).map((need) => {
    const hit = rank(usable, need)[0];
    // A need is covered only when most of its words are: "export the ideas" is not Sketch because of "ideas".
    const asked = new Set(tokens(need));
    const covered = new Set(hit?.why.map((w) => w.split('→')[0]!) ?? []);
    if (hit && hit.score >= MIN_SCORE && covered.size / Math.max(1, asked.size) >= 0.5) {
      const limit = limitHit(hit.capability, need);
      if (!limit) return { need, status: hit.capability.status === 'needs_setup' ? 'needs_setup' : 'buildable', covered_by: { id: hit.capability.id, name: hit.capability.name } };
      return { need, status: 'needs_development', gap: { for: need, kind: 'layer-enhancement', summary: `${hit.capability.name} cannot do this yet: ${limit}`, related: [hit.capability.id] } };
    }
    const constraint = constraintFor(caps, need);
    if (constraint) return { need, status: 'unsupported', covered_by: { id: constraint.id, name: constraint.name } };
    return { need, status: 'needs_development', gap: gapFor(caps, need, need) };
  });

  const gaps = [...steps.flatMap((s) => (s.gap ? [s.gap] : [])), ...needs.flatMap((n) => (n.gap ? [n.gap] : []))];
  const setup = dedupe([...steps.flatMap((s) => s.setup), ...restSetup]);
  const built = steps.filter((s) => s.layer && s.status !== 'needs_development').length;
  const verdict: Verdict = gaps.length || steps.some((s) => s.status === 'unsupported') || at_rest.some((r) => !r.ok)
    ? (built ? 'partly_buildable' : 'needs_development')
    : setup.length ? 'buildable_with_setup' : 'buildable';

  const next: string[] = [];
  if (built) next.push(`plan_experience (build true) writes the ${built} step${built === 1 ? '' : 's'} that exist${built === 1 ? 's' : ''}${plan.steps.length > 1 && plan.guided !== false ? ' and a guided sequence of them' : ''}; gaps are never written into site.json.`);
  if (setup.length) next.push('Bring in what setup lists (data files into the site, keys in the app\'s Sources and keys) before the session.');
  if (steps.some((s) => s.constraint)) next.push('A step runs into a constraint; rephrase it with the alternative given.');
  if (gaps.length) next.push(`Show the person the ${gaps.length} gap${gaps.length === 1 ? '' : 's'}; with their yes, look for an existing issue (request_feature (action search)), then draft a development request for each (request_feature (action draft) with the kind given).`);
  const summary = `${plan.title}: ${verdict.replace(/_/g, ' ')}. ${built} of ${plan.steps.length} steps exist${setup.length ? `, ${setup.length} setup item${setup.length === 1 ? '' : 's'}` : ''}${gaps.length ? `, ${gaps.length} gap${gaps.length === 1 ? '' : 's'}` : ''}.`;
  return { verdict, summary, steps, at_rest, needs, gaps, setup, next };
}

function dedupe<T extends { what: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((i) => (seen.has(i.what) ? false : (seen.add(i.what), true)));
}

export interface BuildResult {
  message: string;
  built: string[];
  /** Layers the table already had that the plan uses as they are (#1114). */
  reused: string[];
  skipped: { step: string; why: string }[];
  issues: Issue[];
}

const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/**
 * Writes the buildable part of an assessed plan into a manifest (format 4): a layer per step in
 * the library (a set when the step shows layers inside it), the layers at rest, and a guided
 * slideshow of the steps whose cards hold the titles, controller text and notes. A layer the
 * table already has is used, not copied, unless a step sets what it lacks (#1114). Steps that need
 * development are skipped.
 */
export function buildExperience(m: SiteManifest, plan: ExperiencePlan, assessment: Assessment, layers: LayerEntry[], analyses: Analysis[] = []): BuildResult {
  const built: string[] = [];
  const skipped: { step: string; why: string }[] = [];
  const issues: Issue[] = [];
  const layerOf = (use: string) => layers.find((l) => (l.origin === 'core' ? l.id : l.use) === use || l.use === use);
  const library = (m.layers ??= {});
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});
  const reused: string[] = [];
  /**
   * A layer drawing `use` with these settings: the table's own when it has one (#1114). A layer
   * exists once and shows in many places, so a step reuses the table's layer of that package
   * unless the step asks for settings that layer does not have. Only then is a copy made, and the
   * reply says why. `card` goes on a layer this makes; a reused layer keeps its own.
   */
  const layerFor = (use: string, settings: Record<string, unknown> = {}, card?: Card): { id: string; made: boolean } => {
    const own = library[use] && !library[use]!.package ? use : undefined;
    if (own) return { id: own, made: false };
    // The analysis's own settings live on the data the layer draws (#1118), so a layer matches when
    // it holds the step's other settings and the data it draws holds the analysis's.
    const keys = analyses.find((a) => a.kind === use)?.settings ?? [];
    const asked = Object.entries(settings);
    const fits = (l: Layer) =>
      asked.every(([k, v]) =>
        keys.includes(k) ? (l.draws ?? []).some((d) => same(m.data?.[d]?.analysis?.settings?.[k], v)) : same(l.settings?.[k], v),
      );
    // The layer named like the package first (the table's own "sunlight"), then any other.
    const hits = Object.entries(library).filter(([, l]) => l.package === use && fits(l));
    const hit = hits.find(([id]) => id === use) ?? hits[0];
    if (hit) {
      if (!reused.includes(hit[0])) reused.push(hit[0]);
      return { id: hit[0], made: false };
    }
    const id = freeId(m, use);
    const layer: Layer = { package: use };
    if (asked.length) layer.settings = { ...settings };
    if (card) layer.card = card;
    // Settings of the analysis it draws (Sunlight's date and hour) belong to that data, never to
    // the layer: the app refuses a layer that holds them (#1118). A step whose values differ from
    // the table's own gets data of its own, so the table's sun study keeps its time.
    settingsToData((m.data ??= {}) as Parameters<typeof settingsToData>[0], layer, analyses);
    library[id] = layer;
    const has = Object.keys(library).some((k) => k !== id && library[k]!.package === use);
    built.push(`${id} (${use}${has ? `, a copy because this step sets ${asked.map(([k]) => k).join(', ')}` : ''})`);
    return { id, made: true };
  };

  for (const rest of assessment.at_rest) {
    if (!rest.ok) {
      skipped.push({ step: `at rest: ${rest.use}`, why: rest.why ?? 'unknown layer' });
      continue;
    }
    // Already At rest (any layer of that package): left as it is, never a second copy (#1114).
    const resting = (m.at_rest ?? []).some((r) => r.ref === rest.use || library[r.ref]?.package === rest.use);
    if (resting) continue;
    const { id } = layerFor(rest.use);
    if (!(m.at_rest ?? []).some((r) => r.ref === id)) place(m, id, 'at_rest');
  }

  const guided = plan.guided ?? plan.steps.length >= 2;
  const slides: string[] = [];
  assessment.steps.forEach((report, i) => {
    const step = plan.steps[i]!;
    if (!report.layer || report.status === 'needs_development' || report.status === 'unsupported') {
      skipped.push({ step: step.title, why: report.gap?.summary ?? report.constraint?.instead ?? 'no layer serves it' });
      return;
    }
    const layer = layerOf(report.layer.use);
    const checked = layer && step.params ? checkParams(layer, step.params, `${step.title}.params`) : { issues: [], cleaned: step.params ?? {} };
    issues.push(...checked.issues);
    const card: Card = { name: step.title, ...(step.controller ? { description: step.controller } : {}), ...(step.notes ? { notes: step.notes } : {}) };
    const inner = report.with.filter((w) => w.ok);
    if (COMPARERS.includes(report.layer.use)) {
      // A swipe or lens step is a reveal of the layers it compares (at most two), drawn with the step's settings.
      const members = inner.slice(0, 2).map((w) => layerFor(w.use).id);
      const shape = report.layer.use === 'swipe' ? 'line' : 'lens';
      const id = freeId(m, slug(step.title) || `${shape}-reveal`);
      (m.groups ??= {})[id] = { kind: 'reveal', members: members.map((r) => ({ ref: r })), settings: { ...checked.cleaned, shape }, card };
      built.push(`${id} (a reveal of ${members.join(' and ')})`);
      if (guided) slides.push(id);
      else place(m, id, 'top');
      return;
    }
    const main = layerFor(report.layer.use, checked.cleaned, inner.length ? undefined : card);
    let ref = main.id;
    // A reused layer keeps its own card, so the step's words go on a set around it: the step's
    // layer with any others shown under it (a set of one when there are none).
    const wrap = inner.length > 0 || (!main.made && !same(library[ref]?.card, card));
    if (wrap) {
      const members = [ref, ...inner.map((w) => layerFor(w.use).id)];
      const existing = Object.entries(groupsOf(m)).find(([, g]) => g.kind === 'set' && same(g.members.map((x) => x.ref), members) && same(g.card, card));
      if (existing) ref = existing[0];
      else {
        const id = freeId(m, inner.length ? `${ref}-set` : slug(step.title) || `${ref}-step`);
        (m.groups ??= {})[id] = { kind: 'set', members: members.map((r) => ({ ref: r })), card };
        built.push(inner.length ? `${id} (a set of ${members.join(', ')})` : `${id} (the step's words around ${ref})`);
        ref = id;
      }
    }
    if (guided) slides.push(ref);
    else if (!(m.top ?? []).some((t) => t.ref === ref)) place(m, ref, 'top');
  });

  if (guided && slides.length) {
    const groups = (m.groups ??= {});
    let story = Object.entries(groups).find(([, g]) => g.kind === 'slideshow' && g.card?.name === plan.title)?.[0];
    if (!story) {
      story = freeId(m, plan.title);
      groups[story] = { kind: 'slideshow', members: [], settings: { advance: 'tap' }, card: { name: plan.title } };
      built.push(`${story} (a slideshow)`);
    }
    groups[story]!.members = slides.map((ref) => ({ ref }));
    if (!(m.top ?? []).some((t) => t.ref === story)) place(m, story, 'top');
  }
  if (m.groups && !Object.keys(m.groups).length) delete m.groups;
  const message = `Built ${plan.title}: ${built.length ? built.join(', ') : 'nothing new'}${reused.length ? `; used the table's own ${reused.join(', ')}` : ''}${guided && slides.length ? `, a guided slideshow of ${slides.length} steps` : ''}${skipped.length ? `; skipped ${skipped.map((s) => s.step).join(', ')}` : ''}.`;
  return { message, built, reused, skipped, issues };
}

/**
 * What a build changed, as the editor's requests (#1143): the plan is worked out on a copy of
 * the table, and the app then makes the same changes itself. New analysis data first, then the
 * layers that draw it, the groups, and last the places in At rest and on the controller's list.
 */
export function buildRequests(before: SiteManifest, after: SiteManifest): { method: string; params: Record<string, unknown> }[] {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const out: { method: string; params: Record<string, unknown> }[] = [];
  const data = Object.fromEntries(Object.entries(after.data ?? {}).filter(([id, d]) => !same(before.data?.[id], d)));
  if (Object.keys(data).length) out.push({ method: 'table.set', params: { set: { data } } });
  for (const [id, layer] of Object.entries(after.layers ?? {})) if (!before.layers?.[id]) out.push({ method: 'layer.create', params: { id, layer } });
  const groups = Object.entries(groupsOf(after));
  for (const [id, group] of groups) {
    const { members, kind, ...rest } = group;
    if (!groupsOf(before)[id]) out.push({ method: 'group.make', params: { id, kind, members: [], places: 'keep', ...rest } });
  }
  // Members after every group exists: a slideshow may hold a group made later in the same build.
  for (const [id, group] of groups) if (!same(groupsOf(before)[id]?.members, group.members) && (group.members.length || groupsOf(before)[id])) out.push({ method: 'group.update', params: { group: id, members: group.members } });
  for (const where of ['at_rest', 'top'] as const) {
    const had = new Set((before[where] ?? []).map((x) => x.ref));
    for (const entry of after[where] ?? []) if (!had.has(entry.ref)) out.push({ method: 'group.move', params: { ref: entry.ref, to: { in: where } } });
  }
  return out;
}

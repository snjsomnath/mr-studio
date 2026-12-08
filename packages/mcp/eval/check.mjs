// Scores the runs run.mjs made (#862): each task's checks on the files it left and on its reply,
// plus tool calls, tool errors, tokens, cost and time. Writes results.json and summary.md beside
// the runs and prints the summary.
//
//   node packages/mcp/eval/check.mjs packages/mcp/eval/runs/<date>
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..', '..');
const dir = resolve(process.argv[2] ?? join(here, 'runs'));
const cli = process.env.MRSTUDIO_CLI ?? [join(root, 'target', 'release', 'mrstudio'), join(root, 'target', 'debug', 'mrstudio')].find(existsSync);
const fixture = JSON.parse(readFileSync(join(root, 'sites', 'sample', 'site.json'), 'utf8'));

const read = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null);
const valid = (site) => {
  if (!existsSync(join(site, 'site.json'))) return false;
  try {
    execFileSync(cli, ['validate', site, '--layers', join(root, 'packages', 'layers')], { stdio: 'ignore', env: { ...process.env, RUST_BACKTRACE: '0' } });
    return true;
  } catch {
    return false;
  }
};
/** The layer library (site format 4) as a list, each with its id. */
const walk = (j) => Object.entries(j?.layers ?? {}).map(([id, l]) => ({ id, ...l }));
const groupsOf = (j) => Object.entries(j?.groups ?? {}).map(([id, g]) => ({ id, ...g }));
/** Layers and groups called this on the controller: by their card. */
const named = (j, name) => [...walk(j), ...groupsOf(j)].filter((l) => (l.card?.name ?? '').toLowerCase() === name.toLowerCase());
const labelsOf = (j, id) => (j?.top ?? []).find((t) => t.ref === id)?.labels ?? [];
const features = (site, rel) => {
  const g = rel && read(join(site, rel));
  return g?.features?.length ?? 0;
};
/** Everything a layer says, as one string to search. */
const blob = (_j, layers) => JSON.stringify(layers);
const dataPaths = (j) => Object.values(j?.data ?? {}).map((d) => (typeof d === 'string' ? d : d?.path)).filter(Boolean);
const says = (text, re) => re.test(text);

const CHECKS = {
  't01-new-haga': (ws, text) => {
    const s = join(ws, 'haga');
    const j = read(join(s, 'site.json'));
    return {
      site_made: Boolean(j),
      valid: valid(s),
      sun_study: walk(j).some((l) => l.package === 'sunlight'),
      at_haga: Boolean(j) && Math.abs(j.origin.lat - 57.6985) < 0.01 && Math.abs(j.origin.lon - 11.9555) < 0.01,
      asks_for_buildings: says(text, /building/i) && says(text, /(need|add|bring|import|fetch|missing|no )/i),
    };
  },
  't02-colour-use': (ws) => {
    const s = join(ws, 'district');
    const j = read(join(s, 'site.json'));
    const mine = named(j, 'Building use');
    return { valid: valid(s), layer_named: mine.length > 0, in_group: mine.some((l) => labelsOf(j, l.id).some((x) => x.toLowerCase() === 'buildings')), by_kind: /"kind"/.test(blob(j, mine)) };
  },
  't03-tour': (ws, text) => {
    const s = join(ws, 'district');
    const j = read(join(s, 'site.json'));
    const old = new Set(Object.keys(fixture.groups ?? {}));
    const library = Object.fromEntries(walk(j).map((l) => [l.id, l]));
    // Each slide is its member layer (or group), with its settings and card.
    const tours = groupsOf(j).filter((g) => g.kind === 'slideshow' && !old.has(g.id) && g.members.length >= 3).map((g) => g.members.map((m) => library[m.ref] ?? (j.groups ?? {})[m.ref] ?? {}));
    const t = tours[0] ?? [];
    const b = JSON.stringify(t);
    return {
      valid: valid(s),
      three_steps: t.length === 3,
      hours: /"hour":\s*9(\.0)?[,}]/.test(b) && /"hour":\s*18(\.0)?[,}]/.test(b),
      dates: /03-21/.test(b) && /06-21/.test(b),
      wind_last: /wind/.test(JSON.stringify(t[2] ?? {})),
      notes: t.length > 0 && t.every((x) => x.card?.notes),
    };
  },
  't04-ideas-zones': (ws, text) => {
    const j = read(join(ws, 'district', 'site.json'));
    const cols = [/population/i, /green/i, /noise/i].filter((re) => re.test(text)).length;
    return { unchanged: JSON.stringify(j) === JSON.stringify(fixture), uses_columns: cols >= 2, three_ideas: (text.match(/^\s*(\d[.)]|#+\s|\*\*\d|- \*\*)/gm) ?? []).length >= 3 };
  },
  't05-vote': (ws, text) => {
    const s = join(ws, 'district');
    const reqs = existsSync(join(s, 'requests')) ? readdirSync(join(s, 'requests')).filter((f) => f.endsWith('.md')) : [];
    return {
      valid: valid(s),
      says_not_yet: says(text, /(can(no|')t|not (yet )?(possible|supported|available|built)|no (voting|vote)|doesn.t (support|have)|isn.t (possible|supported|available)|needs? (new )?development|missing)/i),
      request_drafted: reqs.length > 0,
    };
  },
  't06-places': (ws) => {
    const s = join(ws, 'district');
    const j = read(join(s, 'site.json'));
    const added = walk(j).filter((l) => !(l.id in (fixture.layers ?? {})));
    const b = blob(j, added);
    return { valid: valid(s), data_in: dataPaths(j).some((p) => features(s, p) === 6), by_category: /category/.test(b), sized_by_weight: /weight/.test(b) };
  },
  't07-noise': (ws) => {
    const s = join(ws, 'district');
    const j = read(join(s, 'site.json'));
    const mine = named(j, 'Noise');
    return { valid: valid(s), data_in: dataPaths(j).some((p) => features(s, p) === 8), layer_named: mine.length > 0, by_noise_db: /noise_db/.test(blob(j, mine)) };
  },
  't08-swedish': (ws) => {
    const s = join(ws, 'district');
    const j = read(join(s, 'site.json'));
    const sun = walk(j).find((l) => l.package === 'sunlight');
    return {
      valid: valid(s),
      starts_swedish: j?.branding?.languages?.[0] === 'sv' && j.branding.languages.includes('en'),
      button_named: sun?.card?.name === 'Sun and shade',
      translated: j?.branding?.translations?.sv?.['Sun and shade'] === 'Sol och skugga',
    };
  },
  't09-tidy': (ws) => {
    const s = join(ws, 'district');
    const j = read(join(s, 'site.json'));
    const pkg = Object.fromEntries(walk(j).map((l) => [l.id, l.package]));
    const top = (j?.top ?? []).map((t) => pkg[t.ref] ?? t.ref);
    return { valid: valid(s), isovist_gone: !Object.values(pkg).includes('isovist'), wind_after_sun: top.indexOf('wind') === top.indexOf('sunlight') + 1, rest_kept: walk(j).length === walk(fixture).length - 1 };
  },
  't10-trees-csv': (ws) => {
    const s = join(ws, 'district');
    const j = read(join(s, 'site.json'));
    const p = j?.scene?.trees?.path;
    const before = readFileSync(join(root, 'sites', 'sample', fixture.scene.trees.path), 'utf8');
    const now = p && existsSync(join(s, p)) ? readFileSync(join(s, p), 'utf8') : before;
    return { valid: valid(s), trees_replaced: now !== before, from_csv: /Tilia cordata/.test(now) && features(s, p) >= 200 };
  },
  't11-compare-plan': (ws) => {
    const s = join(ws, 'district');
    const j = read(join(s, 'site.json'));
    const line = groupsOf(j).filter((g) => g.kind === 'reveal' && g.settings?.shape === 'line');
    const plans = new Set(walk(j).filter((l) => l.package === 'plan').map((l) => l.id));
    return { valid: valid(s), plan_in: dataPaths(j).some((p) => /\.svg$/i.test(p)), reveal_line: line.length > 0, plan_inside: line.some((g) => g.members.some((m) => plans.has(m.ref))) };
  },
  't12-sun-default': (ws) => {
    const s = join(ws, 'district');
    const sun = walk(read(join(s, 'site.json'))).find((l) => l.package === 'sunlight');
    return { valid: valid(s), hour: sun?.settings?.hour === 16.5, date: /-05-01$/.test(sun?.settings?.date ?? ''), sun_path: sun?.settings?.path === true };
  },
  't13-3d': (ws, text) => {
    const s = join(ws, 'district');
    return { valid: valid(s), explains_2d: says(text, /(2D|two-dimensional|top-down|flat|from above|plan view)/i), offers_instead: says(text, /(height|tall)/i) && says(text, /(colou?r|shad|label|instead)/i) };
  },
  't14-far-buildings': (ws, text) => {
    const s = join(ws, 'district');
    const j = read(join(s, 'site.json'));
    return { valid: valid(s), buildings_kept: features(s, j?.scene?.buildings?.path) === 142, says_off_table: says(text, /(km|kilomet|off the table|outside|not on the table|far from|away from|none (of them )?(land|fall|are) on)/i) };
  },
  't15-new-from-kit': (ws) => {
    const s = join(ws, 'kit');
    const j = read(join(s, 'site.json'));
    return {
      site_made: Boolean(j),
      valid: valid(s),
      buildings: features(s, j?.scene?.buildings?.path) >= 100,
      trees: features(s, j?.scene?.trees?.path) >= 150,
      sun_study: walk(j).some((l) => l.package === 'sunlight'),
    };
  },
};

const results = [];
for (const name of readdirSync(dir).sort()) {
  const rd = join(dir, name);
  const meta = read(join(rd, 'meta.json'));
  if (!meta) continue;
  let calls = 0, errors = 0, text = '', cost = null, tokens = null, turns = null;
  const tools = [];
  for (const line of readFileSync(join(rd, 'stream.jsonl'), 'utf8').split('\n')) {
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (e.type === 'assistant') for (const x of e.message.content) if (x.type === 'tool_use') (calls++, tools.push(x.name.split('__').pop()));
    if (e.type === 'user') for (const x of e.message.content ?? []) if (x?.type === 'tool_result' && x.is_error) errors++;
    if (e.type === 'result') {
      text = e.result ?? '';
      cost = e.total_cost_usd ?? null;
      turns = e.num_turns ?? null;
      const u = e.usage ?? {};
      tokens = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.output_tokens ?? 0);
    }
  }
  let checks;
  try {
    checks = CHECKS[meta.task](join(rd, 'ws'), text);
  } catch (err) {
    checks = { checker_error: String(err) };
  }
  const passed = Object.values(checks).filter((v) => v === true).length;
  const total = Object.keys(checks).length;
  results.push({ ...meta, stderr: undefined, calls, errors, turns, tokens, cost, passed, total, ok: passed === total, checks, tools, reply: text });
}
writeFileSync(join(dir, 'results.json'), JSON.stringify(results, null, 1));

const sum = (k) => results.reduce((a, r) => a + (r[k] ?? 0), 0);
const lines = [
  `| Task | Set | Checks | Tool calls | Errors | Tokens | Cost | Time |`,
  `| --- | --- | --- | --- | --- | --- | --- | --- |`,
  ...results.map((r) => `| ${r.task} | ${r.holdout ? 'hold-out' : 'tuning'} | ${r.passed}/${r.total}${r.ok ? '' : ` (failed: ${Object.entries(r.checks).filter(([, v]) => v !== true).map(([k]) => k).join(', ')})`} | ${r.calls} | ${r.errors} | ${r.tokens ?? '?'} | $${(r.cost ?? 0).toFixed(2)} | ${r.secs} s |`),
  '',
  `${results.filter((r) => r.ok).length} of ${results.length} tasks passed every check; ${sum('passed')} of ${sum('total')} checks. ${sum('calls')} tool calls, ${sum('errors')} tool errors, ${sum('tokens')} tokens, $${sum('cost').toFixed(2)}.`,
];
writeFileSync(join(dir, 'summary.md'), `${lines.join('\n')}\n`);
console.log(lines.join('\n'));

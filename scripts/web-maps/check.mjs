// The weekly check of the web maps catalogue (#1097): one real GetMap or GetFeature for every
// built-in map, around Chalmers. A service that does not answer with a picture or features is
// listed as a warning (it is someone else's server: it must not fail our builds).
// Usage: node --experimental-strip-types scripts/web-maps/check.mjs [--strict]
import { appendFileSync } from 'node:fs';
import { WEB_MAPS } from '../../packages/sdk/src/data/web-maps.ts';
import { testBox, testWms, testWfs, pool } from './ows.mjs';

const box = testBox(null);
// SLU's copy of Lantmäteriet refuses cloud servers (403 to GitHub's runners): checked from the app.
const asked = WEB_MAPS.filter((m) => !m.appOnly);
const results = await pool(asked, 6, async (m) => {
  try {
    return { m, ...(m.kind === 'wms' ? await testWms(m.url, m.layers, box) : await testWfs(m.url, m.layers, box)) };
  } catch (e) {
    return { m, ok: false, error: String(e.message ?? e) };
  }
});
const dead = results.filter((r) => !r.ok);
const lines = results.map((r) => `| ${r.ok ? '✅' : '❌'} | ${r.m.id} | ${r.m.kind} | ${r.m.provider} | ${r.ok ? (r.m.kind === 'wms' ? `${r.bytes} bytes` : `${r.features} features`) : (r.error || `HTTP ${r.status}`).slice(0, 120)} |`);
const summary = [`## Web maps: ${results.length - dead.length} of ${results.length} answer`, '', `${WEB_MAPS.length - asked.length} more refuse cloud servers and are checked from the app.`, '', '| | Map | Kind | Provider | Answer |', '|---|---|---|---|---|', ...lines, ''].join('\n');
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
for (const r of dead) console.log(`::warning::Web map ${r.m.id} (${r.m.provider}) did not answer: ${(r.error || `HTTP ${r.status}`).slice(0, 200)}`);
if (process.argv.includes('--strict') && dead.length) process.exit(1);

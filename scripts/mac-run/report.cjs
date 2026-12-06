// report.html of a scripted run: main and the port side by side, button by button, with how much
// each picture changed, the EPC card, the redesign flows' click counts against the earlier walks,
// every error, and the videos. Everything links into the run's folder, which stays on this computer.
const fs = require('node:fs');
const path = require('node:path');

// Clicks of the 5 December re-walks (project files chalmers-rewalk-2/counts.md), same steps.
const REFERENCE = {
  'New table': { main: 16, port: 16, redesign: 9, note: 'Home click + name, place, table, scale (stages 1-2)' },
  'One-drop data': { main: 21, port: 21, redesign: 10, note: 'files, sorting, Start from (stages 3-4); the Chalmers walk had 6 files incl. a 3D model' },
};

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** How much two pictures differ: the share of pixels that changed clearly, at a small common size. */
async function differ(page, a, b) {
  if (!a || !b || !fs.existsSync(a) || !fs.existsSync(b)) return null;
  const url = (f) => `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`;
  return page.evaluate(
    async ([ua, ub]) => {
      const load = (u) => new Promise((ok, fail) => Object.assign(new Image(), { onload() { ok(this); }, onerror: fail, src: u }));
      const [ia, ib] = await Promise.all([load(ua), load(ub)]);
      const w = 480;
      const h = Math.round((ia.height / ia.width) * w);
      const px = (img) => {
        const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0, w, h);
        return g.getImageData(0, 0, w, h).data;
      };
      const [pa, pb] = [px(ia), px(ib)];
      let changed = 0;
      for (let i = 0; i < pa.length; i += 4) if (Math.abs(pa[i] - pb[i]) + Math.abs(pa[i + 1] - pb[i + 1]) + Math.abs(pa[i + 2] - pb[i + 2]) > 60) changed++;
      return Math.round((changed / (w * h)) * 1000) / 10;
    },
    [url(a), url(b)],
  );
}

async function writeReport(browser, report, out) {
  const rel = (f) => (f ? path.relative(out, f).split(path.sep).join('/') : '');
  const img = (f, w = 360) => (f && fs.existsSync(f) ? `<a href="${esc(rel(f))}"><img src="${esc(rel(f))}" width="${w}" loading="lazy"></a>` : '<span class="none">none</span>');
  const page = await (await browser.newContext()).newPage();
  const [mainSide, portSide] = ['main', 'port'].map((s) => report.compare.find((c) => c.side === s));
  const parts = [];
  const counts = [];

  // ---- Summary
  parts.push(`<h1>MR Studio scripted run</h1><p>${esc(report.started)} · ${esc(report.platform)} · ${esc(report.engine)} · ${report.minutes} min</p>
  <table class="facts"><tr><th>main</th><td>${esc(report.builds.main ?? 'not run')}</td><td>${esc(report.sites.main ?? '')}</td></tr>
  <tr><th>port</th><td>${esc(report.builds.port)}</td><td>${esc(report.sites.port ?? '')}</td></tr></table>
  <p class="private">Pictures and videos marked PRIVATE show licensed data (SGU, under FUK): keep them on this computer. Do not upload them, attach them or put them in a repository.</p>`);
  if (report.fatal?.length) parts.push(`<h2 class="bad">Scenes that stopped</h2>${report.fatal.map((f) => `<pre>${esc(f.scene)}: ${esc(f.error)}</pre>`).join('')}`);

  // ---- Compare
  if (portSide) {
    const names = [...new Set([...(mainSide?.buttons ?? []).map((b) => b.name), ...portSide.buttons.map((b) => b.name)])];
    const onlyMain = (mainSide?.names ?? []).filter((n) => !(portSide.names ?? []).includes(n));
    const onlyPort = (portSide.names ?? []).filter((n) => !(mainSide?.names ?? []).includes(n));
    parts.push(`<h2>The table, main against the port</h2>
    <p>${(portSide.names ?? []).length} buttons on the port${mainSide ? `, ${(mainSide.names ?? []).length} on main` : ''}. Change = share of the picture that differs clearly (0 = the same, 100 = all different); the base map tiles, sun and animation move, so a few % is normal.</p>
    ${onlyMain.length ? `<p class="bad">Only on main: ${onlyMain.map(esc).join(', ')}</p>` : ''}${onlyPort.length ? `<p class="warn">Only on the port: ${onlyPort.map(esc).join(', ')}</p>` : ''}
    <h3>At rest</h3><table class="grid"><tr><th></th><th>main</th><th>port</th><th>change</th></tr>
    <tr><th>table</th><td>${img(mainSide?.atRest?.table)}</td><td>${img(portSide.atRest?.table)}</td><td>${(await differ(page, mainSide?.atRest?.table, portSide.atRest?.table)) ?? '–'} %</td></tr>
    <tr><th>frame rate</th><td>${esc(JSON.stringify(mainSide?.perf?.['at rest'] ?? ''))}</td><td>${esc(JSON.stringify(portSide.perf?.['at rest'] ?? ''))}</td><td></td></tr>
    <tr><th>controller</th><td>${img(mainSide?.atRest?.tv)}</td><td>${img(portSide.atRest?.tv)}</td><td>${(await differ(page, mainSide?.atRest?.tv, portSide.atRest?.tv)) ?? '–'} %</td></tr></table>
    <h3>Every button</h3><table class="grid"><tr><th>button</th><th>main table</th><th>port table</th><th>change</th><th>port controller</th><th>steps main / port</th><th>controls tried</th><th>errors</th><th>table frame rate</th></tr>`);
    for (const name of names) {
      const m = mainSide?.buttons.find((b) => b.name === name);
      const p = portSide.buttons.find((b) => b.name === name);
      const change = await differ(page, m?.shots[0]?.table, p?.shots[0]?.table);
      const errors = [...(m?.errors ?? []).map((e) => `main: ${e}`), ...(p?.errors ?? []).map((e) => `port: ${e}`)];
      const controls = p?.controls ?? [];
      const fps = (r, who) => (r?.perf ?? []).filter((w) => w.role === 'table').map((w) => `${who}: ${w.fps} fps, worst ${w.worst_ms} ms<br><small>${w.layers.map(esc).join('<br>')}</small>`).join('');
      const perf = [fps(m, 'main'), fps(p, 'port')].filter(Boolean).join('<br>');
      const cls = errors.length || !m || !p || (change ?? 0) > 25 || controls.some((c) => !c.ok) ? ' class="look"' : '';
      parts.push(`<tr${cls}><th>${esc(name)}${p?.private || m?.private ? ' <span class="private">PRIVATE</span>' : ''}</th><td>${img(m?.shots[0]?.table, 300)}</td><td>${img(p?.shots[0]?.table, 300)}</td><td>${change ?? '–'} %</td><td>${img(p?.shots[0]?.tv, 240)}</td>
        <td>${m?.steps ?? '–'} / ${p?.steps ?? '–'}${p?.shots.length > 1 ? `<br>${p.shots.slice(1).map((s) => `<a href="${esc(rel(s.table))}">${s.step}</a>`).join(' ')}` : ''}</td>
        <td>${controls.length ? `${controls.filter((c) => c.ok).length} of ${controls.length} ok<br><small>${controls.filter((c) => !c.ok || c.errors.length).map((c) => esc(`${c.label}: ${c.errors.join('; ')}`)).join('<br>')}</small>` : '–'}</td>
        <td><small>${errors.slice(0, 6).map(esc).join('<br>') || '–'}</small></td><td>${perf || '–'}</td></tr>`);
    }
    parts.push('</table>');
    for (const side of [mainSide, portSide].filter(Boolean)) {
      if (side.chrome.length) parts.push(`<h3>The controller's own buttons (${side.side})</h3><div class="row">${side.chrome.map((c) => `<figure>${img(c.shot, 240)}<figcaption>${esc(c.label)}${c.errors.length ? `<br><span class="bad">${esc(c.errors.join('; '))}</span>` : ''}</figcaption></figure>`).join('')}</div>`);
      if (side.hostErrors?.length) parts.push(`<h3 class="bad">Host errors (${side.side})</h3><pre>${esc(side.hostErrors.join('\n'))}</pre>`);
    }
  }

  // ---- EPC card
  if (report.epc) {
    const e = report.epc;
    parts.push(`<h2>The EPC card</h2><p>Layer ${esc(e.layer?.name ?? 'none')}: ${e.picks?.length ?? 0} buildings picked by clicking the table.</p><div class="row">${(e.picks ?? [])
      .map((p) => `<figure>${img(p.card ?? p.tv, 320)}<figcaption><b>${esc(p.name)}</b> · class ${esc(p.badge)}<br>${esc(p.compare)}<br>${esc(p.facts.join(', '))}</figcaption></figure>`)
      .join('')}</div>`);
  }

  // ---- Flows
  if (report.flows) {
    const f = report.flows;
    for (const [flow, n] of Object.entries(f.counts)) counts.push([flow, n, REFERENCE[flow]]);
    parts.push(`<h2>The redesign flows</h2><table class="grid"><tr><th>flow</th><th>clicks now</th><th>main 4 Dec</th><th>port</th><th>redesign re-walk</th><th></th></tr>${counts
      .map(([flow, n, r]) => `<tr><th>${esc(flow)}</th><td><b>${n}</b></td><td>${r?.main ?? '–'}</td><td>${r?.port ?? '–'}</td><td>${r?.redesign ?? '–'}</td><td><small>${esc(r?.note ?? '')}</small></td></tr>`)
      .join('')}</table>
    <h3>Checks</h3><ul>${f.checks.map((c) => `<li class="${c.ok ? 'ok' : 'bad'}">${c.ok ? '✓' : '✗'} ${esc(c.what)} <small>${esc(c.detail)}</small></li>`).join('')}</ul>
    <div class="row">${Object.entries(f.shots).map(([n, s]) => `<figure>${img(s, 420)}<figcaption>${esc(n)}</figcaption></figure>`).join('')}</div>`);
  }

  // ---- Failures, videos
  const failures = [...report.compare.flatMap((c) => c.failures.map((x) => ({ ...x, scene: `compare ${c.side}` }))), ...(report.epc?.failures ?? []).map((x) => ({ ...x, scene: 'EPC' })), ...(report.flows?.failures ?? []).map((x) => ({ ...x, scene: 'flows' }))];
  if (failures.length) parts.push(`<h2 class="bad">Steps that failed (${failures.length})</h2><table class="grid">${failures.map((x) => `<tr><th>${esc(x.scene)}</th><td>${esc(x.what)}</td><td><small>${esc(x.error)}</small></td><td>${img(x.shot, 240)}</td></tr>`).join('')}</table>`);
  const videos = [...report.compare.flatMap((c) => c.video ?? []), report.epc?.video, report.flows?.video].filter((v) => v && fs.existsSync(v));
  const mp4 = (v) => (fs.existsSync(v.replace(/\.webm$/, '.mp4')) ? ` · <a href="${esc(rel(v.replace(/\.webm$/, '.mp4')))}">MP4</a>` : '');
  if (videos.length) parts.push(`<h2>Videos</h2>${videos.map((v) => `<figure><video src="${esc(rel(v))}" controls preload="metadata" width="960"></video><figcaption>${esc(path.basename(v))}${/PRIVATE/.test(v) ? ' <span class="private">PRIVATE</span>' : ''}${mp4(v)}</figcaption></figure>`).join('')}`);
  const errorsAll = [...(report.epc?.errors ?? []), ...(report.flows?.errors ?? [])];
  if (errorsAll.length) parts.push(`<h2>Page errors in EPC and flows</h2><pre>${esc([...new Set(errorsAll)].slice(0, 80).join('\n'))}</pre>`);

  const html = `<!doctype html><meta charset="utf-8"><title>MR Studio run ${esc(report.started)}</title><style>
  body{font:15px/1.4 -apple-system,system-ui,sans-serif;margin:24px;color:#1d1f23;background:#fbfaf7}
  table.grid{border-collapse:collapse}table.grid td,table.grid th{border:1px solid #ddd;padding:6px;vertical-align:top;text-align:left}
  tr.look{background:#fff3e6}.bad{color:#b3261e}.warn{color:#9a6700}.ok{color:#1b7f3b}.none{color:#999}
  .private{color:#fff;background:#b3261e;padding:1px 6px;border-radius:4px;font-size:12px}
  p.private{display:inline-block;font-size:14px;padding:6px 10px}
  .row{display:flex;flex-wrap:wrap;gap:12px}figure{margin:0}figcaption{font-size:13px;color:#555;max-width:420px}
  img{border:1px solid #ccc;background:#000}pre{white-space:pre-wrap;background:#f1efe9;padding:8px}
  </style>${parts.join('\n')}`;
  fs.writeFileSync(path.join(out, 'report.html'), html);
  await page.context().close();
  // The click counts as one line each, for a message.
  fs.writeFileSync(path.join(out, 'counts.txt'), counts.map(([flow, n, r]) => `${flow}: ${n} clicks${r ? ` (redesign re-walk ${r.redesign}, main ${r.main})` : ''}`).join('\n') + '\n');
}

module.exports = { writeReport };

// The stage of a scripted run (scripts/mac-run/README.md): hosts, a recorded page that shows the
// table and the controller (or the editor) side by side, and `act`, which captions each step,
// moves a pointer to what it clicks, rings the click, counts it and then does it. The recording
// is a tutorial as well as a test: every click is seen and every step says what the author is doing.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/** One `mrstudio dev` host of one build (main or the port), restartable on another table at the same port. */
class Host {
  constructor(build, { out, label, backend }) {
    this.build = build; // { cli, web, layers, root }
    this.out = out;
    this.label = label;
    this.backend = backend;
    this.proc = null;
    this.log = '';
  }
  get base() {
    return `http://127.0.0.1:${this.port}`;
  }
  async start(site) {
    await this.stop();
    this.port ??= await freePort();
    this.site = site;
    const args = ['dev', '--site', site, '--web', this.build.web, '--layers', this.build.layers, '--port', String(this.port), '--public-url', `http://127.0.0.1:${this.port}`];
    if (this.backend) args.push('--backend', this.backend);
    const env = { ...process.env, MRS_JOIN_PAGE: 'off', MRS_RECORDINGS_DIR: path.join(this.out, 'tmp', `${this.label}-recordings`) };
    this.proc = spawn(this.build.cli, args, { cwd: this.build.root, stdio: ['ignore', 'pipe', 'pipe'], env });
    const logFile = path.join(this.out, `host-${this.label}.log`);
    const keep = (d) => {
      this.log += d;
      fs.appendFileSync(logFile, d);
    };
    this.proc.stdout.on('data', keep);
    this.proc.stderr.on('data', keep);
    const from = this.log.length;
    for (let i = 0; !/host listening/.test(this.log.slice(from)); i++) {
      if (i > 1200 || this.proc.exitCode !== null) throw new Error(`the ${this.label} host did not start on ${site}:\n${this.log.slice(from).slice(-3000)}`);
      await sleep(100);
    }
    this.code = /session code (\d+)/.exec(this.log.slice(from))?.[1];
    return this;
  }
  async stop() {
    if (!this.proc || this.proc.exitCode !== null) return;
    const gone = new Promise((r) => this.proc.once('exit', r));
    this.proc.kill('SIGTERM');
    await Promise.race([gone, sleep(5000)]);
    if (this.proc.exitCode === null) this.proc.kill('SIGKILL');
    await sleep(300);
  }
  async json(route, init) {
    const r = await fetch(this.base + route, init);
    const text = await r.text();
    if (!r.ok) throw new Error(`${route}: ${r.status} ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : null;
  }
  /** Joins the session as a surface without a browser, to send requests (as the e2e cases do). */
  join(role = 'dev') {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(`ws://127.0.0.1:${this.port}/ws`);
      const pending = new Map();
      let next = 1;
      socket.onopen = () => socket.send(JSON.stringify({ t: 'hello', protocol: 1, role }));
      socket.onerror = () => reject(new Error('could not reach the host'));
      socket.onmessage = (event) => {
        if (typeof event.data !== 'string') return;
        const m = JSON.parse(event.data);
        if (m.t === 'welcome') {
          resolve({
            state: m.state,
            request: (method, p) =>
              new Promise((done, fail) => {
                const id = next++;
                pending.set(id, { done, fail });
                socket.send(JSON.stringify({ t: 'req', id, m: method, p }));
              }),
            close: () => socket.close(),
          });
        } else if (m.t === 'res') {
          const w = pending.get(m.id);
          pending.delete(m.id);
          if (m.ok) w?.done(m.r);
          else w?.fail(new Error(m.e));
        }
      };
    });
  }
}

// ---- The recorded page --------------------------------------------------------------------------

const STAGE_W = 1920;
const STAGE_H = 1080;
const BAR_H = 150;

/** The stage page. Served on the host's own address (a route), so its frames are same-origin. */
function stageHtml(layout) {
  const area = STAGE_H - BAR_H;
  const frames =
    layout === 'pair'
      ? // The table at projector size and the controller at a 46" TV's, each at half size, side by side.
        `<div class="slot" style="left:0;top:${(area - 540) / 2}px;width:960px;height:540px"><iframe id="table" style="width:1920px;height:1080px;transform:scale(.5)"></iframe><span class="tag">Table</span></div>
         <div class="slot" style="left:960px;top:${(area - 540) / 2}px;width:960px;height:540px"><iframe id="tv" style="width:1920px;height:1080px;transform:scale(.5)"></iframe><span class="tag">Controller</span></div>`
      : `<div class="slot" style="left:0;top:0;width:${STAGE_W}px;height:${area}px"><iframe id="main" style="width:${STAGE_W}px;height:${area}px"></iframe></div>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>MR Studio run</title><style>
  html,body{margin:0;width:${STAGE_W}px;height:${STAGE_H}px;overflow:hidden;background:#20242b;font:16px/1.3 -apple-system,"Segoe UI",system-ui,sans-serif}
  .slot{position:absolute;overflow:hidden;background:#000}
  body.shooting #pointer,body.shooting .ring,body.shooting .keys,body.shooting .tag{visibility:hidden}
  .slot iframe{border:0;transform-origin:0 0;background:#000;display:block}
  .tag{position:absolute;left:10px;top:8px;background:rgba(0,0,0,.55);color:#fff;font-size:13px;padding:2px 8px;border-radius:9px;pointer-events:none}
  #bar{position:absolute;left:0;right:0;bottom:0;height:${BAR_H}px;background:#fbfaf7;border-top:4px solid #e07a2f;display:flex;align-items:center;padding:0 36px;gap:28px;box-sizing:border-box}
  #step{font-size:18px;color:#7a6f63;min-width:180px}
  #step b{display:block;font-size:15px;color:#e07a2f;letter-spacing:.06em;text-transform:uppercase}
  #words{flex:1}
  #title{font-size:34px;font-weight:600;color:#1d1f23}
  #sub{font-size:20px;color:#5d5750;margin-top:4px}
  #clicks{font-size:18px;color:#7a6f63;text-align:right}
  #clicks b{display:block;font-size:40px;color:#1d1f23}
  #pointer{position:fixed;left:0;top:0;width:26px;height:26px;margin:-13px 0 0 -13px;border-radius:50%;background:rgba(224,122,47,.35);border:3px solid #e07a2f;z-index:10;pointer-events:none;transition:transform .45s cubic-bezier(.3,.7,.3,1);transform:translate(${STAGE_W / 2}px,${STAGE_H / 2}px)}
  .ring{position:fixed;width:20px;height:20px;margin:-10px 0 0 -10px;border-radius:50%;border:4px solid #e07a2f;z-index:11;pointer-events:none;animation:ring .7s ease-out forwards}
  @keyframes ring{from{transform:scale(.6);opacity:1}to{transform:scale(3.4);opacity:0}}
  .keys{position:fixed;z-index:12;background:#1d1f23;color:#fff;font-size:22px;padding:6px 14px;border-radius:8px;pointer-events:none;animation:fade 1.4s forwards}
  @keyframes fade{0%,70%{opacity:1}to{opacity:0}}
  #title-card{position:fixed;inset:0;background:#fbfaf7;display:none;flex-direction:column;justify-content:center;padding:0 160px;z-index:20}
  #title-card h1{font-size:64px;margin:0 0 18px;color:#1d1f23}
  #title-card p{font-size:28px;color:#5d5750;margin:0}
  #before{position:fixed;inset:0 0 ${BAR_H}px 0;background:#fbfaf7;display:none;z-index:19;padding:48px 64px;box-sizing:border-box;gap:48px}
  #before .pic{flex:0 0 900px;height:100%;background:#0e1624;border-radius:10px;display:flex;justify-content:center;overflow:hidden;position:relative}
  #before .pic canvas,#before .pic img,#before .pic video{max-width:100%;max-height:100%;object-fit:contain;margin:auto}
  #before .facts{flex:1;min-width:0;color:#1d1f23}
  #before h2{font-size:40px;margin:0 0 6px} #before .kind{font-size:22px;color:#e07a2f;margin:0 0 22px;text-transform:uppercase;letter-spacing:.05em}
  #before p{font-size:22px;color:#4d4842;margin:0 0 14px}
  #before table{border-collapse:collapse;font-size:16px;margin-top:18px;table-layout:fixed;width:100%}
  #before td,#before th{border:1px solid #ddd6cc;padding:6px 8px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;text-align:left}
  #before th{background:#efe9e0}
  </style></head><body>${frames}
  <div id="bar"><div id="step"><b id="scene"></b><span id="count"></span></div><div id="words"><div id="title"></div><div id="sub"></div></div><div id="clicks"><b id="n">0</b>clicks</div></div>
  <div id="pointer"></div><div id="title-card"><h1></h1><p></p></div><div id="before"><div class="pic"></div><div class="facts"></div></div>
  <script>
  window.__stage = {
    caption(scene, title, sub, count) {
      document.getElementById('scene').textContent = scene || '';
      document.getElementById('title').textContent = title || '';
      document.getElementById('sub').textContent = sub || '';
      document.getElementById('count').textContent = count || '';
    },
    clicks(n) { document.getElementById('n').textContent = n; },
    point(x, y) { document.getElementById('pointer').style.transform = 'translate(' + x + 'px,' + y + 'px)'; },
    ring(x, y) { const r = document.createElement('div'); r.className = 'ring'; r.style.left = x + 'px'; r.style.top = y + 'px'; document.body.append(r); setTimeout(() => r.remove(), 800); },
    keys(text, x, y) { const k = document.createElement('div'); k.className = 'keys'; k.textContent = text; k.style.left = (x ?? ${STAGE_W / 2 - 40}) + 'px'; k.style.top = (y ?? ${STAGE_H - BAR_H - 70}) + 'px'; document.body.append(k); setTimeout(() => k.remove(), 1500); },
    // A file as it is before it comes in: a plain drawing of it, what it holds and its first rows.
    before(spec) {
      const box = document.getElementById('before');
      if (!spec) { box.style.display = 'none'; box.querySelector('.pic').replaceChildren(); return; }
      box.style.display = 'flex';
      const pic = box.querySelector('.pic');
      const facts = box.querySelector('.facts');
      pic.replaceChildren();
      if (spec.features) {
        const c = document.createElement('canvas'); c.width = 900; c.height = 860; pic.append(c);
        const g = c.getContext('2d');
        let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
        const walk = (co, f) => (typeof co[0] === 'number' ? f(co) : co.forEach((k) => walk(k, f)));
        for (const ft of spec.features) walk(ft.geometry.coordinates, ([x, y]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
        const k = Math.cos(((y0 + y1) / 2) * Math.PI / 180);
        const s = Math.min(860 / ((x1 - x0) * k || 1), 820 / ((y1 - y0) || 1));
        const P = ([x, y]) => [20 + (x - x0) * k * s, 840 - (y - y0) * s];
        g.lineWidth = 1; g.strokeStyle = '#7fb3ff'; g.fillStyle = 'rgba(127,179,255,.35)';
        for (const ft of spec.features) {
          const t = ft.geometry.type, co = ft.geometry.coordinates;
          const ring = (r) => { g.beginPath(); r.forEach((q, i) => { const [a, b] = P(q); i ? g.lineTo(a, b) : g.moveTo(a, b); }); };
          if (t === 'Point') { const [a, b] = P(co); g.fillStyle = '#7ee08a'; g.fillRect(a - 1, b - 1, 2.4, 2.4); }
          else if (t === 'LineString') { ring(co); g.stroke(); }
          else if (t === 'MultiLineString') co.forEach((l) => { ring(l); g.stroke(); });
          else if (t === 'Polygon') { ring(co[0]); g.fill(); g.stroke(); }
          else if (t === 'MultiPolygon') co.forEach((pl) => { ring(pl[0]); g.fill(); g.stroke(); });
        }
      } else if (spec.image) { const i = document.createElement('img'); i.src = spec.image; pic.append(i); }
      else if (spec.video) { const v = document.createElement('video'); v.src = spec.video; v.muted = true; v.autoplay = true; v.loop = true; pic.append(v); }
      facts.innerHTML = '';
      const add = (tag, text, cls) => { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; facts.append(e); return e; };
      add('div', spec.kind || 'Before it comes in', 'kind'); add('h2', spec.name);
      for (const line of spec.lines || []) add('p', line);
      if (spec.rows?.length) {
        const cols = Object.keys(spec.rows[0]).slice(0, 6);
        const t = document.createElement('table');
        t.innerHTML = '<tr>' + cols.map((c) => '<th></th>').join('') + '</tr>' + spec.rows.map(() => '<tr>' + cols.map(() => '<td></td>').join('') + '</tr>').join('');
        cols.forEach((c, i) => (t.rows[0].cells[i].textContent = c));
        spec.rows.forEach((r, j) => cols.forEach((c, i) => (t.rows[j + 1].cells[i].textContent = r[c] == null ? '' : String(r[c]))));
        facts.append(t);
      }
    },
    card(title, sub) { const c = document.getElementById('title-card'); c.style.display = title ? 'flex' : 'none'; c.querySelector('h1').textContent = title || ''; c.querySelector('p').textContent = sub || ''; },
  };
  </script></body></html>`;
}

/**
 * A recorded stage on `host`: one browser context with a video, the stage page and its frames.
 * `name` names the video; `counter` is the scene's click count.
 */
async function openStage(browser, host, { name, layout, out, video, scale, init }) {
  const context = await browser.newContext({
    viewport: { width: STAGE_W, height: STAGE_H },
    deviceScaleFactor: scale,
    ...(video ? { recordVideo: { dir: path.join(out, 'tmp', 'video'), size: { width: STAGE_W, height: STAGE_H } } } : {}),
  });
  const errors = [];
  // Base map tiles from the internet are kept as they are on the Mac; offline they fail quietly.
  if (init) await context.addInitScript(init.script, init.arg);
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push({ at: Date.now(), text: `pageerror: ${e.message}` }));
  page.on('console', (m) => m.type() === 'error' && errors.push({ at: Date.now(), text: `${new URL(m.location().url || host.base, host.base).pathname}: ${m.text()}` }));
  const stageUrl = `${host.base}/__stage-${layout}`;
  await context.route(stageUrl, (route) => route.fulfill({ contentType: 'text/html', body: stageHtml(layout) }));
  await page.goto(stageUrl);
  const stage = new Stage({ page, context, host, name, out, errors, layout });
  return stage;
}

class Stage {
  constructor(o) {
    Object.assign(this, o);
    this.clicks = 0;
    this.steps = [];
    this.scene = '';
  }
  /** A frame of the stage: `table`, `tv` or `main`. */
  frame(id) {
    return this.page.frameLocator(`#${id}`);
  }
  async load(id, address) {
    const url = /^https?:/.test(address) ? address : this.host.base + address;
    await this.page.locator(`#${id}`).evaluate((f, u) => (f.src = u), url);
    // Wait for the frame's document to be this address.
    const handle = await this.page.locator(`#${id}`).elementHandle();
    for (let i = 0; i < 200; i++) {
      const f = await handle.contentFrame();
      if (f && f.url().startsWith(url.split('#')[0].split('?')[0])) {
        await f.waitForLoadState('domcontentloaded').catch(() => {});
        return f;
      }
      await sleep(100);
    }
    throw new Error(`${address} did not load in the ${id} frame`);
  }
  async contentFrame(id) {
    return (await this.page.locator(`#${id}`).elementHandle()).contentFrame();
  }
  /** Says what the author is doing now, on the bar under the frames (also the step log). */
  async say(title, sub = '') {
    this.steps.push({ at: Date.now(), scene: this.scene, title, sub, clicks: this.clicks });
    await this.page.evaluate(([s, t, u, c]) => window.__stage.caption(s, t, u, c), [this.scene, title, sub, `step ${this.steps.length}`]).catch(() => {});
  }
  async titleCard(title, sub, ms = 2500) {
    await this.page.evaluate(([t, s]) => window.__stage.card(t, s), [title, sub]);
    await sleep(ms);
    await this.page.evaluate(() => window.__stage.card(''));
  }
  /** Shows a file as it is before it comes in (see the page's before()), for `ms`. */
  async before(spec, ms = 5000) {
    await this.page.evaluate((s) => window.__stage.before(s), spec);
    await sleep(ms);
    await this.page.evaluate(() => window.__stage.before(null));
  }
  async pointAt(locator) {
    await locator.scrollIntoViewIfNeeded({ timeout: 10_000 }).catch(() => {});
    const box = await locator.boundingBox({ timeout: 10_000 });
    if (!box) return null;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await this.page.evaluate(([px, py]) => window.__stage.point(px, py), [x, y]);
    // The real pointer glides there too, so what reacts to hover does, as under a hand.
    if (this.glide) await this.page.mouse.move(x, y, { steps: 12 }).catch(() => {});
    await sleep(500);
    return { x, y };
  }
  async count(n = 1) {
    this.clicks += n;
    await this.page.evaluate((c) => window.__stage.clicks(c), this.clicks).catch(() => {});
  }
  /**
   * One thing the author does, with its caption: moves the pointer there, rings it and does it.
   * how: click (default), tap (a plain click at the spot), fill (value), check, select (value), files (value), hover. `count: false`
   * leaves it out of the click count (a step the script does that the author would not).
   */
  async act(locator, title, { how = 'click', value, sub, count = true, modifiers, wait = 700 } = {}) {
    if (title) await this.say(title, sub);
    const at = await this.pointAt(locator);
    if (at && how !== 'hover') await this.page.evaluate(([x, y]) => window.__stage.ring(x, y), [at.x, at.y]);
    if (modifiers?.length && at) await this.page.evaluate(([k, x, y]) => window.__stage.keys(k, x + 20, y + 20), [modifiers.join('+') + ' + click', at.x, at.y]);
    switch (how) {
      case 'click':
        await locator.click({ modifiers, timeout: 15_000 });
        break;
      case 'tap':
        // A click where the pointer is: for a card that redraws all the time (a playing sun),
        // which never holds still long enough for a checked click.
        if (!at) throw new Error('not on screen');
        await this.page.mouse.click(at.x, at.y);
        break;
      case 'type':
        // Typed key by key, as a person would, so a recording shows the words arrive.
        await locator.fill('', { timeout: 15_000 });
        await locator.pressSequentially(String(value), { delay: 45 });
        await locator.blur().catch(() => {});
        break;
      case 'fill':
        await locator.fill(String(value), { timeout: 15_000 });
        await locator.blur().catch(() => {});
        break;
      case 'check':
        await locator.check({ timeout: 15_000 });
        break;
      case 'select':
        await locator.selectOption(value, { timeout: 15_000 });
        break;
      case 'files':
        await locator.setInputFiles(value, { timeout: 15_000 });
        break;
      case 'hover':
        await locator.hover({ timeout: 15_000 });
        break;
    }
    if (count && how !== 'hover') await this.count();
    await sleep(wait);
  }
  async key(frameId, keys, title) {
    if (title) await this.say(title);
    await this.page.evaluate((k) => window.__stage.keys(k), keys);
    const f = await this.contentFrame(frameId);
    await f.locator('body').press(keys);
    await this.count();
    await sleep(600);
  }
  /** A screenshot of one frame (or the whole stage), at the frame's own size when the scale is 2. */
  async shot(file, id) {
    // A frame's picture is a clip of the stage where the frame sits (its place never moves), so a
    // busy page that never holds still is still pictured.
    const clip = id ? await this.page.locator(`#${id}`).boundingBox().catch(() => null) : null;
    const target = { screenshot: (o) => this.page.screenshot({ ...o, ...(clip ? { clip } : {}) }) };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // A frame's picture is the page alone, without the pointer and the rings over it.
    if (id) await this.page.evaluate(() => document.body.classList.add('shooting')).catch(() => {});
    await target.screenshot({ path: file, timeout: 30_000 }).catch((e) => this.errors.push({ at: Date.now(), text: `screenshot ${path.basename(file)}: ${e.message}` }));
    if (id) await this.page.evaluate(() => document.body.classList.remove('shooting')).catch(() => {});
    return file;
  }
  /** Errors logged since `since`. */
  errorsSince(since) {
    return this.errors.filter((e) => e.at >= since).map((e) => e.text);
  }
  /** Closes the stage and moves its video to `out/videos/<name>.webm`. */
  async close() {
    const video = this.page.video();
    await this.context.close();
    if (!video) return null;
    const file = path.join(this.out, 'videos', `${this.name}.webm`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await video.saveAs(file).catch(() => {});
    await video.delete().catch(() => {});
    return file;
  }
}

module.exports = { Host, openStage, freePort, sleep, STAGE_W, STAGE_H };

// Engine smoke (#261): the table, the controller and the editor in one browser engine, with
// every core layer turned on and off and the display colour pass on, as the desktop app would
// show them. It fails on any error a page throws, on a layer that is on and has failed (by its
// name, #514), and on a frame that takes over 5 s, which is
// how an engine-only hang shows (PR 220: SVG filters froze WebKit on the Mac).
//
//   pnpm build && cargo build -p mrs-cli && node scripts/smoke.cjs [chromium|webkit|msedge] [screenshot-dir]
//
// CI runs it with WebKit on macOS (the Mac app's WKWebView) and with Edge on Windows (WebView2's
// engine); the cases in scripts/e2e/ cover the rest in Chromium. When an engine trap is found, add a check
// for it under "Known engine traps".
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const playwright = require('playwright');

const root = path.resolve(__dirname, '..');
const engine = process.argv[2] || 'chromium';
const shots = process.argv[3];
const port = 4198;
const base = `http://127.0.0.1:${port}`;
/**
 * A frame slower than this fails the run. CI runners draw without a graphics card, where turning
 * a layer off or on can take 2 to 3 s; the WebKit freeze this guards against held for good.
 */
const LONGEST_FRAME_MS = 5000;
/** Long enough for a layer to load its data and draw a few seconds. */
const LAYER_MS = 2500;
/** What a mistake in a layer's code says when it is caught, as against missing data or a service that is away. */
const CODE_FAULT = /is not a function|is not defined|is not iterable|is not a constructor|Cannot read prop|Cannot set prop|undefined is not|null is not|TypeError|ReferenceError|RangeError|kept failing while it ran/i;
/** What the run is doing now, for page errors. */
let step = 'loading';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** How long one step may take before the run fails and names it. A browser or host that stops
 * answering once held a release for six hours with no line in the log (#848). */
const STEP_MS = 120000;
/** `work`, or a failure naming `what` after `ms`. */
function within(what, work, ms = STEP_MS) {
  let timer;
  const late = new Promise((_, fail) => {
    timer = setTimeout(() => fail(new Error(`${what}: no answer within ${ms / 1000} s (${step})`)), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** A screenshot for the run's artifacts, tried twice. Without a frame it is said, not failed. */
async function picture(page, file, what) {
  for (const timeout of [20000, 40000]) {
    try {
      await page.screenshot({ path: path.join(shots, file), timeout });
      return;
    } catch (e) {
      console.warn(`  ${what}: no frame to screenshot within ${timeout / 1000} s (${e.message.split('\n')[0]})`);
    }
  }
}

/** A strong colour pass, so every part of the shell's colour.js is on. */
const COLOUR = { saturation: 1.2, contrast: 1.1, brightness: 0.95, gamma: 1.3, temperature: 0.3, tint: 0.1 };

/** Measures the longest gap between frames, from when `__mrsFrames.reset()` is called. */
const FRAME_METER = `(() => {
  let last = 0, longest = 0;
  const tick = (now) => {
    if (last && document.visibilityState === 'visible') longest = Math.max(longest, now - last);
    last = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  window.__mrsFrames = { reset: () => { longest = 0; last = 0; }, longest: () => longest };
})();`;

/** A surface without a browser, to turn layers on and off. */
function join(role) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const pending = new Map();
    let next = 1;
    socket.onopen = () => socket.send(JSON.stringify({ t: 'hello', protocol: 1, role }));
    socket.onerror = () => reject(new Error('could not reach the host'));
    // A closed socket answers nothing more: fail what is waiting rather than wait for ever.
    socket.onclose = () => {
      for (const waiting of pending.values()) waiting.fail(new Error('the host closed the connection'));
      pending.clear();
      reject(new Error('the host closed the connection'));
    };
    socket.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      const message = JSON.parse(event.data);
      if (message.t === 'welcome') {
        resolve({
          state: message.state,
          request: (m, p) =>
            within(
              `the host, asked ${m}`,
              new Promise((done, fail) => {
                const id = next++;
                pending.set(id, { done, fail });
                socket.send(JSON.stringify({ t: 'req', id, m, p }));
              }),
            ),
          close: () => socket.close(),
        });
      } else if (message.t === 'res') {
        const waiting = pending.get(message.id);
        pending.delete(message.id);
        if (message.ok) waiting?.done(message.r);
        else waiting?.fail(new Error(message.e));
      }
    };
  });
}

function launch() {
  if (engine === 'webkit') return playwright.webkit.launch();
  // Edge is Chromium with WebView2's build of it; on Windows runners it is installed already.
  if (engine === 'msedge') return playwright.chromium.launch({ channel: 'msedge' });
  return playwright.chromium.launch({ args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
}

(async () => {
  // The test adds layers to site.json, so it runs on a copy of the sample site.
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'mrs-smoke-'));
  fs.cpSync(path.join(root, 'sites/sample'), site, { recursive: true });
  const exe = path.join(root, 'target/debug', process.platform === 'win32' ? 'mrstudio.exe' : 'mrstudio');
  const host = spawn(exe, ['dev', '--site', site, '--web', 'packages/runtime/dist', '--port', String(port), '--backend', 'cpu', '--public-url', base], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, MRS_JOIN_PAGE: 'off' },
  });
  let log = '';
  host.stdout.on('data', (d) => (log += d));
  host.stderr.on('data', (d) => (log += d));
  const problems = [];
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await launch();
  console.log(`smoke in ${engine} ${browser.version()}`);
  try {
    for (let i = 0; !/host listening/.test(log); i++) {
      if (i > 300 || host.exitCode !== null) throw new Error(`host did not start:\n${log}`);
      await sleep(100);
    }
    const dev = await within('the host, joining', join('dev'));
    // Every core layer, the ones the sample does not have added off.
    const have = new Set(Object.values(dev.state.layers).map((l) => l.layer));
    for (const dir of fs.readdirSync(path.join(root, 'packages/layers'))) {
      const manifest = path.join(root, 'packages/layers', dir, 'layer.json');
      if (!fs.existsSync(manifest)) continue;
      const { id, category } = JSON.parse(fs.readFileSync(manifest, 'utf8'));
      if (have.has(id) || category === 'base') continue;
      await dev.request('scene.add', { use: id, active: false }).catch((e) => console.warn(`  could not add ${id}: ${e.message}`));
    }

    const open = async (url, viewport, init) => {
      const page = await browser.newPage({ viewport });
      // Scripts the shell injects go in before the first load: reloading to add them cancelled the
      // page's own module imports half way, which WebKit reports as "Importing a module script failed".
      if (init) await page.addInitScript(init);
      // Map tiles come from the internet, which a test may not reach.
      await page.route(/basemaps\.cartocdn\.com|tile\.openstreetmap\.org|arcgisonline|api\.mapbox\.com/, (route) => route.fulfill({ status: 204 }));
      await page.addInitScript(FRAME_METER);
      // A lost WebGL context is what an empty "Could not compile fragment shader" usually is:
      // say so, with the canvas, so a failure names its cause rather than a blank shader log.
      await page.addInitScript(() => {
        addEventListener('webglcontextlost', (e) => console.error(`[smoke] WebGL context lost on canvas.${String(e.target?.className || '?').replace(/\s+/g, '.')}`), true);
      });
      // WebKit reports a ResizeObserver that settles over two frames as an error; it is not one (the spec only notes it).
      // Which step was running, so an engine fault with no message of its own (a shader that will not compile) still points somewhere.
      page.on('pageerror', (e) => !/ResizeObserver loop/.test(e.message) && problems.push(`${url} (${step}): ${e.message}`));
      // Which file did not load, and why: a failed import names neither.
      page.on('requestfailed', (r) => /\/assets\//.test(r.url()) && console.warn(`  ${url} could not load ${r.url().replace(base, '')}: ${r.failure()?.errorText}`));
      page.on('console', (m) => {
        if (m.type() !== 'error') return;
        if (m.text().startsWith('[smoke] ')) problems.push(`${url} (${step}): ${m.text().slice(8)}`);
        else console.warn(`  ${url} console: ${m.text().slice(0, 200)}`);
      });
      await page.goto(base + url);
      return page;
    };
    // The desktop app's colour pass, exactly as the shell injects it on a surface.
    const table = await open('/table?intro=0', { width: 1500, height: 800 }, { path: path.join(root, 'apps/studio/src-tauri/src/colour.js') });
    // What draws WebGL here: on a runner without a graphics card it is a software renderer.
    const renderer = await within('the table page', table.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      const info = gl?.getExtension('WEBGL_debug_renderer_info');
      return gl ? String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) : 'no WebGL 2';
    }));
    console.log(`  WebGL: ${renderer}`);
    await within('the table page', table.evaluate((s) => window.__mrsColour(s), COLOUR));
    const tv = await open('/tv', { width: 1920, height: 1080 });
    // With every core layer the controller's sides can run out of room, for example when a
    // layer that cannot start shows a note under its name, and the editor warns (#614). The
    // author keeps the buttons and carries on: a modal left over the editor's map for the rest
    // of the run costs Edge's software renderer the frames the table then misses.
    const editor = await open('/edit', { width: 1440, height: 900 }, {
      content: `new MutationObserver(() => document.querySelector('dialog.ed-rail-warning [data-choice="keep"]')?.click()).observe(document, { childList: true, subtree: true });`,
    });
    await sleep(4000);

    const pages = { table, tv, editor };
    const frames = async (what) => {
      for (const [name, page] of Object.entries(pages)) {
        const longest = await within(`the ${name} page`, page.evaluate(() => window.__mrsFrames.longest()));
        if (longest > LONGEST_FRAME_MS) problems.push(`${name}: a frame took ${Math.round(longest)} ms ${what}`);
        else if (longest > 1000) console.log(`  ${name}: slowest frame ${Math.round(longest)} ms ${what}`);
        await within(`the ${name} page`, page.evaluate(() => window.__mrsFrames.reset()));
      }
    };
    await frames('while loading');

    const now = await within('the host, joining', join('dev'));
    const layers = Object.entries(now.state.layers).filter(([, l]) => !l.parent);
    for (const [id, state] of layers) {
      const was = state.active;
      step = `turning '${id}' ${was ? 'off' : 'on'}`;
      await dev.request('layer.activate', { layer: id, active: !was });
      await sleep(LAYER_MS);
      await frames(`with '${id}' ${was ? 'off' : 'on'}`);
      // A layer that throws when it starts or draws is caught by the table and shown as trouble,
      // so no page error names it. Its health does (#514): a layer that is on and not running fails the run by name.
      if (!was) {
        const seen = await within('the host, joining', join('dev'));
        const health = seen.state.layers[id]?.health;
        seen.close();
        if (health && health.status !== 'running') {
          const said = `the layer '${id}' is ${health.status}: ${health.reason ?? 'no reason given'}`;
          // Missing data or an unreachable service is the table's business and is tried again;
          // an error in the layer's own code is ours.
          if (health.status === 'failed' || CODE_FAULT.test(health.reason ?? '')) problems.push(said);
          else console.warn(`  ${said}`);
        }
      }
      // The pictures are for people to look at, not the check: a hang shows as a frame over
      // LONGEST_FRAME_MS above. On a runner that draws in software (Edge on Windows) three pages
      // can starve the screenshot of a frame for 20 s, so a missing picture is said, not failed.
      if (shots && !was) await picture(table, `${engine}-${id}.png`, `table with '${id}' on`);
      await dev.request('layer.activate', { layer: id, active: was });
      await sleep(500);
    }
    now.close();

    step = 'in Screens and calibration';
    // Present › Screens and calibration… (#382), as an author opens it to correct the colour.
    // Software drawing can keep the editor busy past Playwright's 30 s default (Edge on Windows).
    await editor.locator('.ed-tab[data-tab="present"]').click({ timeout: 90000 });
    await editor.locator('.ed-ribbon [data-command="dialog.screens"]').click({ timeout: 90000 });
    await sleep(LAYER_MS);
    await frames('in Screens and calibration');

    // Known engine traps, each found the hard way.
    // 1. SVG filters over the animated map: WebKit drew them in software and froze (PR 220, #181).
    //    A small one (the sun's soft glow in Sunlight's hero) is fine; one over half the screen is not.
    for (const [name, page] of Object.entries(pages)) {
      const large = await within(`the ${name} page`, page.evaluate(() => {
        const half = (window.innerWidth * window.innerHeight) / 2;
        const area = (e) => {
          const r = e.getBoundingClientRect();
          return r.width * r.height;
        };
        const svgs = [...document.querySelectorAll('svg')].filter((svg) => svg.querySelector('filter') && area(svg) > half);
        const styled = [...document.querySelectorAll('*')].filter((e) => /url\(/.test(getComputedStyle(e).filter) && area(e) > half);
        return svgs.length + styled.length;
      }));
      if (large > 0) problems.push(`${name}: ${large} SVG filter(s) over more than half the screen; WebKit draws them in software (#181)`);
    }

    if (shots) {
      await picture(tv, `${engine}-controller.png`, 'controller');
      await picture(editor, `${engine}-editor.png`, 'editor');
    }
    dev.close();
  } catch (e) {
    // Say what the host last wrote: a step with no answer is often the host, not the page.
    console.error(`host log, last lines:\n${log.split('\n').slice(-30).join('\n')}`);
    throw e;
  } finally {
    // A browser that stopped answering may not close either.
    await within('the browser, closing', browser.close(), 30000).catch((e) => console.warn(`  ${e.message}`));
    host.kill();
  }
  if (problems.length > 0) {
    console.error(`smoke failed in ${engine}:\n- ${problems.join('\n- ')}`);
    process.exit(1);
  }
  console.log(`smoke passed in ${engine}`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

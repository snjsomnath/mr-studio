#!/usr/bin/env node
// The scripted test run (scripts/mac-run/README.md): plays a table on main and on the port,
// button by button, opens the EPC card, walks the redesigned editor's flows with a click count,
// records it all as captioned video and writes report.html.
//
//   node scripts/mac-run/run.cjs --main <main checkout> --port <port checkout> \
//        --main-site <table on main> --port-site <table on the port> --out <folder> [options]
//
// A checkout is a built clone of mr-studio (pnpm build and cargo build -p mrs-cli, --release
// or not). Options:
//   --scenes compare,epc,flows   which scenes (default all; tutorial needs --data)
//   --data <folder>              the Chalmers table's data/ folder, for the tutorial scene
//   --browser webkit|chromium    webkit is what the Mac app draws with (default webkit on a Mac)
//   --no-video                   no recording
//   --mp4 off                    no MP4 copies of the videos (made when ffmpeg is installed)
//   --scale 1|2                  screenshot scale; 2 gives full-size frames (default 2)
//   --settle <ms>                wait after each press before the screenshot (default 3000)
//   --opening <s>                how long the opening plays (default 12)
//   --only <regex>               only the buttons whose name matches
//   --skip <regex>               buttons never pressed (default: full screen and calibrate)
//   --private <regex>            data that must stay on this computer (default ug-)
//   --private-button <name>      a button to keep private as well (repeatable)
//   --perf off                   no frame-rate pass after the compare scene
//   --backend <name>             the host's compute backend (default the host's own choice)
const fs = require('node:fs');
const path = require('node:path');
const { compareSide, epcCard, flows } = require('./scenes.cjs');
const { chalmersTutorial } = require('./tutorial.cjs');
const { writeReport } = require('./report.cjs');

function args(argv) {
  const o = { scenes: 'compare,epc,flows', video: true, scale: 2, settle: 3000, opening: 12, private: '(^|[^a-z])ug-', privateButton: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    if (key === 'noVideo') o.video = false;
    else if (key === 'privateButton') o.privateButton.push(argv[++i]);
    else o[key] = argv[++i];
  }
  return o;
}

/** A built checkout: its command line, web bundle and layers. */
function build(root) {
  root = path.resolve(root);
  const exe = process.platform === 'win32' ? 'mrstudio.exe' : 'mrstudio';
  const cli = ['release', 'debug'].map((p) => path.join(root, 'target', p, exe)).filter((f) => fs.existsSync(f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  if (!cli) throw new Error(`${root} has no built mrstudio: run cargo build -p mrs-cli there`);
  const web = path.join(root, 'packages', 'runtime', 'dist');
  if (!fs.existsSync(path.join(web, 'index.html'))) throw new Error(`${root} has no web bundle: run pnpm build there`);
  const { execFileSync } = require('node:child_process');
  const commit = (() => {
    try {
      return execFileSync('git', ['-C', root, 'log', '-1', '--format=%h %s'], { encoding: 'utf8' }).trim();
    } catch {
      return '';
    }
  })();
  return { root, cli, web, layers: path.join(root, 'packages', 'layers'), commit };
}

(async () => {
  const o = args(process.argv.slice(2));
  for (const need of ['port', 'out']) if (!o[need]) throw new Error(`--${need} is needed (see the top of this file)`);
  const out = path.resolve(o.out);
  fs.mkdirSync(path.join(out, 'tmp'), { recursive: true });
  const port = build(o.port);
  const main = o.main ? build(o.main) : null;
  const scenes = new Set(o.scenes.split(','));
  // Playwright from the port's checkout, so its version is the one installed there.
  // (MRS_PLAYWRIGHT names another copy, such as one whose browsers are already installed.)
  const pw = require(process.env.MRS_PLAYWRIGHT || require.resolve('playwright', { paths: [port.root] }));
  const engine = o.browser ?? (process.platform === 'darwin' ? 'webkit' : 'chromium');
  const launch = { headless: true };
  if (engine === 'chromium') {
    launch.args = ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];
    if (process.env.MRS_CHROMIUM) launch.executablePath = process.env.MRS_CHROMIUM;
  }
  const browser = await pw[engine].launch(launch);
  const opts = {
    out,
    video: o.video,
    scale: Number(o.scale),
    settle: Number(o.settle),
    openingS: Number(o.opening),
    maxSteps: Number(o.maxSteps ?? 25),
    maxControls: Number(o.maxControls ?? 10),
    perf: o.perf !== 'off',
    only: o.only ? new RegExp(o.only, 'i') : null,
    // Never pressed: full screen takes the window, and calibration moves the projection's corners.
    skip: new RegExp(o.skip ?? 'full ?screen|calibrat|helskärm|kalibrer', 'i'),
    privatePattern: o.private,
    privateButtons: o.privateButton,
    backend: o.backend,
    place: o.place ?? '57.6896, 11.9784',
    data: o.data,
  };
  const started = Date.now();
  const report = { started: new Date().toISOString(), engine, builds: { main: main?.commit, port: port.commit }, sites: { main: o.mainSite, port: o.portSite }, compare: [], node: process.version, platform: `${process.platform} ${process.arch}` };
  const save = () => fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(report, null, 1));
  const step = async (name, fn) => {
    const t = Date.now();
    console.log(`▶ ${name}`);
    try {
      const r = await fn();
      console.log(`  done in ${Math.round((Date.now() - t) / 1000)} s`);
      return r;
    } catch (error) {
      console.log(`  FAILED: ${error.stack ?? error}`);
      (report.fatal ??= []).push({ scene: name, error: String(error.stack ?? error).slice(0, 2000) });
      return null;
    } finally {
      save();
    }
  };
  if (scenes.has('compare')) {
    if (main && o.mainSite) {
      const r = await step('compare on main', () => compareSide(browser, opts, { label: 'main', title: 'main', build: main, site: path.resolve(o.mainSite) }));
      if (r) report.compare.push(r);
    }
    if (o.portSite) {
      const r = await step('compare on the port', () => compareSide(browser, opts, { label: 'port', title: 'the authoring model', build: port, site: path.resolve(o.portSite) }));
      if (r) report.compare.push(r);
    }
  }
  if (scenes.has('epc') && o.portSite) report.epc = await step('EPC card', () => epcCard(browser, opts, { label: 'port', build: port, site: path.resolve(o.portSite) }));
  if (scenes.has('tutorial') && o.data) report.tutorial = await step('Chalmers tutorial', () => chalmersTutorial(browser, opts, { label: 'port', build: port }, port.root));
  if (scenes.has('flows')) report.flows = await step('redesign flows', () => flows(browser, opts, { label: 'port', build: port }, port.root));
  report.minutes = Math.round((Date.now() - started) / 6000) / 10;
  save();
  await browser.close();
  // MP4 copies beside the WebM ones, for QuickTime and slides, when ffmpeg is on this computer.
  if (o.mp4 !== 'off') {
    await step('MP4 copies', async () => {
      const { execFileSync } = require('node:child_process');
      try {
        execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
      } catch {
        console.log('  no ffmpeg on this computer: WebM only (brew install ffmpeg for MP4 copies)');
        return;
      }
      const dir = path.join(out, 'videos');
      for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.endsWith('.webm')) : []) {
        const webm = path.join(dir, f);
        execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', webm, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '23', '-preset', 'veryfast', '-movflags', '+faststart', webm.replace(/\.webm$/, '.mp4')]);
      }
    });
  }
  const reportBrowser = await pw[engine].launch(launch);
  await step('report', () => writeReport(reportBrowser, report, out));
  await reportBrowser.close();
  fs.rmSync(path.join(out, 'tmp'), { recursive: true, force: true });
  console.log(`\nReport: ${path.join(out, 'report.html')}`);
  process.exit(report.fatal?.length ? 1 : 0);
})().catch((error) => {
  console.error(error.stack ?? error);
  process.exit(2);
});

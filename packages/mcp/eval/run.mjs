// Runs the MR Studio eval set (#862): each task in a fresh workspace, through Claude Code in
// headless mode, with only the MR Studio MCP server (arm "mcp") or only files and the mrstudio
// command line (arm "cli"). It calls a model, so it is run by hand, not on every push.
//
//   node packages/mcp/eval/run.mjs [--arm mcp|cli] [--model claude-sonnet-5-5] [--tasks tuning|holdout|all|t01-new-haga,t05-vote]
//                                  [--jobs 3] [--out packages/mcp/eval/runs/<date>] [--skill]
//
// Needs: `claude` logged in, `pnpm mcp` (dist/mrstudio-mcp.mjs) and `cargo build -p mrs-cli --release`.
// Then score with check.mjs. Nothing can be posted: GitHub is a dead address and gh is a stub that
// fails, so request_feature's submit (and the older submit tools) cannot reach GitHub.
import { spawn } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, createWriteStream } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..', '..');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const arm = arg('arm', 'mcp');
const model = arg('model', 'claude-sonnet-5-5');
const which = arg('tasks', 'tuning');
const jobs = Number(arg('jobs', '3'));
const skill = process.argv.includes('--skill');
const out = resolve(arg('out', join(here, 'runs', new Date().toISOString().slice(0, 10))));

const all = JSON.parse(readFileSync(join(here, 'tasks.json'), 'utf8')).tasks;
const tasks =
  which === 'all' ? all : which === 'tuning' ? all.filter((t) => !t.holdout) : which === 'holdout' ? all.filter((t) => t.holdout) : all.filter((t) => which.split(',').includes(t.id));
if (!tasks.length) throw new Error(`no tasks match '${which}'`);

const cli = process.env.MRSTUDIO_CLI ?? [join(root, 'target', 'release', 'mrstudio'), join(root, 'target', 'debug', 'mrstudio')].find(existsSync);
const server = join(root, 'packages', 'mcp', 'dist', 'mrstudio-mcp.mjs');
if (!cli) throw new Error('build the command line first: cargo build -p mrs-cli --release');
if (arm === 'mcp' && !existsSync(server)) throw new Error('build the server first: pnpm mcp');

const BASE =
  'You are Claude, helping a person in a chat app build tables for MR Studio (projected city tables). ' +
  "The person's tables are folders in the project folder; files they give you are in inbox/. The person is away: do not ask questions, make sensible choices, " +
  'never send anything public, and finish with a short reply saying what you did and anything they still need to do.';

/** A fresh workspace: the sample district, the sample data kit as the inbox, and for the cli arm the docs. */
function workspace(dir) {
  mkdirSync(dir, { recursive: true });
  cpSync(join(root, 'sites', 'sample'), join(dir, 'district'), { recursive: true, filter: (p) => !p.includes(`${join('sample', 'tools')}`) });
  cpSync(join(root, 'samples', 'kit'), join(dir, 'inbox'), { recursive: true, filter: (p) => !p.includes(`${join('kit', 'tools')}`) });
  for (const f of readdirSync(join(dir, 'inbox', 'broken'))) cpSync(join(dir, 'inbox', 'broken', f), join(dir, 'inbox', f));
  if (arm === 'cli') {
    cpSync(join(root, 'docs', 'contracts'), join(dir, '_docs', 'contracts'), { recursive: true });
    cpSync(join(root, 'docs', 'blocks.md'), join(dir, '_docs', 'blocks.md'));
    for (const l of readdirSync(join(root, 'packages', 'layers'))) {
      const m = join(root, 'packages', 'layers', l, 'layer.json');
      if (existsSync(m)) cpSync(m, join(dir, '_docs', 'layers', `${l}.json`));
    }
  }
}

function runOne(task) {
  const rd = join(out, `${arm}__${model}__${task.id}`);
  rmSync(rd, { recursive: true, force: true });
  const ws = join(rd, 'ws');
  workspace(ws);
  const bin = join(rd, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'gh'), '#!/bin/sh\necho "gh is switched off in the eval" >&2\nexit 1\n');
  chmodSync(join(bin, 'gh'), 0o755);
  writeFileSync(join(bin, 'mrstudio'), `#!/bin/sh\nexec "${cli}" "$@"\n`);
  chmodSync(join(bin, 'mrstudio'), 0o755);
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, MRSTUDIO_CLI: join(bin, 'mrstudio'), MRSTUDIO_NO_GH: '1', MRSTUDIO_GITHUB_API: 'http://127.0.0.1:9' };
  delete env.GH_TOKEN;
  delete env.GITHUB_TOKEN;
  const skillText = skill ? `\n\n${readFileSync(join(root, 'plugins', 'mr-studio', 'skills', 'mr-studio', 'SKILL.md'), 'utf8').replace(/^---[\s\S]*?---\n/, '')}` : '';
  const args = ['-p', task.prompt, '--model', model, '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--permission-mode', 'bypassPermissions', '--max-turns', '60'];
  if (arm === 'mcp') {
    const cfg = { mcpServers: { mrstudio: { command: process.execPath, args: [server, '--project', ws], env: { PATH: env.PATH, MRSTUDIO_CLI: env.MRSTUDIO_CLI, MRSTUDIO_NO_GH: '1', MRSTUDIO_GITHUB_API: env.MRSTUDIO_GITHUB_API } } } };
    writeFileSync(join(rd, 'mcp.json'), JSON.stringify(cfg));
    args.push('--system-prompt', `${BASE} Use the MR Studio tools.${skillText}`, '--tools', '', '--mcp-config', join(rd, 'mcp.json'), '--strict-mcp-config',
      '--allowedTools', 'mcp__mrstudio__*', '--disallowedTools', 'mcp__mrstudio__submit_development_request', 'mcp__mrstudio__submit_module_request');
  } else {
    args.push('--system-prompt',
      `${BASE} You work with files. Each table is a folder with site.json and data/. The MR Studio docs are in ./_docs (contracts/site.md is the site.json format, blocks.md the blocks a layer is drawn with, layers/<id>.json each core layer's controls). ` +
        'The `mrstudio` command line is installed: `mrstudio validate <folder>` checks a table, `mrstudio data --help` brings data in. Validate before you finish.' + skillText,
      '--tools', 'Read,Write,Edit,Glob,Grep,Bash', '--strict-mcp-config');
  }
  const t0 = Date.now();
  return new Promise((done) => {
    const p = spawn('claude', args, { cwd: ws, env, stdio: ['ignore', 'pipe', 'pipe'] });
    p.stdout.pipe(createWriteStream(join(rd, 'stream.jsonl')));
    let err = '';
    p.stderr.on('data', (d) => (err = (err + d).slice(-2000)));
    const timer = setTimeout(() => p.kill('SIGTERM'), 20 * 60 * 1000);
    p.on('close', (code) => {
      clearTimeout(timer);
      writeFileSync(join(rd, 'meta.json'), JSON.stringify({ arm, model, task: task.id, holdout: Boolean(task.holdout), skill, rc: code, secs: Math.round((Date.now() - t0) / 1000), stderr: err }));
      console.log(`${task.id}: exit ${code} in ${Math.round((Date.now() - t0) / 1000)} s`);
      done();
    });
  });
}

mkdirSync(out, { recursive: true });
const queue = [...tasks];
await Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, async () => {
  while (queue.length) await runOne(queue.shift());
}));
console.log(`Runs in ${out}. Score them: node ${join('packages', 'mcp', 'eval', 'check.mjs')} ${out}`);

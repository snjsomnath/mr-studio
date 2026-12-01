// `pnpm app:build`: the installer for this computer, with the mrstudio command line inside it
// (#320, #852). A local build used to leave the command line out, so the MCP server beside an app
// built that way said "cli not found". CI stages its own target first and sets MRS_CLI_STAGED=1.
//
//   pnpm app:build [tauri build arguments]
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const run = (cmd, args) => execFileSync(cmd, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
const args = process.argv.slice(2);
if (process.env.MRS_CLI_STAGED !== '1') {
  run('node', ['scripts/stage-cli.mjs']);
  args.push('--config', 'src-tauri/tauri.cli.conf.json');
}
run('pnpm', ['--filter', '@mrstudio/studio', 'exec', 'tauri', 'build', ...args]);

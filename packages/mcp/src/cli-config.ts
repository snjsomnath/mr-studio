import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import type { ServerOptions } from './server.ts';

export function arg(name: string, argv = process.argv.slice(2)): string | undefined {
  const i = argv.indexOf(`--${name}`);
  if (i >= 0) return argv[i + 1];
  const eq = argv.find((a) => a.startsWith(`--${name}=`));
  return eq?.slice(name.length + 3);
}

export function appTablesFolder(home = homedir()): string {
  return join(home, 'Documents', 'MR Studio', 'sites');
}

export function defaultProject(): string {
  const cwd = resolve(process.cwd());
  const home = resolve(homedir());
  const own = dirname(resolve(process.argv[1] ?? '.'));
  const notAProject = cwd === home || cwd === dirname(cwd) || cwd === own || cwd === dirname(own);
  if (!notAProject) return cwd;
  const folder = appTablesFolder(home);
  try {
    mkdirSync(folder, { recursive: true });
  } catch {
    return cwd;
  }
  return folder;
}

export function expandHome(p: string | undefined): string | undefined {
  if (!p || p.includes('${')) return undefined;
  return /^~(?=$|[\\/])/.test(p) ? join(homedir(), p.slice(1)) : p;
}

export function serverOptions(argv = process.argv.slice(2), env = process.env): ServerOptions {
  return {
    project: expandHome(arg('project', argv) || env.MRSTUDIO_PROJECT) || defaultProject(),
    core: arg('core', argv),
    developer: argv.includes('--developer') || undefined,
  };
}

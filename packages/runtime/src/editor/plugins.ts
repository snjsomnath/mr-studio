// Installing a plugin (#946): a site layer package packed as one `.mrsplugin` file. The host
// unpacks it into the table's layers/ folder and offers it at once; the editor then adds it to
// the table, as Insert › New layer adds a layer. Nothing here knows what the plugin does.
import type { LayerManifest } from '@mrstudio/sdk';
import { el } from '../controls.ts';
import { ask } from './dialogs.ts';
import type { Editor } from './editor.ts';
import { add } from './file-keys.ts';

interface Installed {
  id?: string;
  error?: string;
  plugin?: { name?: string; version?: string | null };
}

async function send(file: File, replace: boolean): Promise<{ status: number; answer: Installed }> {
  const response = await fetch(`/api/plugins${replace ? '?replace=true' : ''}`, { method: 'POST', body: file });
  const answer = (await response.json().catch(() => ({}))) as Installed;
  return { status: response.status, answer };
}

/** The layer's manifest once the host's catalogue event has brought it here. */
async function arrived(ed: Editor, id: string): Promise<LayerManifest | undefined> {
  for (let tries = 0; tries < 40; tries++) {
    const manifest = ed.store.manifest(id);
    if (manifest) return manifest;
    await new Promise((done) => setTimeout(done, 100));
  }
  return undefined;
}

/** Installs the plugin in `file` and adds its layer to the table, unless the table already has it. */
export async function installPlugin(ed: Editor, file: File): Promise<string | null> {
  ed.setSaved(`Installing ${file.name}…`);
  let { status, answer } = await send(file, false);
  if (status === 409 && answer.error?.includes('already has')) {
    const choice = await ask(ed, 'Replace the plugin?', `${answer.error.replace(/; install it again to replace it$/, '')}. Replace it with this file? Layers using it keep their settings.`, [
      { id: 'cancel', label: 'Cancel' },
      { id: 'replace', label: 'Replace', primary: true },
    ]);
    if (choice !== 'replace') {
      ed.setSaved('The plugin was not installed.');
      return null;
    }
    ({ status, answer } = await send(file, true));
  }
  if (status !== 200 || !answer.id) {
    ed.setSaved(answer.error ?? `The plugin could not be installed (HTTP ${status}).`);
    return null;
  }
  const name = answer.plugin?.name ?? answer.id;
  const manifest = await arrived(ed, answer.id);
  const onTable = ed.instances().some((i) => i.manifest.id === answer.id);
  if (manifest && !onTable) await add(ed, manifest);
  ed.setSaved(`Installed ${name}${answer.plugin?.version ? ` ${answer.plugin.version}` : ''}.`);
  return answer.id;
}

/** Insert › Plugin: picks a `.mrsplugin` file and installs it. */
export function pickPlugin(ed: Editor): void {
  const input = el('input');
  Object.assign(input, { type: 'file', accept: '.mrsplugin' });
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (file) void installPlugin(ed, file).catch((error: Error) => ed.setSaved(error.message));
  });
  input.click();
}

// Adding a drawing where it is used (#763): the "+" beside the point marks adds a pictogram, the
// "+" in a Drawing panel's file choice adds a drawing. The file is checked against the drawings'
// safe list before it is copied, and a refused file says why. Plans keep Add data's importer.
import { svgProblems } from '@mrstudio/sdk';

import { el } from '../../controller/controls.ts';
import { mediaChanged } from '../../shared/media.ts';

/** Asks for one .svg file and keeps it in the table; answers its path, null when none was chosen. */
export function chooseDrawing(icon: boolean): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const input = el('input');
    Object.assign(input, { type: 'file', accept: '.svg,image/svg+xml', hidden: true });
    // In the page while it is open, so every browser hands back its choice.
    document.body.append(input);
    input.addEventListener('cancel', () => (input.remove(), resolve(null)));
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) return resolve(null);
      keepDrawing(file, icon).then(resolve, reject);
    });
    input.click();
  });
}

/** Checks and keeps one SVG file; throws with the reasons it cannot be used. */
export async function keepDrawing(file: File, icon: boolean): Promise<string> {
  if (!/\.svg$/i.test(file.name)) throw new Error(`${file.name} is not an .svg file.`);
  const text = await file.text();
  const problems = svgProblems(text);
  if (problems.length) throw new Error(`${file.name} cannot be used: ${problems.join('; ')}.`);
  const answer = await fetch(`/api/data/drawing?name=${encodeURIComponent(file.name)}${icon ? '&icon=true' : ''}`, { method: 'POST', body: text });
  const page = (await answer.json().catch(() => ({}))) as { path?: string; error?: string };
  if (!answer.ok || !page.path) throw new Error(page.error ?? `${file.name} could not be added.`);
  mediaChanged();
  return page.path;
}

/** A small "+" button that adds a drawing, then hands its path on; a problem shows in `note`. */
export function addDrawingButton(icon: boolean, title: string, note: HTMLElement, done: (path: string) => void): HTMLButtonElement {
  const plus = el('button', 'ed-add-drawing', '+');
  plus.type = 'button';
  plus.title = title;
  plus.ariaLabel = title;
  plus.addEventListener('click', () => {
    note.hidden = true;
    chooseDrawing(icon).then(
      (path) => path && done(path),
      (error: Error) => {
        note.textContent = error.message;
        note.hidden = false;
      },
    );
  });
  return plus;
}

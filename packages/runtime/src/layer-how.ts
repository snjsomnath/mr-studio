// "How this works" for a layer (#1021): what the table shows, how it is computed and the work
// it is built on, from the layer's `about`, in the visitors' language. The
// controller shows it in a sheet over the centre; a phone shows it on the layer's page. `limits`
// stay out: they are written for authors ("Needs a roads dataset"), so the method says what a
// visitor should not read into it.
import type { LayerManifest, LayerReference } from '@mrstudio/sdk';
import { el } from './control-widgets.ts';
import { say, t } from './i18n.ts';

/** Whether the layer has anything to say beyond its one line of description. */
export function hasHow(manifest: LayerManifest): boolean {
  const about = manifest.about;
  return Boolean(about?.method || about?.seeing || about?.references?.length);
}

/** One reference as it is cited, with its DOI or address as a link. */
function citation(ref: LayerReference, manifest: LayerManifest): HTMLElement {
  const item = el('li', 'how-ref');
  item.append(`${ref.authors}${ref.year ? ` (${ref.year})` : ''}. `);
  item.append(el('cite', undefined, ref.title));
  if (ref.venue) item.append(`. ${ref.venue}`);
  item.append('.');
  const href = ref.doi ? `https://doi.org/${ref.doi}` : ref.url;
  if (href) {
    item.append(' ');
    const link = el('a', undefined, ref.doi ? `doi:${ref.doi}` : ref.url!.replace(/^https?:\/\//, ''));
    Object.assign(link, { href, target: '_blank', rel: 'noopener noreferrer' });
    item.append(link);
  }
  if (ref.note) item.append(el('span', 'how-ref-note', say(ref.note, manifest)));
  return item;
}

/** What the layer shows, how it is worked out, the work it is built on and its credit. */
export function howItWorks(manifest: LayerManifest, credit?: string): HTMLElement {
  const box = el('div', 'how');
  const about = manifest.about ?? {};
  const part = (title: string, body: HTMLElement | string) => {
    const section = el('section', 'how-part');
    section.append(el('h3', undefined, title), typeof body === 'string' ? el('p', undefined, body) : body);
    box.append(section);
  };
  if (about.seeing) part(t('What you are seeing'), say(about.seeing, manifest));
  if (about.method) part(t('How it is worked out'), say(about.method, manifest));
  if (about.references?.length) {
    const list = el('ul', 'how-refs');
    for (const ref of about.references) list.append(citation(ref, manifest));
    part(t('Built on'), list);
  }
  if (credit) part(t('Credits'), credit);
  return box;
}

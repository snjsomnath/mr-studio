// "How this works" for a layer (#1021, #1024): boxes of a heading and Markdown text, such as
// "What you are seeing", "How it is worked out" and "Built on". A table's author writes them in
// the editor (Format › Button); without those, they come from the layer's own `about`. The
// controller shows them in a sheet over the centre, or under the controls when the table says
// so (#1023); a phone shows them on the layer's page. `limits` stay out: they are written for
// authors ("Needs a roads dataset"), so the method says what a visitor should not read into it.
import type { InfoBox, LayerButton, LayerManifest, LayerReference } from '@mrstudio/sdk';
import { el } from './control-widgets.ts';
import { say, t } from '../shared/i18n.ts';

/** The headings an author picks from; any other words work too. */
export const INFO_TITLES = ['What you are seeing', 'How it is worked out', 'Built on', 'Data', 'Credits'] as const;

/** One reference as a line of Markdown: authors (year). *Title*. Venue. doi:…, and its note under it. */
function citation(ref: LayerReference, manifest?: LayerManifest): string {
  const where = ref.doi ? ` doi:${ref.doi}` : ref.url ? ` ${ref.url}` : '';
  const note = ref.note ? `\n  ${manifest ? say(ref.note, manifest) : ref.note}` : '';
  return `- ${ref.authors}${ref.year ? ` (${ref.year})` : ''}. *${ref.title}*${ref.venue ? `. ${ref.venue}` : ''}.${where}${note}`;
}

/**
 * The layer's own boxes, from its `about`, in English: what the editor offers as a start and
 * what shows when the table wrote none. With `manifest` set for saying, in the visitors' language.
 */
export function aboutBoxes(manifest: LayerManifest, translate = false): InfoBox[] {
  const about = manifest.about ?? {};
  const words = (text: string) => (translate ? say(text, manifest) : text);
  const title = (text: string) => (translate ? t(text) : text);
  const boxes: InfoBox[] = [];
  if (about.seeing) boxes.push({ title: title('What you are seeing'), text: words(about.seeing) });
  if (about.method) boxes.push({ title: title('How it is worked out'), text: words(about.method) });
  if (about.references?.length) {
    boxes.push({ title: title('Built on'), text: about.references.map((ref) => citation(ref, translate ? manifest : undefined)).join('\n') });
  }
  return boxes;
}

/** The boxes visitors see: the table's own when it wrote any, else the layer's. */
export function infoBoxes(manifest: LayerManifest, button?: LayerButton): InfoBox[] {
  if (button?.info?.length) return button.info.map((box) => ({ title: say(box.title, manifest), text: say(box.text, manifest) }));
  return aboutBoxes(manifest, true);
}

/** Whether the layer has anything to say beyond its one line of description. */
export function hasHow(manifest: LayerManifest, button?: LayerButton): boolean {
  return Boolean(button?.info?.length) || aboutBoxes(manifest).length > 0;
}

/** What the layer shows, how it is worked out, the work it is built on, and its credit. */
export function howItWorks(manifest: LayerManifest, credit?: string, button?: LayerButton): HTMLElement {
  const box = el('div', 'how');
  for (const info of infoBoxes(manifest, button)) {
    const section = el('section', 'how-part');
    section.append(el('h3', undefined, info.title), markdown(info.text));
    box.append(section);
  }
  if (credit) {
    const section = el('section', 'how-part');
    section.append(el('h3', undefined, t('Credits')), el('p', undefined, credit));
    box.append(section);
  }
  return box;
}

// ---- Markdown (#1024) ----
// The everyday part of it, drawn as elements and never as HTML, so a shared table carries no
// script or style: paragraphs, - and 1. lists (an indented line continues an item on a new
// line), **bold**, *italic* or _italic_, [words](https://…), and bare https:// links and doi:…

const LINK = /https?:\/\/[^\s<>()[\]]*[^\s<>()[\].,;:!?'"]/;
const DOI = /doi:(10\.\d{4,9}\/[^\s<>]*[^\s<>.,;:!?'")])/;
const INLINE = new RegExp(
  [/\*\*(.+?)\*\*/.source, /\*([^*\s](?:[^*]*[^*\s])?)\*/.source, /(?<![\w])_([^_\s](?:[^_]*[^_\s])?)_(?![\w])/.source, /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/.source, `(${LINK.source})`, DOI.source].join('|'),
  'g',
);

function anchor(text: string, href: string): HTMLAnchorElement {
  const link = el('a', undefined, text);
  Object.assign(link, { href, target: '_blank', rel: 'noopener noreferrer' });
  return link;
}

/** Appends `text` to `into` with its bold, italic and links. */
function inline(into: HTMLElement, text: string): void {
  let at = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > at) into.append(text.slice(at, match.index));
    const [whole, bold, star, under, words, href, bare, doi] = match;
    if (bold !== undefined) inline(into.appendChild(el('strong')), bold);
    else if (star !== undefined || under !== undefined) inline(into.appendChild(el('em')), (star ?? under)!);
    else if (words !== undefined) into.append(anchor(words, href!));
    else if (bare !== undefined) into.append(anchor(bare.replace(/^https?:\/\//, ''), bare));
    else if (doi !== undefined) into.append(anchor(`doi:${doi}`, `https://doi.org/${doi}`));
    else into.append(whole);
    at = match.index + whole.length;
  }
  if (at < text.length) into.append(text.slice(at));
}

/** A box's text, drawn: see the note above. */
export function markdown(text: string): HTMLElement {
  const root = el('div', 'how-text');
  let list: HTMLElement | null = null;
  let item: HTMLElement | null = null;
  let para: HTMLElement | null = null;
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    const bullet = /^(?:[-*•]|(\d+)[.)])\s+(.*)$/.exec(line);
    if (!line) {
      list = item = para = null;
    } else if (bullet) {
      const tag = bullet[1] ? 'ol' : 'ul';
      if (!list || list.tagName.toLowerCase() !== tag) list = root.appendChild(el(tag));
      para = null;
      item = list.appendChild(el('li'));
      inline(item, bullet[2]!);
    } else if (item && /^\s/.test(raw)) {
      item.append(el('br'));
      const note = el('span', 'how-note');
      inline(note, line);
      item.append(note);
    } else if (para) {
      para.append(' ');
      inline(para, line);
    } else {
      list = item = null;
      para = root.appendChild(el('p'));
      inline(para, line);
    }
  }
  return root;
}

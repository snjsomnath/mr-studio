// The safe list for drawings (#673): an SVG a table shows on a panel is drawn inside the page, so
// it may hold shapes, text, gradients and its own CSS or SMIL animation, and nothing else. It is
// checked when it is added and again before it is drawn, and a refused file says why. There is no
// cleaning: a drawing that breaks a rule is not shown, so what is on screen is what was checked.

/** The most a drawing may weigh. */
export const SVG_MAX_BYTES = 200_000;

/** The elements a drawing may use: shapes, text, structure, paint servers and animation. */
export const SVG_ELEMENTS: ReadonlySet<string> = new Set([
  'svg', 'g', 'defs', 'symbol', 'use', 'title', 'desc', 'metadata', 'style', 'switch',
  'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
  'text', 'tspan', 'textpath',
  'lineargradient', 'radialgradient', 'stop', 'pattern', 'clippath', 'mask', 'marker',
  'animate', 'animatetransform', 'animatemotion', 'set', 'mpath',
]);

/** What a drawing's look may not do: glows and blurs cost every frame and fight the type (#673). */
const HEAVY = /\bfilter\s*[:=(]|drop-shadow|\bblur\s*\(|backdrop-filter|mix-blend-mode/i;

/**
 * Why an SVG may not be drawn on a panel, or an empty list. Checks the size, the elements (no
 * script, foreignObject, image or anything not on the safe list), event handlers, links that leave
 * the file, `url()` and `@import` that reach out, and filters, glows and blurs.
 */
export function svgProblems(text: string): string[] {
  const problems = new Set<string>();
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > SVG_MAX_BYTES) problems.add(`it is ${Math.round(bytes / 1000)} kB, a drawing may be ${SVG_MAX_BYTES / 1000} kB`);
  // Comments, CDATA and the prolog say nothing a drawing shows; take them out before reading tags.
  const body = text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, inner: string) => inner.replace(/</g, ' '));
  if (/<!DOCTYPE|<!ENTITY/i.test(body)) problems.add('it declares its own entities (<!DOCTYPE>), which a drawing never needs');
  if (!/<svg[\s>]/i.test(body)) problems.add('it is not an SVG drawing');
  // Every element name, however its tag is written, so an odd tag cannot slip past the list.
  for (const open of body.matchAll(/<\s*\/?\s*([a-zA-Z][\w:.-]*)/g)) {
    const name = open[1]!.toLowerCase().replace(/^svg:/, '');
    if (!SVG_ELEMENTS.has(name)) problems.add(name === 'script' ? 'it has a script' : `it uses <${open[1]}>, which is not on the safe list`);
  }
  const tag = /<\s*([a-zA-Z][\w:.-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*\/?>/g;
  for (const match of body.matchAll(tag)) {
    const attrs = /([^\s=]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>]+))?/g;
    for (const attr of (match[2] ?? '').matchAll(attrs)) {
      const key = attr[1]!.toLowerCase();
      const value = (attr[2] ?? '').replace(/^["']|["']$/g, '').trim();
      if (key.startsWith('on')) problems.add(`<${match[1]}> has an event handler (${attr[1]})`);
      if ((key === 'href' || key === 'xlink:href') && !value.startsWith('#')) problems.add(`<${match[1]}> links outside the drawing (${value.slice(0, 40)})`);
      if (key === 'style' || key === 'fill' || key === 'stroke' || key === 'mask' || key === 'clip-path' || key === 'marker-start' || key === 'marker-mid' || key === 'marker-end') {
        if (/url\(\s*['"]?(?!#)/i.test(value)) problems.add(`<${match[1]}> reaches outside the drawing with url()`);
      }
      if (key === 'filter' || (key === 'style' && HEAVY.test(value))) problems.add('it uses a filter, glow or blur');
      if (/javascript:/i.test(value)) problems.add('it has a script');
    }
  }
  // Its own CSS: animation is welcome, reaching out and heavy effects are not.
  for (const style of body.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) {
    const css = style[1] ?? '';
    if (/@import/i.test(css)) problems.add('its CSS imports another file');
    if (/url\(\s*['"]?(?!#)/i.test(css)) problems.add('its CSS reaches outside the drawing with url()');
    if (HEAVY.test(css)) problems.add('it uses a filter, glow or blur');
    if (/expression\s*\(|javascript:|behavior\s*:/i.test(css)) problems.add('it has a script');
  }
  return [...problems];
}

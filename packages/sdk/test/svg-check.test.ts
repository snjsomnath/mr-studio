import assert from 'node:assert/strict';
import { test } from 'node:test';

import { svgProblems, SVG_MAX_BYTES } from '../src/draw/svg-check.ts';

const ok = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><style>@keyframes p { 50% { opacity: .5 } } .a { animation: p 1s infinite; fill: var(--mrs-accent) }</style><defs><linearGradient id="g"><stop offset="0"/></linearGradient></defs><rect class="a" width="10" height="10" fill="url(#g)" data-bind-width="shared.w"/><use href="#g"/><animate attributeName="r" dur="1s"/></svg>';

test('a drawing with shapes, its own CSS animation and links inside itself passes (#673)', () => {
  assert.deepEqual(svgProblems(ok), []);
});

test('the safe list refuses scripts, handlers, links out, filters and odd tags (#673)', () => {
  const has = (svg: string, pattern: RegExp) => assert.ok(svgProblems(svg).some((p) => pattern.test(p)), `${svg} -> ${svgProblems(svg).join(' | ')}`);
  has('<svg><script>alert(1)</script></svg>', /script/);
  has('<svg><script/x>alert(1)</script></svg>', /script/);
  has('<svg><rect onclick="x()"/></svg>', /event handler/);
  has('<svg><a href="https://example.com"><rect/></a></svg>', /not on the safe list|links outside/);
  has('<svg><use href="other.svg#a"/></svg>', /links outside/);
  has('<svg><image href="data:image/png;base64,AA"/></svg>', /<image>/);
  has('<svg><foreignObject><div/></foreignObject></svg>', /foreignObject/);
  has('<svg><rect style="fill: url(https://x/y.png)"/></svg>', /url\(\)/);
  has('<svg><style>@import "x.css";</style></svg>', /imports/);
  has('<svg><filter id="f"><feGaussianBlur/></filter></svg>', /safe list/);
  has('<svg><rect style="filter: drop-shadow(0 0 4px red)"/></svg>', /filter, glow or blur/);
  has('<svg><style>.a { filter: blur(3px) }</style></svg>', /filter, glow or blur/);
  has('<!DOCTYPE svg [<!ENTITY x "y">]><svg/>', /entities/);
  has('<html><body/></html>', /not an SVG/);
  has(`<svg>${' '.repeat(SVG_MAX_BYTES)}</svg>`, /kB/);
  // A comment may mention anything: it is not drawn.
  assert.deepEqual(svgProblems('<svg><!-- <script> --><rect/></svg>'), []);
});

// Reading and testing open map services (#1097): GetCapabilities parsing for WMS and WFS, and
// one GetMap / GetFeature to prove a layer draws. No dependencies: Node's fetch and a small
// tag walker, because capabilities documents are simple and we only need names, titles and boxes.

const TIMEOUT_MS = 30_000;

export async function get(url, { timeout = TIMEOUT_MS } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, { signal: controller.signal, redirect: 'follow', headers: { 'user-agent': 'mr-studio-web-maps-check' } });
    const bytes = new Uint8Array(await response.arrayBuffer());
    return { status: response.status, type: response.headers.get('content-type') ?? '', bytes };
  } finally {
    clearTimeout(timer);
  }
}

export function withQuery(base, params) {
  const url = new URL(base);
  for (const [key, value] of Object.entries(params)) {
    // A service address may already carry a query (ArcGIS `?`, SCB `?version=`): ours wins.
    for (const existing of [...url.searchParams.keys()]) if (existing.toLowerCase() === key.toLowerCase()) url.searchParams.delete(existing);
    url.searchParams.set(key, value);
  }
  return url.href;
}

const decode = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim();
const local = (tag) => tag.replace(/^[\w.-]+:/, '');

/** Element tree of an XML document: { name, attrs, text, children }. Namespaces dropped. */
export function parseXml(xml) {
  const root = { name: '#root', children: [], text: '' };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<!DOCTYPE[\s\S]*?>|<\/([^>\s]+)\s*>|<([^>\s/]+)([^>]*?)(\/?)>|([^<]+)/g;
  for (let m; (m = re.exec(xml)); ) {
    const top = stack[stack.length - 1];
    if (m[1]) {
      if (stack.length > 1) stack.pop();
    } else if (m[2]) {
      const node = { name: local(m[2]), attrs: attrs(m[3]), children: [], text: '' };
      top.children.push(node);
      if (!m[4] && !m[3].trim().endsWith('/')) stack.push(node);
    } else if (m[5] !== undefined) {
      top.text += m[5];
    } else if (m[0].startsWith('<![CDATA[')) {
      top.text += m[0];
    }
  }
  return root;
}

function attrs(s) {
  const out = {};
  for (const m of s.matchAll(/([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) out[local(m[1])] = decode(m[3] ?? m[4] ?? '');
  return out;
}

const child = (node, name) => node.children.find((c) => c.name === name);
const kids = (node, name) => node.children.filter((c) => c.name === name);
const textOf = (node, name) => { const c = node && child(node, name); return c ? decode(c.text) : ''; };

function find(node, name) {
  if (node.name === name) return node;
  for (const c of node.children) { const hit = find(c, name); if (hit) return hit; }
  return undefined;
}

/** WMS layers with a name: { name, title, abstract, groups: [parent titles], box: [w,s,e,n] | null, queryable }. */
export function wmsLayers(xml) {
  const doc = parseXml(xml);
  const caps = find(doc, 'Capability');
  if (!caps) {
    const error = find(doc, 'ServiceException');
    throw new Error(error ? `service exception: ${decode(error.text).slice(0, 200)}` : 'no Capability element');
  }
  const out = [];
  const walk = (layer, groups, box) => {
    const own = wmsBox(layer) ?? box;
    const name = textOf(layer, 'Name');
    const title = textOf(layer, 'Title') || name;
    if (name) out.push({ name, title, abstract: textOf(layer, 'Abstract').slice(0, 300), groups, box: own, queryable: layer.attrs.queryable === '1' });
    for (const sub of kids(layer, 'Layer')) walk(sub, name ? [...groups, title] : title ? [...groups, title] : groups, own);
  };
  for (const top of kids(caps, 'Layer')) walk(top, [], null);
  const getMap = find(caps, 'GetMap');
  const online = getMap && find(getMap, 'OnlineResource');
  return { layers: out, getMapUrl: online?.attrs.href ?? null, title: textOf(find(doc, 'Service') ?? doc, 'Title') };
}

function wmsBox(layer) {
  const ex = child(layer, 'EX_GeographicBoundingBox');
  if (ex) {
    const n = (k) => Number(textOf(ex, k));
    const box = [n('westBoundLongitude'), n('southBoundLatitude'), n('eastBoundLongitude'), n('northBoundLatitude')];
    if (box.every(Number.isFinite)) return box;
  }
  const ll = child(layer, 'LatLonBoundingBox');
  if (ll) {
    const box = ['minx', 'miny', 'maxx', 'maxy'].map((k) => Number(ll.attrs[k]));
    if (box.every(Number.isFinite)) return box;
  }
  return null;
}

/** WFS feature types: { name, title, abstract, box, formats }. */
export function wfsTypes(xml) {
  const doc = parseXml(xml);
  const list = find(doc, 'FeatureTypeList');
  if (!list) {
    const error = find(doc, 'ExceptionText') ?? find(doc, 'ServiceException');
    throw new Error(error ? `service exception: ${decode(error.text).slice(0, 200)}` : 'no FeatureTypeList element');
  }
  const out = [];
  for (const type of kids(list, 'FeatureType')) {
    const bb = child(type, 'WGS84BoundingBox') ?? child(type, 'LatLongBoundingBox');
    let box = null;
    if (bb?.name === 'WGS84BoundingBox') {
      const lo = textOf(bb, 'LowerCorner').split(/\s+/).map(Number);
      const hi = textOf(bb, 'UpperCorner').split(/\s+/).map(Number);
      if ([...lo, ...hi].length === 4 && [...lo, ...hi].every(Number.isFinite)) box = [lo[0], lo[1], hi[0], hi[1]];
    } else if (bb) {
      box = ['minx', 'miny', 'maxx', 'maxy'].map((k) => Number(bb.attrs[k]));
    }
    const formats = kids(child(type, 'OutputFormats') ?? { children: [] }, 'Format').map((f) => decode(f.text));
    out.push({ name: textOf(type, 'Name'), title: textOf(type, 'Title'), abstract: textOf(type, 'Abstract').slice(0, 300), box, formats });
  }
  return { types: out, title: textOf(find(doc, 'ServiceIdentification') ?? doc, 'Title') };
}

/** A small box (~800 x 500 m) to test with: Chalmers when the layer covers it, else the layer's middle. */
export function testBox(box) {
  const chalmers = [11.97, 57.688];
  const inside = box && chalmers[0] >= box[0] && chalmers[0] <= box[2] && chalmers[1] >= box[1] && chalmers[1] <= box[3];
  const [lon, lat] = inside || !box ? chalmers : [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
  const dx = 0.0066, dy = 0.0022;
  return [lon - dx, lat - dy, lon + dx, lat + dy];
}

const PNG = [0x89, 0x50, 0x4e, 0x47];

/** How much of a PNG is drawn is hard to tell without decoding; size is a fair proxy: an empty
 * 256 px PNG is well under 1 kB. */
export async function testWms(url, layer, box, { version = '1.3.0' } = {}) {
  const [w, s, e, n] = box;
  const href = withQuery(url, {
    SERVICE: 'WMS', VERSION: version, REQUEST: 'GetMap', LAYERS: layer, STYLES: '', FORMAT: 'image/png', TRANSPARENT: 'TRUE',
    WIDTH: '256', HEIGHT: '256', ...(version === '1.3.0' ? { CRS: 'EPSG:4326', BBOX: `${s},${w},${n},${e}` } : { SRS: 'EPSG:4326', BBOX: `${w},${s},${e},${n}` }),
  });
  const r = await get(href);
  const png = PNG.every((b, i) => r.bytes[i] === b);
  const image = r.type.startsWith('image/');
  const error = image ? '' : new TextDecoder().decode(r.bytes.slice(0, 300)).replace(/\s+/g, ' ');
  return { ok: r.status === 200 && image, status: r.status, bytes: r.bytes.length, drawn: image && (png ? r.bytes.length > 1200 : r.bytes.length > 2500), error };
}

export async function testWfs(url, type, box) {
  const [w, s, e, n] = box;
  const href = withQuery(url, {
    SERVICE: 'WFS', VERSION: '2.0.0', REQUEST: 'GetFeature', TYPENAMES: type, COUNT: '5',
    OUTPUTFORMAT: 'application/json', SRSNAME: 'EPSG:4326', BBOX: `${s},${w},${n},${e},urn:ogc:def:crs:EPSG::4326`,
  });
  const r = await get(href);
  const text = new TextDecoder().decode(r.bytes);
  try {
    const json = JSON.parse(text);
    return { ok: r.status === 200 && json.type === 'FeatureCollection', status: r.status, features: json.features?.length ?? 0, error: '' };
  } catch {
    return { ok: false, status: r.status, features: 0, error: text.slice(0, 300).replace(/\s+/g, ' ') };
  }
}

/** Run `fn` over `items`, `limit` at a time. */
export async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

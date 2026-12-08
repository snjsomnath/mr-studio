// TEMPORARY (#1097): one table-sized picture of every built-in WMS map at a place it covers,
// printed to the log as base64 so the picks can be looked at (artifacts are not reachable here).
import { WEB_MAPS } from '../../packages/sdk/src/web-maps.ts';
import { get, withQuery, pool } from './ows.mjs';

const PLACES = { sweden: [11.9745, 57.6885], göteborg: [11.9745, 57.6885], stockholm: [18.072, 59.316] };
const FOREST = [12.29, 57.66];
const run = async (m) => {
  const [lon, lat] = m.theme === 'forest' ? FOREST : PLACES[m.area] ?? PLACES.sweden;
  const dx = 0.0105, dy = 0.0027; // about 1.25 x 0.6 km
  const href = withQuery(m.url, { SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetMap', LAYERS: m.layers, STYLES: '', FORMAT: 'image/png', TRANSPARENT: 'TRUE', WIDTH: '500', HEIGHT: '240', CRS: 'EPSG:4326', BBOX: `${lat - dy},${lon - dx},${lat + dy},${lon + dx}` });
  const r = await get(href);
  return { id: m.id, type: r.type, b64: Buffer.from(r.bytes).toString('base64') };
};
const out = await pool(WEB_MAPS.filter((m) => m.kind === 'wms' && !m.appOnly), 4, (m) => run(m).catch((e) => ({ id: m.id, type: 'error', b64: '' })));
for (const t of out) console.log(`TILE ${t.id} ${t.type} ${t.b64}`);

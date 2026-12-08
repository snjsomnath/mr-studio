// One-off discovery (#1097): read each candidate service's capabilities, test every layer once
// and write what answers to a JSON file, from which the catalogue is picked by hand.
// Usage: node scripts/web-maps/discover.mjs [out.json]
import { writeFileSync } from 'node:fs';
import { get, withQuery, wmsLayers, wfsTypes, testBox, testWms, testWfs, pool } from './ows.mjs';

const SKS = 'https://geodpags.skogsstyrelsen.se/arcgis/services/Geodataportal';
const SKS2 = 'https://geodata.skogsstyrelsen.se/arcgis/services/Publikt';
const sks = (name) => `${SKS}/${name}/MapServer/WMSServer`;

const CANDIDATES = [
  // Lantmäteriet via SLU (hades), incl. the ones we do not ship yet.
  ...['fastighet/wms/v1.1', 'historiska-ortofoton/wms/v1', 'inspire/hy/wms/v1', 'hojdmodell/wms/v1.1', 'ortofoto/wms/v1.3', 'ortofoto-ar/wms/v1.2', 'mrb/wms/v1', 'topowebb/wms/v1', 'topowebb-skikt/wms/v1.1']
    .map((p) => ({ provider: 'Lantmäteriet via SLU', kind: 'wms', url: `https://hades.slu.se/lm/${p}` })),
  { provider: 'SGU', kind: 'wms', url: 'https://maps3.sgu.se/geoserver/ows' },
  { provider: 'SGU', kind: 'wfs', url: 'https://maps3.sgu.se/geoserver/ows' },
  { provider: 'SCB', kind: 'wms', url: 'https://geodata.scb.se/geoserver/stat/wms' },
  { provider: 'SCB', kind: 'wfs', url: 'https://geodata.scb.se/geoserver/stat/wfs' },
  { provider: 'Stockholm stad', kind: 'wms', url: 'https://openstreetgs.stockholm.se/geoservice/api/wms' },
  { provider: 'Stockholm stad', kind: 'wfs', url: 'https://openstreetgs.stockholm.se/geoservice/api/wfs' },
  { provider: 'Göteborgs Stad', kind: 'wms', url: 'https://opengeodata.goteborg.se/services/ortofoto/wms/v1' },
  { provider: 'Havs- och vattenmyndigheten', kind: 'wms', url: 'https://geodata.havochvatten.se/geoservices/ows' },
  { provider: 'Havs- och vattenmyndigheten', kind: 'wfs', url: 'https://geodata.havochvatten.se/geoservices/ows' },
  { provider: 'Länsstyrelserna', kind: 'wms', url: 'https://ext-geodata-ows.lansstyrelsen.se/ows' },
  { provider: 'Länsstyrelserna', kind: 'wfs', url: 'https://ext-geodata-ows.lansstyrelsen.se/ows' },
  { provider: 'Naturvårdsverket', kind: 'wms', url: 'https://geodata.naturvardsverket.se/naturvardsregistret/wms' },
  { provider: 'Naturvårdsverket', kind: 'wfs', url: 'https://geodata.naturvardsverket.se/naturvardsregistret/wfs' },
  { provider: 'Naturvårdsverket', kind: 'wms', url: 'https://geodata.naturvardsverket.se/geoserver/ows' },
  { provider: 'Riksantikvarieämbetet', kind: 'wms', url: 'https://pub.raa.se/visning/lamningar_v1/wms' },
  { provider: 'Riksantikvarieämbetet', kind: 'wms', url: 'https://karta.raa.se/geoserver/ows' },
  ...['GeodataportalVisaAvverkningsanmalan', 'GeodataportalVisaBiotopskydd', 'GeodataportalVisaDodagranar', 'GeodataportalVisaFlodesackumulation', 'GeodataportalVisaFrotaktsomraden',
    'GeodataportalVisaContortagransyta', 'GeodataportalVisaFjallnaragransyta', 'GeodataportalVisaSkogsskyddsbestammelser', 'GeodataportalVisaDVIS', 'GeodataportalVisaNaturvardsavtal',
    'GeodataportalVisaNyckelbiotop', 'GeodataportalVisaSkogsbruknyckelbiotop', 'GeodataportalVisaObjektnaturvarde', 'GeodataportalVisaRasoskred', 'GeodataportalVisaSamrad',
    'GeodataportalVisaSkoghistoria', 'GeodataportalVisaSumpskog', 'GeodataportalVisaUtfordavverkning', 'GeodataportalVisaAtervatningavtal', 'GeodataportalVisaOSIpunkter']
    .map((n) => ({ provider: 'Skogsstyrelsen', kind: 'wms', url: sks(n) })),
  ...['Bestandsmedelalder_2_0', 'Markfuktighetsindikator_DTW_1_0', 'SIS_2_0', 'Terrangformer_1_0']
    .map((n) => ({ provider: 'Skogsstyrelsen', kind: 'wms', url: `${SKS2}/${n}/ImageServer/WMSServer` })),
];

const MAX_LAYERS = 1000;

async function discover(c) {
  const started = Date.now();
  try {
    const caps = await get(withQuery(c.url, { SERVICE: c.kind.toUpperCase(), REQUEST: 'GetCapabilities' }));
    const xml = new TextDecoder().decode(caps.bytes);
    if (caps.status !== 200) return { ...c, ok: false, error: `capabilities HTTP ${caps.status}: ${xml.slice(0, 200)}` };
    if (c.kind === 'wms') {
      const { layers, getMapUrl, title } = wmsLayers(xml);
      const base = getMapUrl && !getMapUrl.startsWith('http:') ? getMapUrl : c.url;
      const tested = await pool(layers.slice(0, MAX_LAYERS), 6, async (l) => {
        try { return { ...l, test: await testWms(base, l.name, testBox(l.box)) }; } catch (e) { return { ...l, test: { ok: false, error: String(e.message ?? e) } }; }
      });
      return { ...c, ok: true, title, getMapUrl, count: layers.length, layers: tested, ms: Date.now() - started };
    }
    const { types, title } = wfsTypes(xml);
    const tested = await pool(types.slice(0, MAX_LAYERS), 6, async (t) => {
      try { return { ...t, test: await testWfs(c.url, t.name, testBox(t.box)) }; } catch (e) { return { ...t, test: { ok: false, error: String(e.message ?? e) } }; }
    });
    return { ...c, ok: true, title, count: types.length, layers: tested, ms: Date.now() - started };
  } catch (e) {
    return { ...c, ok: false, error: String(e.message ?? e) };
  }
}

const results = await pool(CANDIDATES, 4, discover);
const out = process.argv[2] ?? 'web-maps-discovery.json';
writeFileSync(out, JSON.stringify(results, null, 1));
for (const r of results) {
  const good = r.layers?.filter((l) => l.test?.ok).length ?? 0;
  const drawn = r.layers?.filter((l) => l.test?.drawn || l.test?.features > 0).length ?? 0;
  console.log(`${r.ok ? 'OK  ' : 'FAIL'} ${r.kind} ${r.provider} ${r.url} ${r.ok ? `${r.count} layers, ${good} answer, ${drawn} drawn` : r.error}`);
}

// Every layer as one line, for reading the run's log (the artifact is not always reachable).
for (const r of results) {
  for (const l of r.layers ?? []) {
    const t = l.test ?? {};
    console.log(['LAYER', r.kind, r.provider, r.url, l.name, l.title, (l.groups ?? []).join(' > '), t.ok ? 'ok' : 'no', t.drawn ? 'drawn' : t.features ? `${t.features}f` : '-', t.bytes ?? '', (l.abstract ?? '').slice(0, 120).replace(/\s+/g, ' ')].join('\t'));
  }
}

/**
 * The web maps catalogue (#1097): open map services that need no key or login, built in so an
 * author picks a map by name instead of pasting an address and layer names. A `wms` entry is a
 * picture the Web map layer lays over the table; a `wfs` entry is features the editor brings into
 * the table as data (GeoJSON around the table), styled like any other data.
 *
 * Every entry was tested with a real request (scripts/web-maps/discover.mjs) and is checked again
 * every week (scripts/web-maps/check.mjs, the "Web maps" workflow); a dead one shows there.
 * Ids are kept forever: a table names its map by id.
 */
export type WebMapTheme =
  | 'aerial'
  | 'maps'
  | 'terrain'
  | 'property'
  | 'water'
  | 'geology'
  | 'nature'
  | 'forest'
  | 'heritage'
  | 'population'
  | 'streets';

export interface WebMap {
  id: string;
  kind: 'wms' | 'wfs';
  /** What it shows, in English; `sv` in Swedish. */
  title: string;
  sv: string;
  theme: WebMapTheme;
  /** Who publishes it, as they name themselves. */
  provider: string;
  /** The service address, without a query. */
  url: string;
  /** WMS: layer names, comma separated. WFS: the one feature type. */
  layers: string;
  styles?: string;
  /** `image/png` unless set: photos come smaller as JPEG. */
  format?: string;
  /** The credit shown with the map or kept with the data. */
  credit: string;
  /** The licence, as the provider states it, e.g. `CC0`, `CC BY 4.0`. */
  licence: string;
  /** Where it has anything: `sweden`, or a county or city it covers alone. */
  area: string;
}

export const WEB_MAP_THEMES: Record<WebMapTheme, { title: string; sv: string }> = {
  aerial: { title: 'Aerial photos', sv: 'Flygfoton' },
  maps: { title: 'Maps', sv: 'Kartor' },
  terrain: { title: 'Terrain', sv: 'Terräng' },
  property: { title: 'Property and planning', sv: 'Fastigheter och planering' },
  water: { title: 'Water and sea', sv: 'Vatten och hav' },
  geology: { title: 'Soil and geology', sv: 'Jord och geologi' },
  nature: { title: 'Protected nature', sv: 'Skyddad natur' },
  forest: { title: 'Forest', sv: 'Skog' },
  heritage: { title: 'Cultural heritage', sv: 'Kulturarv' },
  population: { title: 'Population and places', sv: 'Befolkning och orter' },
  streets: { title: 'Streets and traffic', sv: 'Gator och trafik' },
};

const SLU = 'https://hades.slu.se/lm';
const LM = { provider: 'Lantmäteriet, via SLU', credit: '© Lantmäteriet, via SLU', licence: 'Lantmäteriet open data', area: 'sweden' } as const;
const SGU_URL = 'https://maps3.sgu.se/geoserver/ows';
const SGU = { provider: 'SGU', credit: '© SGU', licence: 'CC0', area: 'sweden', url: SGU_URL } as const;
const AQUIFERS = ['J1', 'J2', 'J3', 'S1', 'S2', 'S3', 'K1'].map((k) => `SE.GOV.SGU.HMAG.GRUNDVATTENMAGASIN_${k}.V2`).join(',');

export const WEB_MAPS: WebMap[] = [
  { id: 'slu-ortofoto', kind: 'wms', title: 'Aerial photo', sv: 'Flygfoto', theme: 'aerial', url: `${SLU}/ortofoto/wms/v1.3`, layers: 'Ortofoto_0.5', format: 'image/jpeg', ...LM },
  { id: 'slu-ortofoto-ir', kind: 'wms', title: 'Aerial photo, infrared', sv: 'Flygfoto, IR', theme: 'aerial', url: `${SLU}/ortofoto/wms/v1.3`, layers: 'Ortofoto_IR', format: 'image/jpeg', ...LM },
  { id: 'slu-ortofoto-1960', kind: 'wms', title: 'Aerial photo, 1960s', sv: 'Flygfoto, 1960-tal', theme: 'aerial', url: `${SLU}/historiska-ortofoton/wms/v1`, layers: 'OI.Histortho_60', format: 'image/jpeg', ...LM },
  { id: 'slu-ortofoto-1975', kind: 'wms', title: 'Aerial photo, 1970s', sv: 'Flygfoto, 1970-tal', theme: 'aerial', url: `${SLU}/historiska-ortofoton/wms/v1`, layers: 'OI.Histortho_75', format: 'image/jpeg', ...LM },
  { id: 'slu-topowebb', kind: 'wms', title: 'Topographic map', sv: 'Topografisk karta', theme: 'maps', url: `${SLU}/topowebb/wms/v1`, layers: 'topowebbkartan', ...LM },
  { id: 'slu-topowebb-grey', kind: 'wms', title: 'Topographic map, toned down', sv: 'Topografisk karta, nedtonad', theme: 'maps', url: `${SLU}/topowebb/wms/v1`, layers: 'topowebbkartan_nedtonad', ...LM },
  { id: 'slu-hillshade', kind: 'wms', title: 'Hillshade', sv: 'Terrängskuggning', theme: 'terrain', url: `${SLU}/hojdmodell/wms/v1.1`, layers: 'terrangskuggning', ...LM },
  { id: 'slu-slope', kind: 'wms', title: 'Terrain slope', sv: 'Terränglutning', theme: 'terrain', url: `${SLU}/hojdmodell/wms/v1.1`, layers: 'terranglutning', ...LM },
  { id: 'slu-property', kind: 'wms', title: 'Property boundaries', sv: 'Fastighetsgränser', theme: 'property', url: `${SLU}/fastighet/wms/v1.1`, layers: 'granser,text', ...LM },
  { id: 'slu-water', kind: 'wms', title: 'Lakes and streams', sv: 'Sjöar och vattendrag', theme: 'water', url: `${SLU}/inspire/hy/wms/v1`, layers: 'HY.PhysicalWaters.Waterbodies,HY.Network', ...LM },
  { id: 'sgu-soil', kind: 'wms', title: 'Soil types', sv: 'Jordarter', theme: 'geology', layers: 'jord:SE.GOV.SGU.JORD.GRUNDLAGER.25K', ...SGU },
  { id: 'sgu-soil-depth', kind: 'wms', title: 'Soil depth', sv: 'Jorddjup', theme: 'geology', layers: 'SE.GOV.SGU.MISC.JORDDJUPSMODELL.RASTER_INTERVALL', ...SGU },
  { id: 'sgu-groundwater', kind: 'wms', title: 'Groundwater aquifers', sv: 'Grundvattenmagasin', theme: 'geology', layers: AQUIFERS, ...SGU },
  { id: 'sgu-wells', kind: 'wms', title: 'Wells', sv: 'Brunnar', theme: 'geology', layers: 'SE.GOV.SGU.BRUNNAR.250K', ...SGU },
];

/** A catalogue entry by id. */
export function webMap(id: string | undefined): WebMap | undefined {
  return id ? WEB_MAPS.find((m) => m.id === id) : undefined;
}

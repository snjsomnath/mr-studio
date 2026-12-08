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
  /** Where it has anything: `sweden`, or the city it covers alone. */
  area: string;
  /** Why it is worth a table and how it reads there, in a line (shown when picking). */
  why: string;
  /** The service refuses cloud servers (SLU's copy of Lantmäteriet): the weekly check cannot ask it, the app can. */
  appOnly?: boolean;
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
const LM = { provider: 'Lantmäteriet, via SLU', credit: '© Lantmäteriet, via SLU', licence: 'Lantmäteriet open data', area: 'sweden', appOnly: true } as const;
const SGU = { provider: 'SGU', credit: '© SGU', licence: 'CC0', area: 'sweden', url: 'https://maps3.sgu.se/geoserver/ows' } as const;
const NV = { provider: 'Naturvårdsverket', credit: '© Naturvårdsverket', licence: 'CC0', area: 'sweden', url: 'https://geodata.naturvardsverket.se/geoserver/ows' } as const;
const SCB_WMS = { provider: 'SCB', credit: '© SCB', licence: 'Open data (SCB)', area: 'sweden', url: 'https://geodata.scb.se/geoserver/stat/wms' } as const;
const SCB_WFS = { ...SCB_WMS, url: 'https://geodata.scb.se/geoserver/stat/wfs' } as const;
const STHLM_WMS = { provider: 'Stockholms stad', credit: '© Stockholms stad', licence: 'Open data (Stockholms stad)', area: 'stockholm', url: 'https://openstreetgs.stockholm.se/geoservice/api/wms' } as const;
const STHLM_WFS = { ...STHLM_WMS, url: 'https://openstreetgs.stockholm.se/geoservice/api/wfs' } as const;
const GBG = { provider: 'Göteborgs Stad', credit: '© Göteborgs Stad', licence: 'CC0', area: 'göteborg', url: 'https://opengeodata.goteborg.se/services/ortofoto/wms/v1' } as const;
const RAA = { provider: 'Riksantikvarieämbetet', credit: '© Riksantikvarieämbetet', licence: 'Public domain (credit RAÄ)', area: 'sweden', url: 'https://pub.raa.se/visning/lamningar_v1/wms' } as const;
const HAV = { provider: 'Havs- och vattenmyndigheten', credit: '© Havs- och vattenmyndigheten', licence: 'CC0', area: 'sweden', url: 'https://geodata.havochvatten.se/geoservices/ows' } as const;
const SKS = 'https://geodpags.skogsstyrelsen.se/arcgis/services/Geodataportal';
const SKOG = { provider: 'Skogsstyrelsen', credit: '© Skogsstyrelsen', licence: 'Open data (Skogsstyrelsen)', area: 'sweden' } as const;
const AQUIFERS = ['J1', 'J2', 'J3', 'S1', 'S2', 'S3', 'K1'].map((k) => `SE.GOV.SGU.HMAG.GRUNDVATTENMAGASIN_${k}.V2`).join(',');
const FLOW = ['_70ha41670', '_20ha-70ha48822', '_10ha-20ha19752', '_4ha-10ha32678', '_2ha-4ha53573'].map((k) => `Flödesackumulation${k.startsWith('_7') ? '_' : ''}${k}`).join(',');

/**
 * Picked from about 1,500 layers that answered (#1097) for two things: is it worth having on a
 * table (it says something about a place a few hundred metres to a few kilometres across), and
 * does it read there (top-down, filled areas or clear lines and points, not a page of labels or a
 * national overview). Left out on purpose: metadata and coverage maps, label layers, 1:1 000 000
 * overviews, single chemical elements, species ranges, parking rules by weekday.
 */
export const WEB_MAPS: WebMap[] = [
  // ---- Aerial photos
  { id: 'slu-ortofoto', kind: 'wms', title: 'Aerial photo', sv: 'Flygfoto', theme: 'aerial', url: `${SLU}/ortofoto/wms/v1.3`, layers: 'Ortofoto_0.5', format: 'image/jpeg', why: 'The place as it looks from above, 0.5 m detail: the base for most tables', ...LM },
  { id: 'slu-ortofoto-ir', kind: 'wms', title: 'Aerial photo, infrared', sv: 'Flygfoto, IR', theme: 'aerial', url: `${SLU}/ortofoto/wms/v1.3`, layers: 'Ortofoto_IR', format: 'image/jpeg', why: 'Living plants glow red: green space and tree health at a glance', ...LM },
  { id: 'slu-ortofoto-1960', kind: 'wms', title: 'Aerial photo, 1960s', sv: 'Flygfoto, 1960-tal', theme: 'aerial', url: `${SLU}/historiska-ortofoton/wms/v1`, layers: 'OI.Histortho_60', format: 'image/jpeg', why: 'Then and now: swipe it against today’s photo', ...LM },
  { id: 'slu-ortofoto-1975', kind: 'wms', title: 'Aerial photo, 1970s', sv: 'Flygfoto, 1970-tal', theme: 'aerial', url: `${SLU}/historiska-ortofoton/wms/v1`, layers: 'OI.Histortho_75', format: 'image/jpeg', why: 'Then and now, a decade later', ...LM },
  { id: 'gbg-ortofoto', kind: 'wms', title: 'Aerial photo, Göteborg (newest)', sv: 'Flygfoto, Göteborg (senaste)', theme: 'aerial', layers: 'orto', format: 'image/jpeg', why: 'The city’s own photo, sharper and newer than the national one', ...GBG },
  { id: 'gbg-ortofoto-2015', kind: 'wms', title: 'Aerial photo, Göteborg 2015', sv: 'Flygfoto, Göteborg 2015', theme: 'aerial', layers: 'orto_2015', format: 'image/jpeg', why: 'Ten years of building in Göteborg: swipe it against the newest', ...GBG },
  // ---- Maps and terrain
  { id: 'slu-topowebb', kind: 'wms', title: 'Topographic map', sv: 'Topografisk karta', theme: 'maps', url: `${SLU}/topowebb/wms/v1`, layers: 'topowebbkartan', why: 'The familiar national map, with names', ...LM },
  { id: 'slu-topowebb-grey', kind: 'wms', title: 'Topographic map, toned down', sv: 'Topografisk karta, nedtonad', theme: 'maps', url: `${SLU}/topowebb/wms/v1`, layers: 'topowebbkartan_nedtonad', why: 'A quiet grey base under bright data', ...LM },
  { id: 'slu-hillshade', kind: 'wms', title: 'Hillshade', sv: 'Terrängskuggning', theme: 'terrain', url: `${SLU}/hojdmodell/wms/v1.1`, layers: 'terrangskuggning', why: 'The shape of the ground, lit from the side', ...LM },
  { id: 'slu-slope', kind: 'wms', title: 'Terrain slope', sv: 'Terränglutning', theme: 'terrain', url: `${SLU}/hojdmodell/wms/v1.1`, layers: 'terranglutning', why: 'Where the ground is steep: accessibility and runoff', ...LM },
  // ---- Property and planning
  { id: 'slu-property', kind: 'wms', title: 'Property boundaries', sv: 'Fastighetsgränser', theme: 'property', url: `${SLU}/fastighet/wms/v1.1`, layers: 'granser,text', why: 'Who owns which plot: lines over the photo', ...LM },
  // ---- Water
  { id: 'slu-water', kind: 'wms', title: 'Lakes and streams', sv: 'Sjöar och vattendrag', theme: 'water', url: `${SLU}/inspire/hy/wms/v1`, layers: 'HY.PhysicalWaters.Waterbodies,HY.Network', why: 'Water and the network of streams', ...LM },
  { id: 'sks-flow', kind: 'wms', title: 'Where water gathers (flow paths)', sv: 'Flödesackumulation', theme: 'water', url: `${SKS}/GeodataportalVisaFlodesackumulation/MapServer/WMSServer`, layers: FLOW, why: 'Lines where rain runs together, by the size of the area above: the hidden streams of a site', ...SKOG },
  { id: 'sthlm-cloudburst-100', kind: 'wms', title: 'Cloudburst, 100-year rain: deepest water', sv: 'Skyfall 100-årsregn: största vattendjup', theme: 'water', layers: 'skyfall:Skyfall_2024_100_maxdjup', why: 'Where water stands after a 100-year rain (Stockholm’s 2024 model)', ...STHLM_WMS },
  { id: 'sthlm-cloudburst-100-flow', kind: 'wms', title: 'Cloudburst, 100-year rain: strongest flow', sv: 'Skyfall 100-årsregn: största flöde', theme: 'water', layers: 'skyfall:Skyfall_2024_100_maxflode', why: 'Where the water runs fastest in a 100-year rain (Stockholm)', ...STHLM_WMS },
  { id: 'sthlm-cloudburst-100-access', kind: 'wms', title: 'Cloudburst, 100-year rain: passable streets', sv: 'Skyfall 100-årsregn: framkomlighet', theme: 'water', layers: 'skyfall:Skyfall_2024_100_framkomlighetskarta', why: 'Which streets emergency services can still use (Stockholm)', ...STHLM_WMS },
  { id: 'sthlm-cloudburst-500', kind: 'wms', title: 'Cloudburst, 500-year rain: deepest water', sv: 'Skyfall 500-årsregn: största vattendjup', theme: 'water', layers: 'skyfall:Skyfall_2024_500_maxdjup', why: 'The extreme case (Stockholm)', ...STHLM_WMS },
  { id: 'hav-valuable-waters', kind: 'wms', title: 'Valuable waters for nature', sv: 'Värdefulla vatten natur', theme: 'water', layers: 'vardefulla-vatten:vf_NV', why: 'Lakes and streams of national value for nature', ...HAV },
  { id: 'hav-marine-plan', kind: 'wms', title: 'Marine spatial plan', sv: 'Havsplan', theme: 'water', layers: 'havsplaner-2022:plankarta', why: 'What the sea is planned for: shipping, energy, fishing, nature (coastal tables)', ...HAV },
  // ---- Soil and geology
  { id: 'sgu-soil', kind: 'wms', title: 'Soil types', sv: 'Jordarter', theme: 'geology', layers: 'jord:SE.GOV.SGU.JORD.GRUNDLAGER.25K', why: 'Clay, till, sand, rock, fill: what the ground is made of', ...SGU },
  { id: 'sgu-permeability', kind: 'wms', title: 'How fast the ground lets water through', sv: 'Genomsläpplighet', theme: 'geology', layers: 'jord:SE.GOV.SGU.JORD.GRUNDLAGER.GENOMSLAPPLIGHET.25K', why: 'High, medium or low: where rain can soak in, beside a stormwater layer', ...SGU },
  { id: 'sgu-soil-depth', kind: 'wms', title: 'Soil depth', sv: 'Jorddjup', theme: 'geology', layers: 'SE.GOV.SGU.MISC.JORDDJUPSMODELL.RASTER_INTERVALL', why: 'How deep to bedrock: thin soil floods first, deep clay settles', ...SGU },
  { id: 'sgu-bedrock', kind: 'wms', title: 'Bedrock', sv: 'Berggrund', theme: 'geology', layers: 'berg:SE.GOV.SGU.BERG.GEOLOGISK_ENHET.YTA.50K', why: 'The rock under the soil, by kind', ...SGU },
  { id: 'sgu-landslide', kind: 'wms', title: 'Landslide caution areas (fine soil)', sv: 'Aktsamhetsområden skred', theme: 'geology', layers: 'misc:SE.GOV.SGU.FORUTSATTNING_SKRED_FINKORNING_JORDART', why: 'Slopes of clay and silt where a landslide could start', ...SGU },
  { id: 'sgu-groundwater', kind: 'wms', title: 'Groundwater aquifers', sv: 'Grundvattenmagasin', theme: 'geology', layers: AQUIFERS, why: 'Where water is stored underground (outlines)', ...SGU },
  { id: 'sgu-groundwater-vulnerability', kind: 'wms', title: 'Groundwater vulnerability', sv: 'Grundvattnets sårbarhet', theme: 'geology', layers: 'grundvatten:SE.GOV.SGU.GRUNDVATTEN.SARBARHET_7KL', why: 'How easily a spill reaches the groundwater, in seven classes', ...SGU },
  { id: 'sgu-wells', kind: 'wms', title: 'Wells', sv: 'Brunnar', theme: 'geology', layers: 'SE.GOV.SGU.BRUNNAR.250K', why: 'Drilled wells, water and energy', ...SGU },
  { id: 'sgu-energy-wells', kind: 'wms', title: 'Energy wells', sv: 'Geoenergibrunnar', theme: 'geology', layers: 'grundvatten:SE.GOV.SGU.BRUNNAR_ENERGI', why: 'Ground-source heat under the neighbourhood, one dot a borehole', ...SGU },
  // ---- Nature and environment
  { id: 'nv-land-cover', kind: 'wms', title: 'Land cover', sv: 'Marktäcke (NMD)', theme: 'nature', layers: 'lc-nmd:LC.LandCoverRaster.Bas.2023.v2.x', why: 'Forest, open land, sealed ground, buildings and water in 10 m squares', ...NV },
  { id: 'nv-road-noise', kind: 'wms', title: 'Road noise (day–evening–night)', sv: 'Vägbuller', theme: 'nature', layers: 'hh:HH.HealthDeterminantMeasure.RoadsInAgglomeration.Lden,hh:HH.HealthDeterminantMeasure.MajorRoads.Lden', why: 'Noise bands from streets and main roads: where it is quiet', ...NV },
  { id: 'nv-rail-noise', kind: 'wms', title: 'Rail noise (day–evening–night)', sv: 'Tågbuller', theme: 'nature', layers: 'hh:HH.HealthDeterminantMeasure.RailwaysInAgglomeration.Lden,hh:HH.HealthDeterminantMeasure.MajorRailways.Lden', why: 'Noise bands along railways and trams', ...NV },
  { id: 'nv-nature-reserves', kind: 'wms', title: 'Nature reserves and national parks', sv: 'Naturreservat och nationalparker', theme: 'nature', layers: 'ps-nvr:PS.ProtectedSites.NR,ps-nvr:PS.ProtectedSites.NP', why: 'Protected nature, as filled areas', ...NV },
  { id: 'nv-natura2000', kind: 'wms', title: 'Natura 2000', sv: 'Natura 2000', theme: 'nature', layers: 'ps-n2k:PS.ProtectedSites.Natura2000', why: 'EU-protected habitats', ...NV },
  { id: 'nv-biotope-protection', kind: 'wms', title: 'Biotope protection areas', sv: 'Biotopskyddsområden', theme: 'nature', layers: 'ps-nvr:PS.ProtectedSites.OBO', why: 'Small protected habitats: avenues of trees, ponds, stone walls', ...NV },
  { id: 'nv-water-protection', kind: 'wms', title: 'Water protection areas', sv: 'Vattenskyddsområden', theme: 'nature', layers: 'am-restriction:AM.drinkingWaterProtectionArea', why: 'Where drinking water is taken, and rules apply', ...NV },
  // ---- Forest
  { id: 'sks-felling', kind: 'wms', title: 'Felled forest', sv: 'Utförda avverkningar', theme: 'forest', url: `${SKS}/GeodataportalVisaUtfordavverkning/MapServer/WMSServer`, layers: 'UtfordAvverkning_Skogsstyrelsen', why: 'Clear-cuts seen from satellites, year by year', ...SKOG },
  { id: 'sks-key-biotopes', kind: 'wms', title: 'Woodland key habitats', sv: 'Nyckelbiotoper', theme: 'forest', url: `${SKS}/GeodataportalVisaNyckelbiotop/MapServer/WMSServer`, layers: 'Nyckelbiotop_Skogsstyrelsen', why: 'Forest with rare species and high nature value', ...SKOG },
  { id: 'sks-swamp-forest', kind: 'wms', title: 'Swamp forest', sv: 'Sumpskogar', theme: 'forest', url: `${SKS}/GeodataportalVisaSumpskog/MapServer/WMSServer`, layers: 'Sumpskog_Skogsstyrelsen', why: 'Wet forest that holds water in the landscape', ...SKOG },
  // ---- Cultural heritage
  { id: 'raa-ancient-remains', kind: 'wms', title: 'Ancient and historic remains', sv: 'Fornlämningar och kulturhistoriska lämningar', theme: 'heritage', layers: 'fornlamning,mojligfornlamning,ovrkulthistlamning', why: 'Graves, settlements, old roads: what earlier people left', ...RAA },
  // ---- Population and places
  { id: 'scb-urban-areas', kind: 'wms', title: 'Urban areas (tätorter)', sv: 'Tätorter', theme: 'population', layers: 'Tatorter_2025', why: 'Where the built-up town ends', ...SCB_WMS },
  { id: 'scb-urban-areas-1980', kind: 'wms', title: 'Urban areas, 1980', sv: 'Tätorter 1980', theme: 'population', layers: 'Tatorter_1980', why: 'How far the town reached 45 years ago', ...SCB_WMS },
  { id: 'scb-green-areas', kind: 'wms', title: 'Green areas in towns', sv: 'Grönområden i tätort', theme: 'population', layers: 'Gronomraden_2020_tatort', why: 'Parks and green space inside the town', ...SCB_WMS },
  { id: 'scb-deso', kind: 'wms', title: 'Statistical areas (DeSO)', sv: 'Demografiska statistikområden (DeSO)', theme: 'population', layers: 'DeSO_2025', why: 'The neighbourhoods Sweden counts people in', ...SCB_WMS },
  { id: 'scb-retail', kind: 'wms', title: 'Retail areas', sv: 'Handelsområden', theme: 'population', layers: 'Handelsomraden_2020', why: 'Shopping streets and malls', ...SCB_WMS },
  { id: 'scb-workplaces', kind: 'wms', title: 'Workplace areas', sv: 'Arbetsplatsområden', theme: 'population', layers: 'Arbetsplatsomraden', why: 'Where many people work', ...SCB_WMS },
  // ---- Streets and traffic (Stockholm)
  { id: 'sthlm-traffic-flow', kind: 'wms', title: 'Traffic flows', sv: 'Trafikflödeskarta', theme: 'streets', layers: 'od_gis:trafikflodeskarta', why: 'Vehicles a day on each street, as line widths (Stockholm)', ...STHLM_WMS },
  { id: 'sthlm-cycle-network', kind: 'wms', title: 'Cycle network', sv: 'Cykelnät', theme: 'streets', layers: 'od_gis:cykelnat', why: 'Where you can cycle (Stockholm)', ...STHLM_WMS },
  { id: 'sthlm-walking-network', kind: 'wms', title: 'Priority walking network', sv: 'Prioriterat gångnät', theme: 'streets', layers: 'od_gis:prioriterat_gangnat', why: 'The streets the city puts walking first on (Stockholm)', ...STHLM_WMS },
  { id: 'sthlm-street-lights', kind: 'wms', title: 'Street lights', sv: 'Belysning', theme: 'streets', layers: 'od_gis:belysningsmontage', why: 'Every light: a night-time table (Stockholm)', ...STHLM_WMS },
  { id: 'sthlm-structural-soil', kind: 'wms', title: 'Structural soil for street trees', sv: 'Skelettjord', theme: 'streets', layers: 'od_gis:skelettjord', why: 'Where street trees get root space and rain soaks in (Stockholm)', ...STHLM_WMS },

  // ---- Data (WFS): features brought into the table, coloured by their own values
  { id: 'scb-population-1km', kind: 'wfs', title: 'Population per square kilometre', sv: 'Befolkning per km-ruta', theme: 'population', layers: 'stat:befolkning_1km_2025', why: 'People living in each 1 km square: colour by the count', ...SCB_WFS },
  { id: 'scb-deso-areas', kind: 'wfs', title: 'Statistical areas (DeSO), as data', sv: 'DeSO-områden', theme: 'population', layers: 'stat:DeSO_2025', why: 'Neighbourhood shapes with their codes, to join your own statistics to', ...SCB_WFS },
  { id: 'scb-regso-areas', kind: 'wfs', title: 'Regional statistical areas (RegSO), as data', sv: 'RegSO-områden', theme: 'population', layers: 'stat:RegSO_2025', why: 'Larger neighbourhoods with names', ...SCB_WFS },
  { id: 'scb-urban-areas-data', kind: 'wfs', title: 'Urban areas, as data', sv: 'Tätorter', theme: 'population', layers: 'stat:Tatorter_2025', why: 'Town outlines with name and population', ...SCB_WFS },
  { id: 'scb-green-areas-data', kind: 'wfs', title: 'Green areas in towns, as data', sv: 'Grönområden i tätort', theme: 'population', layers: 'stat:Gronomraden_2020_tatort', why: 'Parks and green space as shapes', ...SCB_WFS },
  { id: 'sthlm-traffic-yearly', kind: 'wfs', title: 'Yearly traffic counts', sv: 'Årstrafik', theme: 'streets', layers: 'od_gis:arstrafik', why: 'Measured vehicles per day, per street: line width by count (Stockholm)', ...STHLM_WFS },
  { id: 'sthlm-cycle-routes', kind: 'wfs', title: 'Cycle routes (Cykelplan 2022)', sv: 'Cykelstråk', theme: 'streets', layers: 'od_gis:cykelstrak', why: 'Main and local cycle routes as lines (Stockholm)', ...STHLM_WFS },
  { id: 'sthlm-street-lights-data', kind: 'wfs', title: 'Street lights, as data', sv: 'Belysning', theme: 'streets', layers: 'od_gis:belysningsmontage', why: 'Each light as a point, to glow at night (Stockholm)', ...STHLM_WFS },
  { id: 'sthlm-charging', kind: 'wfs', title: 'EV charging points', sv: 'Laddplatser', theme: 'streets', layers: 'od_gis:laddplats', why: 'Where cars can charge (Stockholm)', ...STHLM_WFS },
  { id: 'sthlm-escooter-parking', kind: 'wfs', title: 'E-scooter parking', sv: 'Elsparkcykelplatser', theme: 'streets', layers: 'od_gis:elsparkcykelplats', why: 'Where e-scooters may be left (Stockholm)', ...STHLM_WFS },
  { id: 'sthlm-structural-soil-data', kind: 'wfs', title: 'Structural soil, as data', sv: 'Skelettjord', theme: 'streets', layers: 'od_gis:skelettjord', why: 'Tree pits that take rain, as shapes for a stormwater table (Stockholm)', ...STHLM_WFS },
  { id: 'sthlm-toilets', kind: 'wfs', title: 'Public toilets', sv: 'Toaletter', theme: 'streets', layers: 'od_gis:Toalett', why: 'For a visitor or accessibility table (Stockholm)', ...STHLM_WFS },
];

/** A catalogue entry by id. */
export function webMap(id: string | undefined): WebMap | undefined {
  return id ? WEB_MAPS.find((m) => m.id === id) : undefined;
}

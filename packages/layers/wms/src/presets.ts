/**
 * Maps that come with MR Studio (#200, #1095): the web maps catalogue's WMS entries (#1097, in
 * the SDK), open services that need no key, so a layer or a slide shows them by id.
 */
import { WEB_MAPS } from '@mrstudio/sdk';
import type { WebMap } from '@mrstudio/sdk';

export type Preset = Pick<WebMap, 'url' | 'layers' | 'styles' | 'format'> & { source: string };

export const PRESETS: Record<string, Preset> = Object.fromEntries(
  WEB_MAPS.filter((m) => m.kind === 'wms').map((m) => [m.id, { url: m.url, layers: m.layers, styles: m.styles, format: m.format, source: m.credit }]),
);

/** What the layer asks the host for: a built-in map, or the address and layers given by hand. */
export function resolve(params: { map?: string; service?: string; url: string; layers: string; styles: string; source: string; signin?: string }): {
  service?: string;
  url: string;
  layers: string;
  styles: string;
  format?: string;
  source: string;
  signin?: string;
} {
  const preset = params.map ? PRESETS[params.map] : undefined;
  if (!preset) {
    const own = { url: params.url, layers: params.layers, styles: params.styles, source: params.source, signin: params.signin };
    return params.service === 'arcgis' ? { service: 'arcgis', ...own } : own;
  }
  // A built-in map is open: no sign-in, and its own credit unless the author wrote one.
  return { url: preset.url, layers: preset.layers, styles: preset.styles ?? '', format: preset.format, source: params.source.trim() || preset.source };
}

/**
 * A web map's legend on the controller (#1194): the service's own legend, with only the rows
 * for what is on the table.
 *
 * The host asks the service for its legend as JSON (GeoServer's GetLegendGraphic, `/api/wms/legend`),
 * for the box around the table. A GeoServer that knows `hideEmptyRules` leaves out what nothing in
 * the box matches already; the box is wider than a turned table, and an older server gives every
 * rule, so the rows are then checked against the map picture itself: a row whose colour is not
 * drawn inside the table's corners is left out.
 */
import type { LegendRow, SiteInfo } from "@mrstudio/sdk";

/** A legend row, with the colours that draw it on the map (none when it cannot be told by colour). */
export interface Candidate extends LegendRow {
  match: [number, number, number][];
  /** A stop of a colour ramp: what lies between stops is blended, so it is kept while anything is drawn. */
  ramp?: boolean;
}

type Json = Record<string, unknown>;

const HEX = /^#?([0-9a-f]{6})$/i;

function rgb(value: unknown): [number, number, number] | null {
  const m = typeof value === "string" ? HEX.exec(value.trim()) : null;
  if (!m) return null;
  const n = Number.parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const hex = (c: [number, number, number]) =>
  `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
const num = (value: unknown, fallback: number) =>
  typeof value === "number"
    ? value
    : typeof value === "string" &&
        value.trim() !== "" &&
        !Number.isNaN(Number(value))
      ? Number(value)
      : fallback;

/** What one symbolizer draws with: its colour, shape and whether it can be found by colour. */
function drawn(
  symbolizer: Json,
): { color: [number, number, number]; shape: string } | null {
  const polygon = symbolizer.Polygon as Json | undefined;
  if (polygon) {
    const fill = rgb(polygon.fill);
    if (fill && num(polygon["fill-opacity"], 1) > 0.05)
      return { color: fill, shape: "fill" };
    const graphic = (polygon["graphic-fill"] as Json | undefined)?.graphics as
      | Json[]
      | undefined;
    const patterned = graphic
      ?.map((g) => rgb(g.fill) ?? rgb(g.stroke))
      .find(Boolean);
    if (patterned) return { color: patterned, shape: "fill" };
    const stroke = rgb(polygon.stroke);
    if (stroke) return { color: stroke, shape: "line" };
    return null;
  }
  const line = symbolizer.Line as Json | undefined;
  if (line) {
    const stroke =
      rgb(line.stroke) ??
      (
        (line["graphic-stroke"] as Json | undefined)?.graphics as
          | Json[]
          | undefined
      )
        ?.map((g) => rgb(g.fill) ?? rgb(g.stroke))
        .find(Boolean);
    return stroke ? { color: stroke, shape: "line" } : null;
  }
  const point = symbolizer.Point as Json | undefined;
  if (point) {
    const marks = (point.graphics as Json[] | undefined) ?? [];
    const colour = marks.map((g) => rgb(g.fill) ?? rgb(g.stroke)).find(Boolean);
    return colour ? { color: colour, shape: "point" } : null;
  }
  return null;
}

/**
 * The rows of a JSON legend: a rule's title and the colour it draws with first, or for a raster
 * each entry of its colour map. With more than one layer, each layer's rows sit under its title.
 */
export function candidates(legend: unknown): Candidate[] {
  const layers = ((legend as Json | null)?.Legend as Json[] | undefined) ?? [];
  const per = layers.map((layer) => {
    const title = String(layer.title ?? layer.layerName ?? "").trim();
    const rows: Candidate[] = [];
    for (const rule of (layer.rules as Json[] | undefined) ?? []) {
      const symbolizers = (
        (rule.symbolizers as Json[] | undefined) ?? []
      ).filter((s) => !("Text" in s));
      const raster = symbolizers
        .map((s) => s.Raster as Json | undefined)
        .find(Boolean);
      const colormap = raster?.colormap as Json | undefined;
      if (colormap) {
        const ramp = colormap.type === "ramp";
        for (const entry of (colormap.entries as Json[] | undefined) ?? []) {
          const colour = rgb(entry.color);
          const label = String(entry.label ?? entry.quantity ?? "").trim();
          if (!colour || !label || num(entry.opacity, 1) <= 0.05) continue;
          rows.push({
            label,
            color: hex(colour),
            shape: "fill",
            match: [colour],
            ramp,
          });
        }
        continue;
      }
      const label = String(rule.title ?? rule.name ?? title).trim();
      if (!label || symbolizers.length === 0) continue;
      const looks = symbolizers
        .map(drawn)
        .filter((d): d is NonNullable<typeof d> => d !== null);
      const first = looks[0];
      // A rule drawn only with pictures (icons) has no colour: it is listed as the service gives it.
      rows.push({
        label,
        color: first ? hex(first.color) : null,
        shape: first?.shape ?? "fill",
        match: looks.map((l) => l.color),
      });
    }
    return { title, rows };
  });
  const many = per.filter((p) => p.rows.length > 0).length > 1;
  const seen = new Set<string>();
  const out: Candidate[] = [];
  for (const { title, rows } of per) {
    for (const row of rows) {
      const key = `${title}\u0000${row.label}\u0000${row.color}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(many && title ? { ...row, group: title } : row);
    }
  }
  return out;
}

/** The table's corners in the picture's pixels, for a picture of `bbox` that is `width` × `height`. */
export function tableInPicture(
  site: Pick<SiteInfo, "corners">,
  bbox: [number, number, number, number],
  width: number,
  height: number,
): [number, number][] {
  return site.corners.map(([lon, lat]) => [
    ((lon - bbox[0]) / (bbox[2] - bbox[0])) * width,
    ((bbox[3] - lat) / (bbox[3] - bbox[1])) * height,
  ]);
}

function inside(x: number, y: number, polygon: [number, number][]): boolean {
  let yes = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i]!;
    const [xj, yj] = polygon[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
      yes = !yes;
  }
  return yes;
}

/** How close a pixel's colour must be to a legend colour to count as it (0–441, RGB distance). */
const NEAR = 24;
/** The fewest pixels that make a row count as on the table: a small point is a few dozen. */
const FEWEST = 12;

/**
 * The rows drawn inside the table: each opaque pixel inside the corners counts for the legend
 * colour nearest to it, when it is near enough. Rows that cannot be told by colour are kept.
 * When nothing at all matches although the map draws (a style the legend does not describe),
 * every row is kept: the service's own choice for the box is the better guess then. Nothing
 * drawn inside the table means no rows.
 */
export function visible(
  rows: Candidate[],
  pixels: { data: Uint8ClampedArray; width: number; height: number },
  table: [number, number][],
): LegendRow[] {
  const colours: { c: [number, number, number]; row: number }[] = [];
  rows.forEach((row, i) =>
    row.match.forEach((c) => colours.push({ c, row: i })),
  );
  const counts = new Array<number>(rows.length).fill(0);
  let opaque = 0;
  const xs = table.map((p) => p[0]);
  const ys = table.map((p) => p[1]);
  const x0 = Math.max(0, Math.floor(Math.min(...xs)));
  const x1 = Math.min(pixels.width, Math.ceil(Math.max(...xs)));
  const y0 = Math.max(0, Math.floor(Math.min(...ys)));
  const y1 = Math.min(pixels.height, Math.ceil(Math.max(...ys)));
  const { data, width } = pixels;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const at = (y * width + x) * 4;
      if (data[at + 3]! < 24) continue;
      if (!inside(x + 0.5, y + 0.5, table)) continue;
      opaque++;
      let best = -1;
      let bestD = NEAR * NEAR + 1;
      for (const { c, row } of colours) {
        const dr = data[at]! - c[0];
        const dg = data[at + 1]! - c[1];
        const db = data[at + 2]! - c[2];
        const d = dr * dr + dg * dg + db * db;
        if (d < bestD) {
          bestD = d;
          best = row;
        }
      }
      if (best >= 0) counts[best]!++;
    }
  }
  if (opaque < FEWEST) return [];
  const strip = ({
    match: _match,
    ramp: _ramp,
    ...row
  }: Candidate): LegendRow => row;
  if (counts.every((n) => n === 0)) return rows.map(strip);
  return rows
    .filter(
      (row, i) => row.match.length === 0 || row.ramp || counts[i]! >= FEWEST,
    )
    .map(strip);
}

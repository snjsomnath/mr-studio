import assert from "node:assert/strict";
import { test } from "node:test";

import { candidates, tableInPicture, visible } from "../src/legend.ts";
import { request } from "../src/request.ts";

// GeoServer's JSON legend (GetLegendGraphic&FORMAT=application/json), shaped as its
// JSONLegendGraphicBuilder writes it: a layer per entry, rules with symbolizers by kind.
const soils = {
  Legend: [
    {
      layerName: "SE.GOV.SGU.JORD.GRUNDLAGER.25K",
      title: "Jordarter 1:25 000-1:100 000",
      rules: [
        {
          name: "lera",
          title: "Glacial lera",
          filter: "[jg2 = '61']",
          symbolizers: [
            {
              Polygon: {
                fill: "#FFE97F",
                "fill-opacity": "1.0",
                stroke: "#000000",
              },
            },
          ],
        },
        {
          name: "vatten",
          title: "Vatten",
          symbolizers: [{ Polygon: { fill: "#C7EBFF", "fill-opacity": 1 } }],
        },
        {
          name: "moran",
          title: "Sandig morän",
          symbolizers: [{ Polygon: { fill: "#8CD2F5" } }],
        },
        {
          name: "torv",
          title: "Torv",
          symbolizers: [
            {
              Polygon: {
                "graphic-fill": {
                  graphics: [{ mark: "shape://horline", stroke: "#8C5A28" }],
                },
              },
            },
          ],
        },
        {
          name: "namn",
          title: "Names",
          symbolizers: [{ Text: { label: "jg2_tx" } }],
        },
        {
          name: "icon",
          title: "Well",
          symbolizers: [
            {
              Point: {
                graphics: [{ "external-graphic-url": "https://x/well.svg" }],
              },
            },
          ],
        },
      ],
    },
  ],
};

test("a JSON legend gives a row per rule with the colour it is drawn with", () => {
  const rows = candidates(soils);
  assert.deepEqual(
    rows.map((r) => [r.label, r.color, r.shape]),
    [
      ["Glacial lera", "#ffe97f", "fill"],
      ["Vatten", "#c7ebff", "fill"],
      ["Sandig morän", "#8cd2f5", "fill"],
      ["Torv", "#8c5a28", "fill"],
      ["Well", null, "fill"],
    ],
  );
  // One layer: no headings.
  assert.ok(rows.every((r) => !r.group));
  assert.deepEqual(candidates(null), []);
  assert.deepEqual(candidates({ error: "no" }), []);
});

test("a raster colour map gives a row per entry, and two layers get a heading each", () => {
  const rows = candidates({
    Legend: [
      {
        layerName: "depth",
        title: "Soil depth",
        rules: [
          {
            symbolizers: [
              {
                Raster: {
                  colormap: {
                    type: "intervals",
                    entries: [
                      { label: "0-1 m", quantity: 1, color: "#FFFFCC" },
                      {
                        label: "none",
                        quantity: 2,
                        color: "#000000",
                        opacity: 0,
                      },
                      { label: "1-3 m", quantity: 3, color: "#A1DAB4" },
                    ],
                  },
                },
              },
            ],
          },
        ],
      },
      {
        layerName: "roads",
        title: "Roads",
        rules: [
          {
            title: "Main road",
            symbolizers: [{ Line: { stroke: "#FF0000", "stroke-width": 3 } }],
          },
        ],
      },
    ],
  });
  assert.deepEqual(
    rows.map((r) => [r.label, r.color, r.shape, r.group]),
    [
      ["0-1 m", "#ffffcc", "fill", "Soil depth"],
      ["1-3 m", "#a1dab4", "fill", "Soil depth"],
      ["Main road", "#ff0000", "line", "Roads"],
    ],
  );
});

/** A picture `w` × `h` painted by `paint(x, y)` → [r, g, b, a]. */
function picture(
  w: number,
  h: number,
  paint: (x: number, y: number) => [number, number, number, number],
) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) data.set(paint(x, y), (y * w + x) * 4);
  return { data, width: w, height: h };
}

const whole: [number, number][] = [
  [0, 0],
  [100, 0],
  [100, 100],
  [0, 100],
];

test("only rows drawn inside the table are kept", () => {
  const rows = candidates(soils);
  // Clay on the left half, water on the right, till only outside the table (x ≥ 100).
  const pixels = picture(140, 100, (x) =>
    x >= 100
      ? [140, 210, 245, 255]
      : x < 50
        ? [255, 233, 127, 255]
        : [199, 235, 255, 200],
  );
  const kept = visible(rows, pixels, whole).map((r) => r.label);
  // Till is only outside the table and peat's hatch colour is nowhere: both go. An icon has no colour to look for, so it stays.
  assert.deepEqual(kept, ["Glacial lera", "Vatten", "Well"]);
  // The rows go out as legend rows, without the colours they were matched by.
  assert.ok(visible(rows, pixels, whole).every((r) => !("match" in r)));
});

test("anti-aliased edges and a few stray pixels do not bring a row in", () => {
  const rows = candidates(soils);
  const pixels = picture(100, 100, (x, y) =>
    x === 50 && y < 8
      ? [140, 210, 245, 255]
      : x === 51
        ? [228, 220, 190, 255]
        : [255, 233, 127, 255],
  );
  assert.deepEqual(
    visible(rows, pixels, whole).map((r) => r.label),
    ["Glacial lera", "Well"],
  );
});

test("a turned table counts only what is inside its corners", () => {
  const rows = candidates(soils);
  // A diamond inside a 100 × 100 picture: the corners of the picture are outside it.
  const diamond: [number, number][] = [
    [50, 0],
    [100, 50],
    [50, 100],
    [0, 50],
  ];
  const pixels = picture(100, 100, (x, y) =>
    x < 15 && y < 15 ? [140, 210, 245, 255] : [199, 235, 255, 255],
  );
  assert.deepEqual(
    visible(rows, pixels, diamond).map((r) => r.label),
    ["Vatten", "Well"],
  );
});

test("nothing drawn on the table means no legend; colours the legend does not know keep every row", () => {
  const rows = candidates(soils);
  assert.deepEqual(
    visible(
      rows,
      picture(100, 100, () => [0, 0, 0, 0]),
      whole,
    ),
    [],
  );
  const strange = visible(
    rows,
    picture(100, 100, () => [10, 200, 10, 255]),
    whole,
  );
  assert.equal(strange.length, rows.length);
});

test("a colour ramp keeps its stops while anything is drawn", () => {
  const rows = candidates({
    Legend: [
      {
        title: "Height",
        rules: [
          {
            symbolizers: [
              {
                Raster: {
                  colormap: {
                    type: "ramp",
                    entries: [
                      { label: "0 m", color: "#000000" },
                      { label: "50 m", color: "#FFFFFF" },
                    ],
                  },
                },
              },
            ],
          },
        ],
      },
    ],
  });
  const pixels = picture(100, 100, () => [128, 128, 128, 255]);
  assert.deepEqual(
    visible(rows, pixels, whole).map((r) => r.label),
    ["0 m", "50 m"],
  );
});

test("the table corners land on the picture of the box around them", () => {
  const site = {
    corners: [
      [10, 51],
      [12, 51],
      [12, 50],
      [10, 50],
    ],
  } as never;
  assert.deepEqual(tableInPicture(site, [10, 50, 12, 51], 200, 100), [
    [0, 0],
    [200, 0],
    [200, 100],
    [0, 100],
  ]);
});

test("the legend is asked for the same box as the picture, and not of an ArcGIS service", () => {
  const site = {
    corners: [
      [11.97, 57.705],
      [11.99, 57.704],
      [11.989, 57.696],
      [11.969, 57.697],
    ],
  } as never;
  const { href, legend } = request(site, {
    url: "https://maps.example.org/wms",
    layers: "soils",
    styles: "",
  });
  assert.ok(legend?.startsWith("/api/wms/legend?"));
  assert.equal(
    new URL(legend!, "http://h").search,
    new URL(href, "http://h").search,
  );
  assert.equal(
    request(site, {
      service: "arcgis",
      url: "https://a.org/arcgis/rest/services/P/MapServer",
      layers: "",
      styles: "",
    }).legend,
    null,
  );
});

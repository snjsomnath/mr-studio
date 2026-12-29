// A test layer for output.spec.cjs (#1042): one bright square through each way a layer can draw on
// the table, at a known spot, so the test can find each one where the projector calibration puts
// it. It writes what it drew to window.__outputMarkers: each marker's colour, its corners as
// [lon, lat], and where the flat map draws them (the unwarped place, which must stay empty); and
// the site's origin and corners, flat and as [lon, lat], to window.__outputSite. The last pointer
// sample it heard is in window.__outputPointer (#1231).

/** Each marker: its drawing path, its colour, and its centre in table metres from the top left. */
const MARKERS = [
  { path: 'shapes', colour: [255, 0, 0], at: [180, 160] },
  { path: 'drawing', colour: [0, 255, 0], at: [820, 160] },
  { path: 'canvas', colour: [0, 0, 255], at: [180, 440] },
  { path: 'sprites', colour: [255, 0, 255], at: [820, 440] },
  { path: 'strokes', colour: [255, 255, 0], at: [500, 300] },
];
/** Half a marker's side, in table metres. */
const HALF = 22;

const css = ([r, g, b]) => `rgb(${r}, ${g}, ${b})`;

export default {
  table(ctx) {
    const { width_m, height_m } = ctx.site.extent;
    const [tl, tr, br, bl] = ctx.site.corners;
    // Table metres to [lon, lat], across the extent's four corners.
    const lonLat = ([x, y]) => {
      const u = x / width_m;
      const v = y / height_m;
      const mix = (k) => (1 - v) * ((1 - u) * tl[k] + u * tr[k]) + v * ((1 - u) * bl[k] + u * br[k]);
      return [mix(0), mix(1)];
    };
    const square = ([x, y]) => [[x - HALF, y - HALF], [x + HALF, y - HALF], [x + HALF, y + HALF], [x - HALF, y + HALF]];
    const marker = (path) => MARKERS.find((m) => m.path === path);

    const shapes = ctx.map.addShapes('shapes');
    const ring = square(marker('shapes').at).map(lonLat);
    shapes.set([{ geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]]] }, colour: css(marker('shapes').colour) }]);

    const drawing = ctx.map.addDrawing('drawing', { resolution: 1024 });
    const [dx, dy] = marker('drawing').at;
    drawing.ctx.fillStyle = css(marker('drawing').colour);
    drawing.ctx.fillRect(dx - HALF, dy - HALF, HALF * 2, HALF * 2);
    drawing.commit();

    const canvas = ctx.map.addCanvas('canvas');
    let drawn = -1;
    const drawCanvas = () => {
      if (canvas.revision === drawn) return;
      drawn = canvas.revision;
      canvas.clear();
      const points = square(marker('canvas').at).map((p) => canvas.project(lonLat(p)));
      const g = canvas.context;
      g.fillStyle = css(marker('canvas').colour);
      g.beginPath();
      points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
      g.fill();
    };

    const picture = document.createElement('canvas');
    picture.width = picture.height = 16;
    const pg = picture.getContext('2d');
    pg.fillStyle = css(marker('sprites').colour);
    pg.fillRect(0, 0, 16, 16);
    const sprites = ctx.map.addSprites('sprites', [picture]);
    const [sx, sy] = marker('sprites').at;
    sprites.set(new Float32Array([sx, sy, HALF * 2, HALF * 2, 0, 0, 1]), 1);

    const strokes = ctx.map.addStrokes('strokes');
    const [kx, ky] = marker('strokes').at;
    strokes.set([{ points: [[kx - HALF, ky], [kx + HALF, ky]], colour: css(marker('strokes').colour), width: HALF * 2, alpha: 1 }]);

    const publish = () => {
      window.__outputMarkers = MARKERS.map((m) => {
        const corners = square(m.at).map(lonLat);
        return { path: m.path, colour: m.colour, at: m.at, half: HALF, corners, flat: corners.map((corner) => canvas.project(corner)) };
      });
      window.__outputSite = { origin: ctx.site.origin, corners: ctx.site.corners, flat: ctx.site.corners.map((corner) => canvas.project(corner)) };
    };
    ctx.onFrame(() => {
      drawCanvas();
      publish();
    });
    ctx.pointer.on((sample) => {
      window.__outputPointer = sample;
    });
    drawCanvas();
    publish();
    return {};
  },
};

// The sun path drawn on the table: the day's arc across the sky as seen from above,
// with the sun on it. The zenith is the table's centre and the horizon a circle around it,
// so the sun sits on the side of the table its light comes from.
//
// Everything is drawn through the layer's map handle, so it goes through the projector's
// calibration with the rest of the table (#1042): the arc and its hour marks on a drawing that
// changes only with the day, the wash of light from the sun's side on a small drawing of its own,
// and the sun itself as a sprite, which moves every frame while the day plays.
import { SPRITE_FLOATS, formatHour } from '@mrstudio/sdk';
import type { DrawingOverlay, MapHandle, SpriteOverlay } from '@mrstudio/sdk';

import type { SunDay, SunSample } from './look.ts';

/** Radius of the horizon in path units; the path is 200 units across the table's short side. */
const HORIZON = 90;
/** The sun's halo radius, in path units. */
const HALO = 11;
/** The wash is a soft gradient, so a small picture is enough. */
const WASH_PX = 256;

/** The sun's picture: a warm halo with a bright disc, drawn once. */
function sunPicture(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d')!;
  const k = 64 / HALO;
  g.translate(64, 64);
  const halo = g.createRadialGradient(0, 0, 0, 0, 0, HALO * k);
  halo.addColorStop(0, 'rgba(255, 247, 214, 0.95)');
  halo.addColorStop(0.25, 'rgba(255, 210, 122, 0.55)');
  halo.addColorStop(1, 'rgba(255, 154, 60, 0)');
  g.fillStyle = halo;
  g.beginPath();
  g.arc(0, 0, HALO * k, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.arc(0, 0, 1.9 * k, 0, Math.PI * 2);
  g.fillStyle = '#fffbe8';
  g.fill();
  g.lineWidth = 0.5 * k;
  g.strokeStyle = '#ff9a3c';
  g.stroke();
  return canvas;
}

export class SunPath {
  private readonly arc: DrawingOverlay;
  private readonly wash: DrawingOverlay;
  private readonly sun: SpriteOverlay;
  private readonly sprite = new Float32Array(SPRITE_FLOATS);
  private readonly up: number;
  /** Metres per path unit, and the table's centre in metres. */
  private readonly unit: number;
  private readonly centre: [number, number];
  private visible = true;
  private golden = false;
  private washKey = '';

  /** `up` is the compass bearing of the table's top edge. */
  constructor(map: MapHandle, up: number) {
    this.up = up;
    this.wash = map.addDrawing('sun-wash', { resolution: WASH_PX });
    this.arc = map.addDrawing('sun-path');
    this.sun = map.addSprites('sun', [sunPicture()]);
    this.unit = Math.min(this.arc.width, this.arc.height) / 200;
    this.centre = [this.arc.width / 2, this.arc.height / 2];
  }

  /** Where a sky position lands, in table metres. */
  private place(azimuth: number, altitude: number): [number, number] {
    const r = HORIZON * (1 - Math.max(0, altitude) / 90);
    const a = ((azimuth - this.up) * Math.PI) / 180;
    return [this.centre[0] + r * Math.sin(a) * this.unit, this.centre[1] - r * Math.cos(a) * this.unit];
  }

  setVisible(visible: boolean): void {
    if (visible === this.visible) return;
    this.visible = visible;
    this.arc.setOpacity(visible ? 1 : 0);
    this.sun.setOpacity(visible ? 1 : 0);
  }

  /** Draws the arc for a day, with a mark every three hours. */
  setDay(day: SunDay): void {
    const { ctx: g } = this.arc;
    const u = this.unit;
    this.arc.clear();
    const above = day.samples.filter((s) => s.altitude > 0);
    const trace = () => {
      g.beginPath();
      above.forEach((s, i) => {
        const [x, y] = this.place(s.azimuth, s.altitude);
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      });
    };
    g.save();
    g.lineCap = 'round';
    // A dark line under a bright dotted one, so the arc reads on sunlit ground and in shade alike.
    trace();
    g.strokeStyle = 'rgba(42, 22, 64, 0.4)';
    g.lineWidth = 1.1 * u;
    g.stroke();
    trace();
    g.strokeStyle = '#ffcf7a';
    g.lineWidth = 0.55 * u;
    g.setLineDash([0.1 * u, 1.7 * u]);
    g.stroke();
    g.setLineDash([]);
    g.font = `600 ${3.2 * u}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.lineJoin = 'round';
    for (const s of above) {
      if (Math.abs(s.hour / 3 - Math.round(s.hour / 3)) > 1e-6) continue;
      const [x, y] = this.place(s.azimuth, s.altitude);
      const [dx, dy] = [x - this.centre[0], y - this.centre[1]];
      const length = Math.hypot(dx, dy) || 1;
      const [lx, ly] = [x - (dx / length) * 5 * u, y - (dy / length) * 5 * u + 1.1 * u];
      g.strokeStyle = 'rgba(42, 22, 64, 0.75)';
      g.lineWidth = 0.8 * u;
      g.fillStyle = '#ffe9bd';
      g.beginPath();
      g.arc(x, y, 0.9 * u, 0, Math.PI * 2);
      g.stroke();
      g.fill();
      const label = formatHour(s.hour);
      g.strokeText(label, lx, ly);
      g.fillText(label, lx, ly);
    }
    g.restore();
    this.arc.commit();
  }

  /** Golden hour mode (#363): the light that spills in from the sun's side is stronger and warmer. */
  setGolden(golden: boolean): void {
    this.golden = golden;
  }

  /** Moves the sun, and lets its light spill in from that side of the table. */
  setSun(sun: SunSample): void {
    const upness = Math.min(1, Math.max(0, (sun.altitude + 2) / 6));
    const [x, y] = this.place(sun.azimuth, sun.altitude);
    const size = 2 * HALO * this.unit;
    this.sprite.set([x, y, size, size, 0, 0, upness]);
    this.sun.set(this.sprite, 1);
    // Strongest when the sun is low, when light really does rake across a place.
    const low = Math.min(1, Math.max(0, 1 - sun.altitude / 45));
    const strength = upness * (0.06 + 0.2 * low);
    // The wash covers the whole table, so it is drawn again only when it changes enough to see:
    // a play through the day moves the sun every frame (#302).
    const deg = Math.round((sun.azimuth - this.up) * 2) / 2;
    const alpha = (a: number) => Math.round(a * 200) / 200;
    // In the golden hour the wash reaches further in, rose at its far edge and ember gold on the sun's side.
    const sunk = Math.min(1, Math.max(0, (sun.altitude + 4) / 4));
    const gold = sunk * 0.5;
    const stops: [number, string][] = this.golden
      ? [[0.1, 'rgba(255,90,120,0)'], [0.5, `rgba(255,110,96,${alpha(gold * 0.35)})`], [1, `rgba(255,170,80,${alpha(gold)})`]]
      : [[0.35, 'rgba(255,170,90,0)'], [1, `rgba(255,186,110,${alpha(strength)})`]];
    const key = `${deg}|${stops.map(([at, colour]) => `${at}:${colour}`).join(',')}`;
    if (key === this.washKey) return;
    this.washKey = key;
    this.paintWash(deg, stops);
  }

  /** A CSS-style linear gradient at `deg` (0 runs towards the table's top) over the whole table. */
  private paintWash(deg: number, stops: [number, string][]): void {
    const { ctx: g, width, height } = this.wash;
    const a = (deg * Math.PI) / 180;
    const [dx, dy] = [Math.sin(a), -Math.cos(a)];
    const half = (Math.abs(width * dx) + Math.abs(height * dy)) / 2;
    const [cx, cy] = [width / 2, height / 2];
    const gradient = g.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half);
    for (const [at, colour] of stops) gradient.addColorStop(at, colour);
    this.wash.clear();
    g.fillStyle = gradient;
    g.fillRect(0, 0, width, height);
    this.wash.commit();
  }
}

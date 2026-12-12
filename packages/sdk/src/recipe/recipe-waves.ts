// The motions of phase 1.1 drawn for a recipe look (#980, #984): rays from points that bounce off
// the buildings, and sound by area around a listener. Kept apart from recipe.ts to keep it small.

import { clamp01, css } from '../blocks/scale.ts';
import type { Rgba } from '../blocks/scale.ts';
import type { Point } from '../blocks/geo.ts';
import type { Area, Spot } from '../blocks/sources.ts';
import type { View } from '../blocks/view.ts';
import type { ViewScene } from '../analysis/isovist.ts';
import { RAYS_DEFAULTS, castRays, drawRays } from '../analysis/propagation.ts';
import type { RayPath } from '../analysis/propagation.ts';
import { AMBIENCE_DEFAULTS, ambienceFile, areaShares, drawListening } from '../sound/area-sound.ts';
import type { PaintScale } from './recipe-scales.ts';
import type { LookMotion } from './recipe.ts';

type Props = Record<string, any>;

/**
 * Rays from a look's points (#980): cast once against the buildings, or from where the mouse or a
 * phone puts the source (`source: "pointer"`), cast again when it moves more than a metre.
 */
export function rayLook(spots: readonly Spot[], o: NonNullable<LookMotion['rays']>, scene: ViewScene, mm: number, paint: PaintScale): { draw(view: View, time: number, alpha: number): void } {
  const p = { ...RAYS_DEFAULTS, ...o };
  const targets = o.aim ?? [];
  const fromPoints = p.source !== 'pointer';
  let paths: RayPath[] = fromPoints ? spots.flatMap((s, i) => castRays(scene, s.point, p, targets, i)) : [];
  let castAt: Point | null = null;
  let since = 0;
  const colourOf = (path: RayPath) => paint.colour(spots[path.from]?.properties ?? {});
  return {
    draw(view, time, alpha) {
      if (!fromPoints) {
        const at = o.at?.() ?? spots[0]?.point ?? null;
        // Over a building the source stands on its roof (fromRoof).
        if (at && (!castAt || Math.hypot(at[0] - castAt[0], at[1] - castAt[1]) > 1)) {
          castAt = [at[0], at[1]];
          paths = castRays(scene, castAt, p, targets, 0);
          since = time;
        }
      }
      // A wave leaves the source at about 150 m a second on the table, then stays.
      drawRays(view, paths, colourOf, { width: Math.max(0.4, p.width_mm * mm * view.scale) / view.detail, alpha, speed: Math.max(0, p.speed_mm) * mm, time, reveal: (time - since) * Math.max(150, p.reach_m / 2) });
    },
  };
}

/**
 * Sound by area (#984) on an areas look: the shares of each category around the listener, a few
 * times a second, set the loops' levels; the listening circle shows them.
 */
export function ambienceLook(areas: readonly Area[], o: NonNullable<LookMotion['ambience']>, paint: PaintScale, table: LookMotion['table']): { draw(view: View, time: number, alpha: number): void } {
  const p = { ...AMBIENCE_DEFAULTS, ...o };
  const column = p.column ?? '';
  const sample = areas.find((a) => String((a.properties as Props | undefined)?.[column] ?? '') !== '');
  const colourOf = (value: string): Rgba => paint.colour(sample ? { ...(sample.properties as Props), [column]: value } : { [column]: value });
  let last = -1;
  let lastTime = 0;
  let parts: { value: string; share: number }[] = [];
  let at: Point | null = null;
  return {
    draw(view, time, alpha) {
      const centre: Point | null = p.listener === 'centre' && table ? [table.width / 2, table.height / 2] : (o.at?.() ?? null);
      if (centre && column && (time - last > 0.15 || !at || Math.hypot(centre[0] - at[0], centre[1] - at[1]) > 0.5)) {
        last = time;
        at = centre;
        const shares = areaShares(areas, column, centre, Math.max(5, p.radius_m));
        parts = [...shares].map(([value, share]) => ({ value, share })).sort((a, b) => b.share - a.share);
        o.mix?.(parts.map((x) => ({ label: x.value, share: Math.round(x.share * 100), colour: css(colourOf(x.value), 1) })));
      }
      const dt = Math.max(0, Math.min(0.25, time - lastTime));
      lastTime = time;
      if (o.stage) {
        const levels = new Map<string, number>();
        for (const x of parts) {
          const file = ambienceFile(p.sounds, x.value);
          if (file) levels.set(file, Math.min(1, (levels.get(file) ?? 0) + x.share * clamp01(p.volume) * alpha));
        }
        o.stage.update(levels, dt);
      }
      if (p.ring && at) drawListening(view, at, Math.max(5, p.radius_m), parts.map((x) => ({ share: x.share, colour: colourOf(x.value) })), alpha);
    },
  };
}

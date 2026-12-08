import { AmbientLoop, hearsSound, loops, soundFilePath, soundLevel } from '@mrstudio/sdk';
import type { MixNow, Sounding } from '@mrstudio/sdk';

/** A layer's sound as the player plays it: what it is, and how loud it should be now. */
export interface PlayerEntry extends Sounding {
  id: string;
}

/**
 * Plays every layer's looping sound on the table (docs/authoring-model.md, Sound): one loop per
 * layer whose Sound tab names a file, eased to the level `soundLevel` gives. A layer's drawing
 * stepping aside does not stop its sound: At rest sounds duck under an open layer and come back.
 * Point sounds (`motion`, `tap`) and built-ins are played by the layer that draws them.
 */
export class SoundPlayer {
  private loops = new Map<string, AmbientLoop>();

  /** Call once per frame with every layer that has a sound. */
  update(entries: readonly PlayerEntry[], now: MixNow, dt: number): void {
    const seen = new Set<string>();
    const audible = hearsSound();
    for (const entry of entries) {
      if (!loops(entry.sound)) continue;
      seen.add(entry.id);
      let loop = this.loops.get(entry.id);
      const level = soundLevel(entry, now);
      if (!loop) {
        if (level <= 0) continue;
        loop = new AmbientLoop({ audible });
        this.loops.set(entry.id, loop);
      }
      loop.audible = audible;
      loop.update(soundFilePath(entry.sound.play.file), level, Math.min(dt, 0.25));
    }
    for (const [id, loop] of this.loops) {
      if (seen.has(id)) continue;
      loop.stop();
      this.loops.delete(id);
    }
  }

  stop(): void {
    for (const loop of this.loops.values()) loop.stop();
    this.loops.clear();
  }
}

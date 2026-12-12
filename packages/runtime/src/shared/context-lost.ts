import { reportError } from './diagnostics.ts';

/** At most this many reloads in `WINDOW_MS`, so a graphics card that keeps failing does not loop. */
const MOST = 3;
const WINDOW_MS = 10 * 60 * 1000;
const KEY = 'mrs-context-lost';

/**
 * When the graphics card drops this window's drawing (#1136), the map and the 3D model go blank
 * and stay so: the browser starts a new graphics process, but a lost WebGL context is not
 * restored by itself. Seen on the studio PC part way through a slideshow of map slides: the table
 * went white while the host and the controller carried on. The window loads itself again a
 * moment later; the host keeps what is showing, so the table comes back where it was.
 */
export function reloadOnLostContext(reload: () => void = () => location.reload()): void {
  let pending = false;
  window.addEventListener(
    'webglcontextlost',
    (event) => {
      if (pending) return;
      const now = Date.now();
      const recent = (JSON.parse(sessionStorage.getItem(KEY) ?? '[]') as number[]).filter((t) => now - t < WINDOW_MS);
      if (recent.length >= MOST) {
        reportError(new Error('the graphics card dropped this window again; not reloading, as it did so several times in a few minutes'));
        return;
      }
      pending = true;
      sessionStorage.setItem(KEY, JSON.stringify([...recent, now]));
      const what = (event.target as HTMLElement | null)?.className || 'a canvas';
      reportError(new Error(`the graphics card dropped this window's drawing (${what}); loading it again`));
      window.setTimeout(reload, 1000);
    },
    // The event does not bubble, so it is heard on its way down.
    true,
  );
}

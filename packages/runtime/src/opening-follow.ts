import type { Connection } from '@mrstudio/sdk';

import { CURTAIN_MS, CURTAIN_SEEN_MS, openingMoments } from './opening-time.ts';
import type { Store } from './store.ts';

/**
 * The other screens in step with the table's opening (#775). The controller's layer buttons
 * go out with the table's curtain and fade in, top to bottom, as the table reveals its place;
 * a joined phone pulses once with a warm light at that moment, as the table's own wave of light
 * runs out. They follow the table's timing (opening-time.ts); nothing is sent for it. A touch
 * on the controller brings its buttons back at once.
 */

/** How long a button takes to come in, and how far apart the buttons start. */
const BUTTON_MS = 650;
const BUTTON_GAP_MS = 70;
/** How long the phone's pulse lasts. */
const PULSE_MS = 1600;

const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** The layer buttons down the controller's rails, top to bottom, both sides together. */
function controllerButtons(): HTMLElement[] {
  const all = [...document.querySelectorAll<HTMLElement>('.controller .cards > *, .controller .action-button, .controller .rail-group')];
  return all.map((element) => ({ element, top: element.getBoundingClientRect().top })).sort((a, b) => a.top - b.top).map(({ element }) => element);
}

/** Starts following the table's openings on the controller screen. `first` plays the opening that starts with the page, as it does when Present starts. */
export function controllerFollows(store: Store, connection: Connection, first: boolean): void {
  let animations: Animation[] = [];
  let curtainAt = -Infinity;
  const clear = () => {
    for (const animation of animations) animation.finish();
    animations = [];
  };
  // Out with the curtain: the buttons fade away over what is left of it.
  const out = (ms: number) => {
    clear();
    if (ms <= 0) return;
    animations = controllerButtons().map((element) => element.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: 'ease-in', fill: 'forwards' }));
  };
  // In with the reveal, `wait` ms from now.
  const back = (wait: number) => {
    for (const animation of animations) animation.cancel();
    const { reveal } = openingMoments(store.state.site.table, calm());
    animations = controllerButtons().map((element, i) =>
      element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: BUTTON_MS, delay: wait + reveal + i * BUTTON_GAP_MS, easing: 'ease-out', fill: 'backwards' }),
    );
  };
  connection.on('table.curtain', (p: { ms?: number } | undefined) => {
    curtainAt = performance.now();
    out(typeof p?.ms === 'number' ? p.ms : CURTAIN_MS);
  });
  connection.on('table.intro', () => {
    // The table closes its own curtain first unless the host just closed it.
    const since = performance.now() - curtainAt;
    const lead = since < CURTAIN_SEEN_MS ? 0 : CURTAIN_MS;
    if (lead) out(lead);
    back(lead);
  });
  // A visitor reaching for the controller sees every button.
  window.addEventListener('pointerdown', clear, { capture: true, passive: true });
  if (first) requestAnimationFrame(() => back(0));
}

/** A joined phone pulses once with the table's reveal after a Reset or the idle reset. */
export function phoneFollows(store: Store, connection: Connection): void {
  let curtainAt = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  connection.on('table.curtain', () => (curtainAt = performance.now()));
  connection.on('table.intro', () => {
    const lead = performance.now() - curtainAt < CURTAIN_SEEN_MS ? 0 : CURTAIN_MS;
    clearTimeout(timer);
    timer = setTimeout(pulse, lead + openingMoments(store.state.site.table, calm()).reveal);
  });
}

function pulse(): void {
  const glow = document.createElement('div');
  glow.className = 'opening-pulse';
  glow.setAttribute('aria-hidden', 'true');
  Object.assign(glow.style, {
    position: 'fixed',
    inset: '0',
    zIndex: '1000',
    pointerEvents: 'none',
    background: 'radial-gradient(circle at 50% 55%, rgb(255 236 200 / 0.55), rgb(255 214 150 / 0.18) 45%, rgb(255 214 150 / 0) 75%)',
    opacity: '0',
  });
  document.body.append(glow);
  const animation = glow.animate([{ opacity: 0 }, { opacity: 1, offset: 0.3 }, { opacity: 0 }], { duration: PULSE_MS, easing: 'ease-in-out' });
  const done = () => glow.remove();
  animation.onfinish = done;
  animation.oncancel = done;
}

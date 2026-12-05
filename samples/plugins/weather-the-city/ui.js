// What the controller and phones show of the game (#948): plain DOM in the theme's own colours.
// The numbers live here, never on the table.
import { CARDS, EVENTS } from './rules.js';

export const PHASES = {
  preparing: 'Getting the city ready',
  lobby: 'Waiting for players',
  intro: 'Here we go',
  forecast: 'Next year’s forecast',
  plan: 'Plan: play your cards',
  hit: 'Here it comes',
  payoff: 'The year’s results',
  finale: 'Game over',
  over: 'Game over',
};

export const WHY = {
  outside: 'That spot is outside your district.',
  coins: 'Not enough coins for that card.',
  'no-building': 'Solar and renovation go on one of your buildings: tap a building.',
  'done-already': 'That building already has it.',
  'not-now': 'Cards are played while the clock runs.',
  'not-playing': 'You are watching this game.',
  unknown: 'Pick a card first.',
};

export function h(tag, style, ...children) {
  const node = document.createElement(tag);
  if (style) node.style.cssText = style;
  for (const child of children) if (child !== null && child !== undefined && child !== false) node.append(child);
  return node;
}

/** Seconds left in the current part, from what the table shared and when it arrived here. */
export function secondsLeft(game, receivedAt) {
  if (!game || game.endsIn == null) return null;
  return Math.max(0, Math.ceil(game.endsIn - (Date.now() - receivedAt) / 1000));
}

export function nameOf(p) {
  if (p.name) return p.name;
  if (p.avatar) return p.avatar.charAt(0).toUpperCase() + p.avatar.slice(1);
  return `Player ${p.slot}`;
}

export function eventsText(events) {
  return events.map((e) => `${EVENTS[e]?.icon ?? ''} ${EVENTS[e]?.label ?? e}`).join(' + ');
}

/** The cards that answer these events. */
export function answers(events) {
  return Object.entries(CARDS)
    .filter(([, card]) => card.helps.some((e) => events.includes(e)))
    .map(([kind]) => kind);
}

/** A bar from 0 to 100 in `colour`. */
export function bar(value, colour, height = '0.55em') {
  const outer = h('div', `height:${height};border-radius:999px;background:color-mix(in srgb, var(--text, #222) 12%, transparent);overflow:hidden;flex:1`);
  outer.append(h('div', `height:100%;width:${Math.max(0, Math.min(100, value))}%;background:${colour};border-radius:999px;transition:width .6s ease`));
  return outer;
}

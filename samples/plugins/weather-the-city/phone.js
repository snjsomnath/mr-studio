// Weather the city on a player's phone (#948, through the phone panel of #947): your coins and
// health, the forecast, what the cards do and the clock. The cards themselves are the layer's
// tools on the map below: pick one, tap your district.
import { CARDS } from './rules.js';
import { PHASES, WHY, answers, bar, eventsText, h, nameOf, secondsLeft } from './ui.js';

export function phonePanel(ctx, el) {
  el.style.cssText = 'display:flex;flex-direction:column;gap:12px;padding:14px;margin-bottom:12px;border-radius:16px;background:var(--card, #fff);border:1px solid var(--line, #ddd);color:var(--text, #111);font-size:16px';
  let received = Date.now();
  let lastSent = null;

  const draw = () => {
    const game = ctx.shared.game;
    if (game?.sentAt !== lastSent) {
      lastSent = game?.sentAt;
      received = Date.now();
    }
    el.replaceChildren();
    if (!game) {
      el.append(h('p', 'margin:0', 'Turn the game on to play.'));
      return;
    }
    const me = ctx.me;
    const mine = me ? game.players.find((p) => p.slot === me.slot) : null;
    const left = secondsLeft(game, received);
    const year = game.round >= 0 && game.rounds ? `Year ${Math.min(game.round + 1, game.rounds)}/${game.rounds} · ` : '';
    el.append(
      h(
        'div',
        'display:flex;align-items:baseline;gap:8px',
        h('strong', 'font-size:18px', `${year}${PHASES[game.phase] ?? ''}`),
        left !== null && game.phase !== 'over' ? h('span', 'margin-left:auto;font-size:22px;font-variant-numeric:tabular-nums;color:var(--accent, #06c)', `${left}s`) : null,
      ),
    );

    if (game.phase === 'lobby' || game.phase === 'preparing') {
      if (game.phase === 'preparing') el.append(h('p', 'margin:0', 'The table is working out where water gathers and where the sun is hottest. One moment…'));
      else if (mine) {
        el.append(
          h('p', 'margin:0;display:flex;gap:8px;align-items:center', h('span', `width:18px;height:18px;border-radius:50%;background:${mine.colour}`), `You’re in! Your district will glow in your colour.`),
          h('p', 'margin:0;color:var(--muted, #666)', `${game.players.length} of ${game.most ?? 4} players. ${left ? `Starts by itself in ${left}s.` : ''}`),
        );
        el.append(h('p', 'margin:0;color:var(--muted, #666)', 'Everyone in? Press Start a game under the map.'));
      } else if (game.players.length >= (game.most ?? 4)) {
        el.append(h('p', 'margin:0', 'The game is full. Watch the table, and join the next one!'));
      } else {
        el.append(
          h('p', 'margin:0;font-size:20px;font-weight:600', 'Tap anywhere on the map below to join.'),
          h('p', 'margin:0;color:var(--muted, #666)', 'Keep your district healthy through six years of weather. Spend coins on trees, rain gardens, solar and renovation before each year lands.'),
        );
      }
      return;
    }

    if (!mine) {
      el.append(h('p', 'margin:0;color:var(--muted, #666)', 'You are watching this game. Join the next one when it ends.'));
    } else {
      el.append(
        h(
          'div',
          'display:flex;align-items:center;gap:10px',
          h('span', `width:16px;height:16px;border-radius:50%;background:${mine.colour};flex:none`),
          h('span', 'font-weight:600', nameOf(mine)),
          h('span', 'margin-left:auto;font-size:20px;font-variant-numeric:tabular-nums', `💰 ${mine.coins}`),
        ),
        h('div', 'display:flex;align-items:center;gap:8px', h('span', 'font-variant-numeric:tabular-nums;width:56px', `❤️ ${mine.health}`), bar(mine.health, mine.colour)),
      );
    }

    if (game.forecast && game.phase !== 'finale' && game.phase !== 'over') {
      const helps = answers(game.forecast.events);
      el.append(
        h(
          'div',
          'padding:10px 12px;border-radius:12px;background:color-mix(in srgb, var(--accent, #06c) 10%, transparent)',
          h('div', 'font-size:18px;font-weight:600', eventsText(game.forecast.events)),
          h('div', 'color:var(--muted, #555);margin-top:4px', `Helps: ${helps.map((k) => `${CARDS[k].icon} ${CARDS[k].label}`).join(', ')}`),
        ),
      );
    }

    if (mine && (game.phase === 'plan' || game.phase === 'forecast')) {
      const cards = h('div', 'display:grid;grid-template-columns:1fr 1fr;gap:6px');
      for (const [kind, card] of Object.entries(CARDS)) {
        const afford = mine.coins >= card.cost;
        cards.append(h('div', `padding:8px;border-radius:10px;border:1px solid var(--line, #ddd);opacity:${afford ? 1 : 0.45}`, h('div', 'font-weight:600', `${card.icon} ${card.label}`), h('div', 'color:var(--muted, #666);font-size:14px', `💰 ${card.cost}`)));
      }
      el.append(cards, h('p', 'margin:0;color:var(--muted, #666);font-size:14px', game.phase === 'plan' ? 'Pick a card under the map, then tap a spot in your district.' : 'Get ready: the clock starts in a moment.'));
    }

    const said = mine?.said;
    if (said?.kind === 'refused') el.append(h('p', 'margin:0;color:#c0392b', WHY[said.why] ?? 'That did not work.'));
    else if (said?.kind === 'played' && game.phase === 'plan') el.append(h('p', 'margin:0;color:#1e8449', `${CARDS[said.card]?.icon ?? ''} ${CARDS[said.card]?.label ?? ''} placed.`));
    else if (said?.kind === 'result' && (game.phase === 'payoff' || game.phase === 'hit')) {
      const sign = (v) => (v > 0 ? `+${v}` : `${v}`);
      el.append(h('p', 'margin:0;font-size:18px', `This year: ❤️ ${sign(Math.round(said.health))}   💰 ${sign(said.coins)}`));
    }

    if ((game.phase === 'finale' || game.phase === 'over') && mine) {
      const place = (game.ranking ?? []).indexOf(mine.slot) + 1;
      el.append(h('p', 'margin:0;font-size:22px;font-weight:700', place === 1 ? '🏆 You won!' : `You came ${place}${place === 2 ? 'nd' : place === 3 ? 'rd' : 'th'}.`));
    }
  };
  draw();
  const timer = setInterval(draw, 500);
  ctx.onCleanup(() => clearInterval(timer));
  return { update: draw };
}

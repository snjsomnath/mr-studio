// Weather the city on the controller (#948): the scoreboard, the forecast and the clock, as the
// layer's hero. Start and End are the layer's own buttons beside it.
import { CARDS } from './rules.js';
import { PHASES, answers, bar, eventsText, h, nameOf, secondsLeft } from './ui.js';

export function board(ctx, el) {
  el.style.cssText = 'display:flex;flex-direction:column;gap:calc(var(--mrs-u, 8px) * 1.5);padding:calc(var(--mrs-u, 8px) * 2);color:var(--text, inherit);font-size:calc(var(--mrs-u, 8px) * 2.2);height:calc(clamp(16rem, 40vh, 30rem) * var(--mrs-hero-scale, 1));box-sizing:border-box;overflow:hidden';
  let received = Date.now();
  let lastSent = null;

  const draw = () => {
    const game = ctx.shared.game;
    if (game?.sentAt !== lastSent) {
      lastSent = game?.sentAt;
      received = Date.now();
    }
    el.replaceChildren();
    if (!game) return;
    const left = secondsLeft(game, received);
    const year = game.round >= 0 && game.rounds ? `Year ${Math.min(game.round + 1, game.rounds)} of ${game.rounds} · ` : '';
    el.append(
      h(
        'div',
        'display:flex;align-items:baseline;gap:1em',
        h('strong', 'font-size:1.4em', `${year}${PHASES[game.phase] ?? ''}`),
        left !== null && game.phase !== 'over' ? h('span', 'margin-left:auto;font-variant-numeric:tabular-nums;font-size:1.6em;color:var(--accent, inherit)', `${left}s`) : null,
      ),
    );
    if (game.forecast && game.phase !== 'finale') {
      const help = answers(game.forecast.events).map((k) => `${CARDS[k].icon} ${CARDS[k].label}`).join(', ');
      el.append(
        h(
          'div',
          'padding:.6em .8em;border-radius:.6em;background:var(--card, rgba(127,127,127,.12));border:1px solid var(--line, rgba(127,127,127,.3))',
          h('div', 'font-size:1.3em', eventsText(game.forecast.events)),
          h('div', 'color:var(--muted, inherit);margin-top:.2em', `Helps: ${help}`),
        ),
      );
    }
    if (game.phase === 'lobby' || game.phase === 'preparing') {
      el.append(
        h('p', 'margin:0;color:var(--muted, inherit)', game.phase === 'preparing' ? 'Working out where water gathers and where the sun is hottest on this table…' : 'Scan the QR code, open Weather the city on your phone and tap the map to join. Up to four players.'),
      );
    }
    const ranking = game.ranking ?? game.players.map((p) => p.slot);
    const rows = h('div', 'display:flex;flex-direction:column;gap:.5em');
    for (const slot of ranking) {
      const p = game.players.find((q) => q.slot === slot);
      if (!p) continue;
      const first = (game.phase === 'finale' || game.phase === 'over') && slot === ranking[0];
      rows.append(
        h(
          'div',
          'display:flex;align-items:center;gap:.7em',
          h('span', `width:1.1em;height:1.1em;border-radius:50%;background:${p.colour};flex:none`),
          h('span', 'width:7.5em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap', `${first ? '🏆 ' : ''}${nameOf(p)}`),
          bar(p.health, p.colour, '0.8em'),
          h('span', 'width:3em;text-align:right;font-variant-numeric:tabular-nums', `❤️ ${p.health}`),
          h('span', 'width:3.6em;text-align:right;font-variant-numeric:tabular-nums', `💰 ${p.coins}`),
        ),
      );
    }
    el.append(rows);
    if (ctx.shared.note) el.append(h('p', 'margin:0;color:var(--muted, inherit)', ctx.shared.note));
  };
  draw();
  const timer = setInterval(draw, 500);
  ctx.onCleanup(() => clearInterval(timer));
  return { update: draw };
}

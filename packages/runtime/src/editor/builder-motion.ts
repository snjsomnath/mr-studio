/** The Motion tab of a layer drawn by blocks (#542, from builder.ts): how marks move, sound and gather on the table. */
import { EVENT_PERIODS, EVENT_TIME_DEFAULTS, LISTEN_KEY, SHARED_KNOBS, MOTIONS_FOR, MOTION_DEFAULTS, profileColumns, timeColumns, seriesColumns, EVENT_EFFECT_IDS, PLACE_DATA_HELP, PLACE_MOTIONS, eventEffectFor, placeMotion, soundColumns, soundPath } from '@mrstudio/sdk';
import type { GeometryKind, RecipeBlock } from '@mrstudio/sdk';
import { el } from '../controls.ts';
import { icon } from './icons.ts';
import { KIND_ICON, KIND_LABEL, button, field, segmented, slider, toggle, vectorDatasets } from './builder.ts';
import type { BuilderContext } from './builder.ts';

/** Draws the tab for the builder in `b`. */
export function buildMotionTab(b: BuilderContext): HTMLElement[] {
  const { host, id, recipe, save, shapes } = b;
  // -- Motion
  const MOTION_LABEL: Record<string, [string, string]> = {
    pulse: ['Pulse', 'Rings travel out from each point, or an outline swells and fades. Slow, never a blink.'],
    'draw-in': ['Draw in', 'Lines draw themselves in when the layer opens, one after another, with a bright tip.'],
    flow: ['Flow', 'Dashes travel along each line, in the direction it was drawn.'],
    particles: ['Particles', 'Lights travel along every line: traffic, flows, energy on its way.'],
    attract: ['Attract a crowd', 'Particles gather from all around and are pulled into each point. For pull and attention, not for people.'],
    gravity: ['Crowd on the streets', 'People walk to each point along the street network, more to the places that pull harder.'],
    timeline: ['Through time', 'Plays the layer through time: features appear when their date comes, or their values change from one year to the next.'],
    sound: ['Sound', 'Points with a sound file (WAV, MP3, OGG) send out rings as they sound, like the bird-sounds demo. The table plays the sound.'],
    network: ['Network of flows', 'The points are nodes joined by links: flows run along them, as wide and quick as a time series says, rings show which nodes give and take, and gauges fill. Energy, heat, water or people.'],
    rays: ['Cast rays', 'Rays leave each point and bounce off the buildings, fainter at each bounce, with lights travelling along them: how a radio signal, a sound or light reaches a place.'],
    ambience: ['Sound by area', 'A sound for each kind of area (park, road, water), blended by how much of each is around the listener: move the mouse or a finger and hear the place change.'],
    reveal: ['One category at a time', 'Next brings out the categories one at a time, in the legend\'s order (energy classes A to G), with the rest faint until their turn. Colour the look by a category first.'],
    place: ['Place motion', 'Twenty-two ways to bring places alive, from ripples and orbiters to gravity wells that bend the streets, plus six event effects that follow when each event is on. Pick one, then tune it.'],
  };
  /** The rows of sound by area (#984): the column, a sound per value, the listener and the circle. */
  const ambienceRows = (look: RecipeBlock, p: Record<string, any>, set: (key: string, value: unknown) => void, redraw: () => void): HTMLElement[] => {
    const rows: HTMLElement[] = [];
    const column = el('select');
    column.setAttribute('aria-label', 'Sound by');
    const per = el('div', 'lb-sub');
    let values: string[] = [];
    const fill = async () => {
      const sounds = ((await fetch('/api/data/sounds').then((r) => r.json()).catch(() => ({ sounds: [] }))) as { sounds: string[] }).sounds ?? [];
      const names = sounds.map((path) => path.replace(/^data\/sounds\//, ''));
      per.replaceChildren(
        ...values.slice(0, 12).map((value) => {
          const pick = el('select');
          pick.setAttribute('aria-label', `Sound for ${value}`);
          pick.append(Object.assign(el('option'), { value: '', textContent: 'Silent' }));
          for (const n of names) pick.append(Object.assign(el('option'), { value: n, textContent: n, selected: n === p.sounds?.[value] }));
          pick.addEventListener('change', () => {
            const next = { ...(p.sounds ?? {}) };
            if (pick.value) next[value] = pick.value;
            else delete next[value];
            set('sounds', next);
          });
          return field(value, pick);
        }),
        el('p', 'lb-hint', names.length ? 'Add more with "Add sounds" in the Sound motion of a points layer, or Insert › Sound.' : 'This table has no sounds yet: add MP3 or WAV files first.'),
      );
    };
    void shapes(look).then((s) => {
      const rowsOf = (s?.areas ?? []).map((x) => (x.properties ?? {}) as Record<string, unknown>);
      const columns = profileColumns(rowsOf).filter((c) => c.kind === 'category');
      if (!p.column) p.column = columns[0]?.name ?? null;
      column.replaceChildren(...columns.map((c) => Object.assign(el('option'), { value: c.name, textContent: c.name, selected: c.name === p.column })));
      values = [...new Set(rowsOf.map((r) => String(r[p.column] ?? '')).filter(Boolean))];
      void fill();
    });
    column.addEventListener('change', () => {
      set('column', column.value);
      set('sounds', {});
      redraw();
    });
    rows.push(field('Sound by', column), per);
    rows.push(field('Hears around', slider(p.radius_m ?? 60, 10, 300, 5, ' m', (v) => set('radius_m', v))));
    rows.push(field('Volume', slider(Math.round((p.volume ?? 0.8) * 100), 0, 100, 5, ' %', (v) => set('volume', v / 100))));
    rows.push(field('Listener', segmented([['pointer', 'The pointer'], ['centre', 'The middle']] as const, p.listener === 'centre' ? 'centre' : 'pointer', (v) => set('listener', v), 'Listener')));
    rows.push(field('Listening circle', toggle(p.ring ?? true, (v) => set('ring', v), 'Listening circle')));
    return rows;
  };
  /** The rows of a sound motion (#150): where the sounds come from, how they play and the rings. */
  const soundRows = (look: RecipeBlock, p: Record<string, any>, set: (key: string, value: unknown) => void, redraw: () => void): HTMLElement[] => {
    const rows: HTMLElement[] = [];
    const source = el('select');
    source.setAttribute('aria-label', 'Sound from');
    const file = el('select');
    file.setAttribute('aria-label', 'Sound file');
    const status = el('p', 'lb-hint');
    const fileRow = field('Sound', file);
    const showFile = () => (fileRow.style.display = p.column ? 'none' : '');
    showFile();
    let rowsOf: Record<string, unknown>[] = [];
    const describe = (sounds: string[]) => {
      const have = new Set(sounds);
      const wanted = rowsOf.map((r) => soundPath(r, { column: p.column ?? null, file: p.file ?? null }));
      const named = wanted.filter(Boolean).length;
      const found = wanted.filter((w) => w && have.has(w)).length;
      status.textContent = named === 0 ? 'No point names a sound yet.' : found === named ? `${found} of ${rowsOf.length} points have a sound.` : `${named - found} of ${named} sounds are not in this table yet. Add them with "Add sounds".`;
    };
    const fill = async () => {
      const sounds = ((await fetch('/api/data/sounds').then((r) => r.json()).catch(() => ({ sounds: [] }))) as { sounds: string[] }).sounds ?? [];
      file.replaceChildren(...sounds.map((path) => Object.assign(el('option'), { value: path.replace(/^data\/sounds\//, ''), textContent: path.replace(/^data\/sounds\//, ''), selected: path.endsWith(`/${p.file}`) })));
      if (!p.column && !p.file && sounds[0]) set('file', sounds[0].replace(/^data\/sounds\//, ''));
      describe(sounds);
    };
    void shapes(look).then((s) => {
      rowsOf = (s?.spots ?? []).map((x) => (x.properties ?? {}) as Record<string, unknown>);
      const columns = soundColumns(rowsOf);
      if (p.column === undefined) p.column = columns[0] ?? null;
      source.replaceChildren(
        ...columns.map((c) => Object.assign(el('option'), { value: c, textContent: `Column: ${c}`, selected: c === p.column })),
        Object.assign(el('option'), { value: '', textContent: 'One sound for every point', selected: !p.column }),
      );
      showFile();
      void fill();
    });
    source.addEventListener('change', () => {
      set('column', source.value || null);
      showFile();
      void fill();
    });
    file.addEventListener('change', () => set('file', file.value || null));
    const add = button('action', 'Add sounds', 'plus');
    add.title = 'WAV, MP3, OGG or M4A files, kept in this table as they are';
    const picker = Object.assign(el('input'), { type: 'file', multiple: true, accept: 'audio/*,.wav,.mp3,.ogg,.m4a', hidden: true });
    add.addEventListener('click', () => picker.click());
    picker.addEventListener('change', async () => {
      for (const f of picker.files ?? []) {
        const response = await fetch(`/api/data/sounds?name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f });
        if (!response.ok) status.textContent = `${f.name}: ${((await response.json().catch(() => ({}))) as { error?: string }).error ?? response.status}`;
      }
      picker.value = '';
      await fill();
      // The table loads the new files on its next restyle.
      set('column', p.column ?? null);
    });
    rows.push(field('Sound from', source), fileRow, field('', add, picker), status);
    rows.push(field('Plays', segmented([['chorus', 'A few at a time'], ['loop', 'All, looping'], ['tap', 'When tapped']] as const, p.trigger === 'loop' || p.trigger === 'tap' ? p.trigger : 'chorus', (v) => {
      set('trigger', v);
      redraw();
    }, 'Plays')));
    if (p.trigger !== 'loop' && p.trigger !== 'tap') {
      rows.push(field('At once', slider(p.voices ?? 3, 1, 8, 1, '', (v) => set('voices', v))));
      rows.push(field('Quiet between', slider(p.gap_s ?? 1.5, 0, 10, 0.5, ' s', (v) => set('gap_s', v))));
    }
    rows.push(field('Volume', slider(Math.round((p.volume ?? 0.8) * 100), 0, 100, 5, ' %', (v) => set('volume', v / 100))));
    rows.push(field('Ring reach', slider(p.reach_mm ?? 45, 10, 150, 5, ' mm', (v) => set('reach_mm', v))));
    rows.push(field('Ring width', slider(p.width_mm ?? 2, 0.4, 5, 0.1, ' mm', (v) => set('width_mm', v))));
    rows.push(field('Rings on', segmented([['0.2', 'Strong calls'], ['0.5', 'Calls'], ['0.85', 'Every note']] as const, (p.sensitivity ?? 0.5) < 0.35 ? '0.2' : (p.sensitivity ?? 0.5) > 0.7 ? '0.85' : '0.5', (v) => set('sensitivity', Number(v)), 'Rings on')));
    rows.push(field('Waveform', toggle(p.waveform !== false, (on) => {
      set('waveform', on);
      redraw();
    }, 'Waveform')));
    if (p.waveform !== false) rows.push(field('Waveform swing', slider(p.wave_mm ?? 10, 1, 30, 0.5, ' mm', (v) => set('wave_mm', v))));
    let listening = false;
    try {
      listening = localStorage.getItem(LISTEN_KEY) === '1';
    } catch {
      // No storage: the editor stays quiet.
    }
    rows.push(field('Listen here', toggle(listening, (on) => {
      try {
        localStorage.setItem(LISTEN_KEY, on ? '1' : '0');
      } catch {
        // Nothing to remember it in.
      }
    }, 'Listen here')), el('p', 'lb-hint', 'The table plays the sounds. Turn this on to hear them in the editor too; the first click on the page lets the browser play sound.'));
    return rows;
  };

  /** Each kind its own (#830): which column names the kind, then an effect per kind found in the data. */
  const effectRows = (p: Record<string, any>, set: (key: string, value: unknown) => void, look: RecipeBlock): HTMLElement[] => {
    const by = el('select');
    by.setAttribute('aria-label', 'Kind from');
    const list = el('div', 'lb-effects');
    const effects = () => ({ ...(p.effects && typeof p.effects === 'object' ? p.effects : {}) }) as Record<string, string>;
    void shapes(look).then((s) => {
      const rowsOf = (s?.spots ?? []).map((x) => (x.properties ?? {}) as Record<string, unknown>);
      const columns = Object.keys(rowsOf[0] ?? {}).filter((c) => rowsOf.some((r) => typeof r[c] === 'string') && new Set(rowsOf.map((r) => r[c])).size <= 24);
      const column = typeof p.effects_by === 'string' && columns.includes(p.effects_by) ? p.effects_by : columns.find((c) => c === 'group') ?? columns.find((c) => c === 'category') ?? columns[0] ?? '';
      by.replaceChildren(...columns.map((c) => Object.assign(el('option'), { value: c, textContent: c, selected: c === column })));
      const fillKinds = (col: string) => {
        const kinds = [...new Set(rowsOf.map((r) => r[col]).filter((v): v is string => typeof v === 'string' && v !== ''))].sort();
        list.replaceChildren(
          ...kinds.map((kind) => {
            const pick = el('select');
            pick.setAttribute('aria-label', `Effect for ${kind}`);
            const chosen = effects()[kind];
            const auto = eventEffectFor(kind);
            for (const eid of EVENT_EFFECT_IDS) pick.append(Object.assign(el('option'), { value: eid, textContent: placeMotion(eid)!.label + (eid === auto ? ' (suggested)' : ''), selected: eid === (chosen ?? auto) }));
            pick.addEventListener('change', () => set('effects', { ...effects(), [kind]: pick.value }));
            return field(kind, pick);
          }),
        );
        if (!kinds.length) list.append(el('p', 'lb-hint', 'No kinds in this column: every point gets festoon lights.'));
      };
      fillKinds(column);
      by.onchange = () => {
        set('effects_by', by.value);
        fillKinds(by.value);
      };
    });
    return [field('Kind from', by), el('p', 'lb-hint', 'Each kind gets the effect picked here. The suggestion comes from the kind’s name.'), list];
  };

  /** The rows of a place motion (#160-163): which motion, its files, ? help and its knobs. */
  const placeRows = (p: Record<string, any>, set: (key: string, value: unknown) => void, redraw: () => void, dataset?: string, look?: RecipeBlock): HTMLElement[] => {
    const rows: HTMLElement[] = [];
    const def = placeMotion(p.motion) ?? PLACE_MOTIONS[0]!;
    const pick = el('select');
    pick.setAttribute('aria-label', 'Place motion');
    for (const group of [...new Set(PLACE_MOTIONS.map((m) => m.group))]) {
      const og = Object.assign(el('optgroup'), { label: group });
      for (const m of PLACE_MOTIONS.filter((m) => m.group === group)) og.append(Object.assign(el('option'), { value: m.id, textContent: m.label, selected: m.id === def.id }));
      pick.append(og);
    }
    pick.addEventListener('change', () => {
      // A new motion starts from its own defaults; the shared speed and glow carry over.
      for (const knob of def.knobs) delete p[knob.key];
      set('motion', pick.value);
      redraw();
    });
    const help = button('lb-help-btn', '', 'info');
    help.title = 'How to set up the data for this motion';
    help.setAttribute('aria-label', help.title);
    const panel = el('div', 'lb-place-help');
    panel.hidden = true;
    help.addEventListener('click', () => {
      panel.hidden = !panel.hidden;
      help.classList.toggle('on', !panel.hidden);
    });
    const kind = PLACE_DATA_HELP[def.data];
    panel.append(
      el('strong', undefined, kind.file),
      el('p', undefined, kind.what),
      el('pre', undefined, kind.example),
      el('p', undefined, `Columns it reads: ${def.columns.join(', ')}.`),
      ...(def.extra ? [el('p', undefined, def.extra)] : []),
    );
    rows.push(field('Motion', pick, help), el('p', 'lb-hint', def.about), panel);

    // Its other files.
    const datasets = vectorDatasets(host.store);
    const choose = (label: string, key: string, list: { name: string }[], none: string | null, preferred: string[]) => {
      const select = el('select');
      if (none) select.append(Object.assign(el('option'), { value: '', textContent: none }));
      if (p[key] === undefined || (p[key] && !list.some((d) => d.name === p[key]))) p[key] = preferred.find((n) => list.some((d) => d.name === n)) ?? (none ? null : list[0]?.name ?? null);
      for (const d of list) select.append(Object.assign(el('option'), { value: d.name, textContent: d.name, selected: d.name === p[key] }));
      select.addEventListener('change', () => set(key, select.value || null));
      rows.push(field(label, select));
    };
    const csvs = datasets.filter((d) => /\.csv$/i.test(d.path));
    // Tables named after the places come first: test places bring `test-places-activity` and the like (#308).
    const own = (table: string) => (dataset ? [`${dataset}-${table}`, `${dataset}_${table}`] : []);
    if (def.uses?.includes('streets')) choose('Streets', 'streets', datasets, null, ['streets', 'walkways']);
    if (def.uses?.includes('buildings')) choose('Buildings', 'buildings', datasets, null, ['buildings', 'buildings_2d']);
    if (def.data === 'targets' || def.data === 'raster' || def.data === 'links') choose(def.data === 'links' ? 'Stars' : 'Targets', 'targets', datasets, 'None', []);
    if (def.data === 'activity' || def.data === 'audio') choose('Activity', 'activity', csvs, 'Ambient (no file)', [...own('activity'), 'activity']);
    if (def.data === 'activity' && p.activity) rows.push(field('Plays through in', slider(p.cycle_s ?? 24, 6, 120, 1, ' s', (v) => set('cycle_s', v))));
    if (def.data === 'flows') choose('Flows', 'flows', csvs, 'Made up from weights', [...own('flows'), 'flows']);
    if (def.data === 'links') choose('Links', 'links', csvs, 'By category', [...own('links'), 'links']);
    if (def.id === 'event-mix' && look) rows.push(...effectRows(p, set, look));
    rows.push(field('Colours', segmented([['each', 'One each'], ['category', 'By category']] as const, p.colours === 'category' ? 'category' : 'each', (v) => set('colours', v), 'Colours')));
    if (def.group === 'Event effects') rows.push(el('p', 'lb-hint', 'Points that carry their group’s colour (a feed’s groups) keep it.'));

    // Next steps it (#341): the places appear one by one, then the motion starts, as in the old Cultural Gravity.
    rows.push(field('Next shows the places, then starts it', toggle(p.reveal === true, (on) => set('reveal', on), 'Next shows the places, then starts the motion')));
    // Knobs: the shared speed, glow and scale (fitted to the places' spacing, #341), then the motion's own.
    for (const knob of [...SHARED_KNOBS, ...def.knobs]) rows.push(field(knob.label, slider(p[knob.key] ?? knob.value, knob.min, knob.max, knob.step, knob.unit ?? '', (v) => set(knob.key, v))));
    return rows;
  };

  /** The rows of a network motion (#280): its links, series and streets, then how it looks. */
  const networkRows = (p: Record<string, any>, set: (key: string, value: unknown) => void, dataset?: string): HTMLElement[] => {
    const rows: HTMLElement[] = [];
    const datasets = vectorDatasets(host.store);
    const csvs = datasets.filter((d) => /\.csv$/i.test(d.path));
    const own = (table: string) => (dataset ? [`${dataset}-${table}`, `${dataset}_${table}`, table] : [table]);
    const choose = (label: string, key: string, list: { name: string }[], none: string | null, preferred: string[]) => {
      const select = el('select');
      select.setAttribute('aria-label', label);
      if (none) select.append(Object.assign(el('option'), { value: '', textContent: none }));
      if (p[key] === undefined || (p[key] && !list.some((d) => d.name === p[key]))) p[key] = preferred.find((n) => list.some((d) => d.name === n)) ?? (none ? null : list[0]?.name ?? null);
      for (const d of list) select.append(Object.assign(el('option'), { value: d.name, textContent: d.name, selected: d.name === p[key] }));
      select.addEventListener('change', () => set(key, select.value || null));
      rows.push(field(label, select));
    };
    choose('Links', 'links', datasets.filter((d) => d.name !== dataset), 'None', own('links'));
    rows.push(el('p', 'lb-hint', 'A table with from and to columns naming the points by id (or name), or lines with from and to.'));
    choose('Series', 'series', csvs, 'None: each link keeps its value', own('series'));
    rows.push(el('p', 'lb-hint', 'Long format: id, time, then a column per series. Links take flow (positive runs from → to); points take level, 0 to 1, for their gauge.'));
    choose('Links follow', 'streets', datasets.filter((d) => !/\.csv$/i.test(d.path) && d.name !== dataset), 'Straight lines', ['streets', 'walkways']);
    rows.push(field('Each step takes', slider(p.step_s ?? 2, 0.5, 10, 0.5, ' s', (v) => set('step_s', v))));
    rows.push(field('Busiest width', slider(p.width_mm ?? 3, 1, 8, 0.5, ' mm', (v) => set('width_mm', v))));
    rows.push(field('Lights per link', slider(p.heads ?? 2, 0, 6, 1, '', (v) => set('heads', v))));
    rows.push(field('Light speed', slider(p.speed_mm ?? 40, 5, 120, 5, ' mm/s', (v) => set('speed_mm', v))));
    rows.push(field('Give and take rings', toggle(p.rings ?? true, (v) => set('rings', v), 'Give and take rings')));
    rows.push(field('Gauges', toggle(p.gauges ?? true, (v) => set('gauges', v), 'Gauges')));
    // Changes and arrivals ride on the series (#338).
    rows.push(field('Announce changes', toggle(Boolean(p.note), (v) => set('note', v ? 'note' : ''), 'Announce changes')));
    rows.push(el('p', 'lb-hint', "A note column in the series announces a change at that step: the table dims round the row's point for a few seconds, and the words go to the controller. An arrivals column sends that many movers along the streets to the point during the step."));
    rows.push(el('p', 'lb-hint', 'The controller gets Play and Time, so a visitor can pause the day and scrub through it. The time shown is published as network_time for ribbons and dashboards.'));
    return rows;
  };

  const motionTab = (): HTMLElement[] => {
    const nodes: HTMLElement[] = [el('p', 'lb-lead', 'Motion is the strongest thing on the table: keep one kind in focus, and make any second one quieter.')];
    for (const look of recipe.look!) {
      const card = el('div', 'lb-card');
      const data = recipe.data!.find((d) => d.id === look.data);
      const head = el('header', 'lb-card-head');
      head.append(icon(KIND_ICON[look.block as GeometryKind] ?? 'layers', 16), el('strong', undefined, `${KIND_LABEL[look.block as GeometryKind] ?? look.block} · ${data?.dataset ?? look.id}`));
      card.append(head);
      for (const name of MOTIONS_FOR[look.block as GeometryKind] ?? []) {
        const existing = recipe.motion!.find((m) => m.on === look.id && m.block === name);
        const [title, about] = MOTION_LABEL[name]!;
        const sub = el('div', 'lb-sub');
        const draw = () => {
          const motion = recipe.motion!.find((m) => m.on === look.id && m.block === name);
          sub.hidden = !motion;
          if (!motion) return sub.replaceChildren();
          const p = (motion.props ??= {}) as Record<string, any>;
          const set = (key: string, value: unknown) => {
            p[key] = value;
            save();
          };
          const rows: HTMLElement[] = [];
          if (name === 'pulse') {
            rows.push(field('Every', slider(p.period_s ?? 2, 1, 4, 0.1, ' s', (v) => set('period_s', v))));
            rows.push(field('Reach', slider(p.size_mm ?? 14, 4, 40, 1, ' mm', (v) => set('size_mm', v))));
            if (look.block === 'points') rows.push(field('Rings', slider(p.rings ?? 2, 1, 4, 1, '', (v) => set('rings', v))));
            rows.push(field('Direction', segmented([['out', 'Outward'], ['in', 'Inward']] as const, (p.direction ?? 1) > 0 ? 'out' : 'in', (v) => set('direction', v === 'out' ? 1 : -1), 'Direction')));
            if (look.block === 'points') {
              // Rings that stop at walls (#981): the buildings cast a shadow; a faint ring carries on in it.
              const leakRow = el('div', 'lb-sub');
              const drawLeak = () => {
                leakRow.hidden = !p.blocked;
                leakRow.replaceChildren(field('Through walls', slider(Math.round((p.leak ?? 0.12) * 100), 0, 60, 1, ' %', (v) => set('leak', v / 100))));
              };
              rows.push(field('Stopped by buildings', toggle(Boolean(p.blocked), (v) => {
                set('blocked', v);
                drawLeak();
              }, 'Stopped by buildings')), leakRow);
              drawLeak();
            }
          } else if (name === 'draw-in') {
            rows.push(field('Takes', slider(p.duration_s ?? 1.2, 0.6, 8, 0.1, ' s', (v) => set('duration_s', v))));
            rows.push(field('One by one', toggle(p.stagger ?? true, (v) => set('stagger', v), 'One by one')));
          } else if (name === 'flow') {
            rows.push(field('Speed', slider(p.speed_mm ?? 12, 2, 60, 1, ' mm/s', (v) => set('speed_mm', v))));
          } else if (name === 'particles') {
            rows.push(field('Per line', slider(p.per_line ?? 2, 1, 8, 1, '', (v) => set('per_line', v))));
            rows.push(field('Speed', slider(p.speed_mm ?? 20, 2, 80, 1, ' mm/s', (v) => set('speed_mm', v))));
            rows.push(field('Size', slider(p.size_mm ?? 2.5, 0.5, 6, 0.1, ' mm', (v) => set('size_mm', v))));
          } else if (name === 'attract' || name === 'gravity') {
            if (name === 'gravity') {
              // The streets the crowd walks on: a dataset of lines.
              const streets = el('select');
              const lines = vectorDatasets(host.store);
              const preferred = ['streets', 'walkways'].find((n) => lines.some((d) => d.name === n));
              if (!p.network || !lines.some((d) => d.name === p.network)) p.network = preferred ?? lines[0]?.name ?? 'streets';
              for (const d of lines) streets.append(Object.assign(el('option'), { value: d.name, textContent: d.name, selected: d.name === p.network }));
              streets.addEventListener('change', () => set('network', streets.value));
              rows.push(field('Streets', streets));
            }
            rows.push(field('How many', slider(p.count ?? 240, 20, 1000, 10, '', (v) => set('count', v))));
            rows.push(field('Speed', slider(p.speed_mm ?? 10, 2, 50, 1, ' mm/s', (v) => set('speed_mm', v))));
            if (name === 'attract') rows.push(field('From', slider(p.reach_mm ?? 60, 10, 200, 5, ' mm', (v) => set('reach_mm', v))));
            rows.push(field('Size', slider(p.size_mm ?? 2, 0.5, 5, 0.1, ' mm', (v) => set('size_mm', v))));
            if (name === 'gravity') rows.push(field('Trail', toggle(p.trail ?? true, (v) => set('trail', v), 'Trail')));
            // Pull by a column: places with more of it draw more of the crowd.
            const weight = el('select');
            weight.append(Object.assign(el('option'), { value: '', textContent: 'All alike' }));
            void shapes(look).then((s) => {
              for (const c of profileColumns((s?.spots ?? []).map((x) => x.properties)).filter((c) => c.kind === 'number')) weight.append(Object.assign(el('option'), { value: c.name, textContent: c.name, selected: c.name === p.weight }));
            });
            weight.addEventListener('change', () => set('weight', weight.value || null));
            rows.push(field('Pull by', weight));
          } else if (name === 'timeline' && look.block === 'raster') {
            // A stack of rasters (#979): a folder of GeoTIFFs, one per time, scenario or height, played in name order.
            rows.push(field('Through all in', slider(p.duration_s ?? 12, 2, 120, 1, ' s', (v) => set('duration_s', v))));
            rows.push(field('Hold the last', slider(p.hold_s ?? 3, 0, 20, 1, ' s', (v) => set('hold_s', v))));
            rows.push(field('Between frames', segmented([['blend', 'Blend'], ['cut', 'Cut']] as const, p.blend === false ? 'cut' : 'blend', (v) => set('blend', v === 'blend'), 'Between frames')));
            rows.push(el('p', 'lb-hint', 'Plays a folder of GeoTIFFs in the order of their names (01_today.tif, 02_upgrade.tif): times, scenarios or heights, all on one colour scale. The controller shows the frame\'s name, with Play and When to hold one.'));
          } else if (name === 'rays') {
            rows.push(field('Rays', slider(p.rays ?? 48, 4, 360, 4, '', (v) => set('rays', v))));
            rows.push(field('Bounces', slider(p.bounces ?? 2, 0, 3, 1, '', (v) => set('bounces', v))));
            rows.push(field('Reach', slider(p.reach_m ?? 300, 20, 2000, 10, ' m', (v) => set('reach_m', v))));
            rows.push(field('Kept at a bounce', slider(Math.round((p.keep ?? 0.6) * 100), 10, 100, 5, ' %', (v) => set('keep', v / 100))));
            rows.push(field('Lights', slider(p.speed_mm ?? 30, 0, 120, 5, ' mm/s', (v) => set('speed_mm', v))));
            rows.push(field('Width', slider(p.width_mm ?? 0.5, 0.2, 2, 0.1, ' mm', (v) => set('width_mm', v))));
            rows.push(field('From', segmented([['points', 'Each point'], ['pointer', 'The pointer']] as const, p.source === 'pointer' ? 'pointer' : 'points', (v) => set('source', v), 'Rays from')));
            const aim = el('select');
            aim.append(Object.assign(el('option'), { value: '', textContent: 'All round' }));
            for (const d of vectorDatasets(host.store)) aim.append(Object.assign(el('option'), { value: d.name, textContent: `Towards ${d.name}`, selected: d.name === p.targets }));
            aim.addEventListener('change', () => set('targets', aim.value || null));
            rows.push(field('Aim', aim), el('p', 'lb-hint', 'Aimed at a dataset of points, only the paths that reach one are kept: the ways a signal gets to each listener. The buildings are the table\'s own.'));
          } else if (name === 'ambience') {
            rows.push(...ambienceRows(look, p, set, () => draw()));
          } else if (name === 'timeline') {
            // Two ways through time (#95): features appear when their date comes, or their values
            // change from one column to the next (pop_2000, pop_2010…) and the colour or size follows.
            const column = el('select');
            const series = el('select');
            const columnRow = field('Time from', column);
            const seriesRow = field('Values from', series);
            const seriesHint = el('p', 'lb-hint', 'The colour or size by one of these columns follows the time, blending from one to the next.');
            const changes = Array.isArray(p.series) && p.series.length > 1;
            // Things that start and end (#828): an end column brings the time settings.
            const end = el('select');
            const endRow = field('Ends', end);
            const eventRows = el('div', 'lb-sub');
            const drawEvents = () => {
              eventRows.hidden = !p.end_column || mode !== 'appear';
              if (eventRows.hidden) return eventRows.replaceChildren();
              const d = EVENT_TIME_DEFAULTS;
              const period = el('select');
              for (const [v, label] of EVENT_PERIODS) period.append(Object.assign(el('option'), { value: v, textContent: label, selected: v === (p.period ?? d.period) }));
              period.addEventListener('change', () => {
                set('period', period.value);
                drawEvents();
              });
              const nodes: HTMLElement[] = [field('Shows', period)];
              if ((p.period ?? d.period) === 'custom') {
                const day = (key: 'from' | 'to', label: string) => {
                  const box = el('input');
                  Object.assign(box, { type: 'date', value: String(p[key] ?? '').slice(0, 10) });
                  box.addEventListener('change', () => set(key, box.value || null));
                  return field(label, box);
                };
                nodes.push(day('from', 'From'), day('to', 'To'));
              }
              if ((p.period ?? d.period) === 'rolling') nodes.push(field('Hours ahead', slider(Number(p.rolling_h ?? d.rolling_h), 2, 72, 1, ' h', (v) => set('rolling_h', v))));
              // The fine-tuning waits behind More (#843), open when one of it is set away from its default.
              const more = el('details', 'ed-more');
              more.open = (['lead_min', 'tail_min', 'long_level'] as const).some((k) => p[k] !== undefined && p[k] !== null && Number(p[k]) !== Number(d[k]));
              const list = el('div', 'controls');
              list.append(
                field('Coming up', slider(Number(p.lead_min ?? d.lead_min), 0, 180, 5, ' min', (v) => set('lead_min', v))),
                field('Winds down', slider(Number(p.tail_min ?? d.tail_min), 0, 120, 5, ' min', (v) => set('tail_min', v))),
                field('Long-running', slider(Math.round(Number(p.long_level ?? d.long_level) * 100), 10, 100, 5, ' %', (v) => set('long_level', v / 100))),
                el('p', 'lb-hint', 'Items show faintly before they start, flash as they start, then wind down after they end. Items over a day (exhibitions) sit at the long-running level so the evening’s events stand out.'),
              );
              more.append(el('summary', undefined, 'More'), list);
              nodes.push(el('p', 'lb-hint', 'With the play head outside the period, the table plays through it.'), more);
              eventRows.replaceChildren(...nodes);
            };
            end.addEventListener('change', () => {
              set('end_column', end.value || null);
              drawEvents();
              afterMode();
            });
            // Rows that only a reveal has (Stay, Come and go), hidden while values change.
            const revealOnly: HTMLElement[] = [endRow];
            let mode: 'appear' | 'change' = 'appear';
            let afterMode = () => {};
            const showMode = (next: 'appear' | 'change') => {
              mode = next;
              drawEvents();
              columnRow.hidden = mode !== 'appear';
              seriesRow.hidden = seriesHint.hidden = mode !== 'change';
              for (const row of revealOnly) row.hidden = mode !== 'appear';
              afterMode();
            };
            /** Colours the look by the first column of the series, unless it is coloured by one already. */
            const paintBySeries = (columns: string[]) => {
              const props = (look.props ??= {});
              const by = (props.color as { by?: string } | undefined)?.by;
              if (!by || !columns.includes(by)) props.color = { by: columns[0], kind: 'number', ramp: 'sun', classes: 'continuous' };
            };
            void shapes(look).then((s) => {
              const features = look.block === 'points' ? s?.spots : look.block === 'lines' ? s?.paths : s?.areas;
              const props = (features ?? []).map((f) => f.properties ?? {});
              const found = timeColumns(props);
              if (found.length === 0) column.append(Object.assign(el('option'), { value: '', textContent: 'No date or year column' }));
              if (!p.column && found[0] && !changes) set('column', found[0]);
              for (const c of found) column.append(Object.assign(el('option'), { value: c, textContent: c, selected: c === p.column }));
              end.append(Object.assign(el('option'), { value: '', textContent: 'No end: each appears at its time' }));
              for (const c of found) end.append(Object.assign(el('option'), { value: c, textContent: c, selected: c === p.end_column }));
              // A start and an end, as a feed's points have: the time settings come on (#828).
              if (p.end_column === undefined && !changes && /^start/i.test(String(p.column ?? found[0] ?? '')) && found.includes('end')) {
                set('end_column', 'end');
                end.value = 'end';
                drawEvents();
                afterMode();
              }
              const runs = seriesColumns(props);
              if (runs.length === 0) series.append(Object.assign(el('option'), { value: '', textContent: 'No columns for successive times, such as pop_2000, pop_2010' }));
              for (const run of runs) {
                const key = run.join(',');
                series.append(Object.assign(el('option'), { value: key, textContent: `${run[0]} \u2192 ${run.at(-1)} (${run.length})`, selected: changes && key === (p.series as string[]).join(',') }));
              }
              series.dataset.runs = String(runs.length);
            });
            column.addEventListener('change', () => set('column', column.value || null));
            series.addEventListener('change', () => {
              const columns = series.value ? series.value.split(',') : null;
              if (columns) paintBySeries(columns);
              set('series', columns);
            });
            rows.push(
              field('Through time', segmented([['appear', 'Features appear'], ['change', 'Values change']] as const, changes ? 'change' : 'appear', (next) => {
                showMode(next);
                if (next === 'appear') return set('series', null);
                const first = series.value || [...series.options].find((o) => o.value)?.value;
                if (!first) return;
                series.value = first;
                paintBySeries(first.split(','));
                set('series', first.split(','));
              }, 'Through time')),
              columnRow,
              endRow,
              eventRows,
              seriesRow,
              seriesHint,
            );
            showMode(changes ? 'change' : 'appear');
            rows.push(field('Takes', slider(p.duration_s ?? 12, 4, 60, 1, ' s', (v) => set('duration_s', v))));
            rows.push(field('Hold at the end', slider(p.hold_s ?? 3, 0, 15, 0.5, ' s', (v) => set('hold_s', v))));
            const windowRow = el('div', 'lb-sub');
            const drawWindow = () => {
              windowRow.hidden = (p.keep ?? true) || mode !== 'appear' || Boolean(p.end_column);
              windowRow.replaceChildren(field('Stays for', slider(Math.round((p.window ?? 0.15) * 100), 2, 50, 1, ' %', (v) => set('window', v / 100))));
            };
            const keepRow = field('Features', segmented([['keep', 'Stay'], ['window', 'Come and go']] as const, (p.keep ?? true) ? 'keep' : 'window', (v) => {
              set('keep', v === 'keep');
              drawWindow();
            }, 'Features'));
            revealOnly.push(keepRow);
            afterMode = () => {
              keepRow.hidden = mode !== 'appear' || Boolean(p.end_column);
              drawWindow();
            };
            showMode(mode);
            drawWindow();
            rows.push(keepRow, windowRow);
            rows.push(el('p', 'lb-hint', 'No date is written on the map. The controller shows the year or date on show, with Play and When to hold it at a moment.'));
          } else if (name === 'sound') {
            rows.push(...soundRows(look, p, set, () => draw()));
          } else if (name === 'place') {
            rows.push(...placeRows(p, set, () => draw(), data?.dataset, look));
          } else if (name === 'network') {
            rows.push(...networkRows(p, set, data?.dataset));
          }
          sub.replaceChildren(...rows);
        };
        const on = toggle(Boolean(existing), (checked) => {
          recipe.motion = recipe.motion!.filter((m) => !(m.on === look.id && m.block === name));
          if (checked) recipe.motion!.push({ id: `${look.id}-${name}`, block: name, on: look.id, props: name === 'place' ? { motion: 'ripples' } : name === 'sound' ? { trigger: 'chorus' } : name === 'network' ? {} : name === 'timeline' && look.block === 'raster' ? { duration_s: 12, hold_s: 3, blend: true } : { ...(MOTION_DEFAULTS as Record<string, object>)[name] } });
          save();
          draw();
        }, title);
        const row = el('div', 'lb-motion');
        const text = el('div', 'lb-motion-text');
        text.append(el('strong', undefined, title), el('span', undefined, about));
        row.append(text, on);
        card.append(row, sub);
        draw();
      }
      nodes.push(card);
    }
    const replay = button('action', 'Play the entrance again', 'play');
    replay.title = 'Turns the layer off and on, so draw-in and fade play again on the table';
    replay.addEventListener('click', async () => {
      const instances = Object.entries(host.store.state.layers).filter(([, s]) => s.layer === id && s.active);
      for (const [instance] of instances) await host.send('layer.activate', { layer: instance, active: false });
      for (const [instance] of instances) await host.send('layer.activate', { layer: instance, active: true });
    });
    nodes.push(replay);
    return nodes;
  };

  return motionTab();
}

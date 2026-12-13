// The table's layers and where they sit; every change goes through editTable.

import { z } from 'zod';

import { didYouMeanLine } from '../capabilities.ts';
import { RECIPE_VOCABULARY, asRecipe, expandLooks, legendFor } from '../recipe.ts';
import { type EditRequest, checkParams, findLayer, layerFor, type Issue } from '../site.ts';
import type { Data, Layer } from '../../../sdk/src/site-types.ts';
import { dataUsers, freeId, groupsOf, ID, itemIds, itemName, layersOf, listAt, placesText, spotsOf, whereText, type Where } from '../model.ts';
import { SITE } from './result.ts';
import { WHERE, whereOf, noPlace, notFound, placeOf, replacing, SOUND, cardPatch, CARD } from './table-edit.ts';
import { type Kit } from './kit.ts';

/** add_layer, set_layer. */
export function registerAddAndSet(kit: Kit): void {
  const { catalog, at, tool, editTable } = kit;
  tool(
    'add_layer',
    {
      title: 'Add a layer',
      description:
        "Add a layer to the table's library and place it. use: a core layer id or ./layers/<name> (a layer drawn by blocks is made with design_look). where: top (the controller's list), at_rest or base; the default comes from the layer's kind (a base map in Base, map life At rest, the rest on the controller). parent: a group id to put it in instead (a set, reveal or slideshow). settings are checked against the layer's controls. A layer exists once: to show the same layer in a second place, use move_layer with also: true.",
      inputSchema: {
        site: SITE,
        use: z.string().describe('Core layer id or ./layers/<name>'),
        id: z.string().optional().describe('Its id in the library; default the layer id, then -2, -3…'),
        where: z.enum(['top', 'at_rest', 'base']).optional(),
        parent: z.string().optional().describe('A group to put it in'),
        position: z.number().int().optional().describe('Index in that list; default the end'),
        settings: z.record(z.string(), z.unknown()).optional().describe('Control id to value, overriding defaults'),
        card: CARD.optional(),
        labels: z.array(z.string()).optional().describe("On the controller's list: its labels (from table_settings labels)"),
        on: z.boolean().optional().describe('In Base, At rest or a set: whether it starts on (default true)'),
        after: z.string().optional().describe("An item's id: put it right after that item, on the controller's list with its labels and side, or in the slideshow it is in; after a set's member, after the set. Replaces where, parent, position and labels"),
      },
    },
    async ({ site, use, id, where, parent, position, settings, card, labels, on, after }) =>
      editTable(site, (m) => {
        const layer = findLayer(catalog, at(site), use, m);
        if (!layer || layer.origin === 'custom') return `No layer '${use}'.${didYouMeanLine(catalog.layers.map((l) => l.id), use)} Core layers: ${catalog.layers.map((l) => l.id).join(', ')}. A layer drawn by blocks is made with design_look. For something new, use explore and plan_experience.`;
        const checked = settings ? checkParams(layer, settings, 'settings') : { issues: [], cleaned: undefined };
        const name = id ?? freeId(m, use);
        if (itemIds(m).includes(name)) return `'${name}' is already the id of a layer or group; give another id.`;
        const entry: Record<string, unknown> = { package: use };
        if (checked.cleaned && Object.keys(checked.cleaned).length) entry.settings = checked.cleaned;
        if (card) {
          const patch = cardPatch(card);
          if (typeof patch === 'string') return patch;
          entry.card = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== null));
        }
        const category = layer.manifest.category;
        // After an item (as the editor's New layer does after the row picked): its list, the next
        // position, and on the controller's list its labels and side, so it needs no labelling.
        // A set's member puts it after the set: a set's members are context, added on purpose.
        const set = after !== undefined && !(m.top ?? []).some((t) => t.ref === after) ? Object.entries(m.groups ?? {}).find(([, g]) => g.kind === 'set' && g.members.some((x) => x.ref === after))?.[0] : undefined;
        const beside = set ?? after;
        let like: string | undefined;
        if (beside !== undefined) {
          const i = (m.top ?? []).findIndex((t) => t.ref === beside);
          const inGroup = Object.entries(m.groups ?? {}).find(([, g]) => g.kind === 'slideshow' && g.members.some((x) => x.ref === beside));
          if (i >= 0) {
            where = 'top';
            parent = undefined;
            position = i + 1;
            labels = undefined;
            like = beside;
          } else if (inGroup) {
            parent = inGroup[0];
            position = inGroup[1].members.findIndex((x) => x.ref === beside) + 1;
          } else return `No item '${after}' on the controller's list or in a set or slideshow to put it after.`;
        }
        const spot: Where = parent !== undefined ? { group: parent } : (where ?? (category === 'base' ? 'base' : category === 'ambient' ? 'at_rest' : 'top'));
        const list = listAt(m, spot);
        if (typeof list === 'string') return list;
        const index = position === undefined ? list.length : Math.max(0, Math.min(list.length, position));
        const requests: EditRequest[] = [{ method: 'layer.create', params: { id: name, layer: entry, at: placeOf(spot, index), ...(spot !== 'top' && on === false ? { place: { on: false } } : {}), ...(like ? { like } : {}) } }];
        if (spot === 'top' && labels?.length) requests.push({ method: 'place.set', params: { at: placeOf('top', index), patch: { labels } } });
        return {
          requests,
          issues: checked.issues,
          summary: `Added ${layer.manifest.name}`,
          id: (ids) => ids[0],
          message: (ids, now) => {
            const made = ids[0] ?? name;
            // An analysis's own settings (Sunlight's date) are on the data it works out, never the layer.
            const drawn = catalog.analyses.some((a) => a.kind === use) ? (layersOf(now)[made]?.draws ?? []).find((d) => (now.data as Record<string, Data> | undefined)?.[d]?.analysis?.kind === use) : undefined;
            const draws = drawn ? ` It draws the data '${drawn}', which holds its ${layer.manifest.name} settings (change them with edit_layer action data).` : '';
            return `Added ${layer.manifest.name} as '${made}' in ${whereText(spot)}.${draws}`;
          },
        };
      }),
  );

  tool(
    'set_layer',
    {
      title: 'Change a layer or a group',
      description:
        "Change a layer or group of the library by id. settings merge into its own (null removes one) unless replace_settings; they are checked against its controls. card fields merge (null removes one): name, description, icon, credit, source, notes (the guide's words), legend (auto, full, compact or off), info (How this works boxes [{ title, text }] up to 6, in Markdown). hide_controls: controls the controller and phones leave out. On the controller's list: labels, side (for an item with no label), hidden. In Base, At rest or a set: on (whether it starts on), and in a set opacity. An edit changes the item everywhere it is used.",
      inputSchema: {
        site: SITE,
        id: z.string().describe('Layer or group id, from get_table'),
        settings: z.record(z.string(), z.unknown()).optional(),
        replace_settings: z.boolean().optional(),
        card: CARD.optional(),
        hide_controls: z.array(z.string()).optional(),
        labels: z.array(z.string()).nullable().optional(),
        side: z.enum(['left', 'right']).nullable().optional(),
        hidden: z.boolean().optional(),
        on: z.boolean().optional(),
        opacity: z.number().min(0).max(1).nullable().optional(),
        sound: SOUND.nullable().optional(),
      },
    },
    async ({ site, id, settings, replace_settings, card, hide_controls, labels, side, hidden, on, opacity, sound }) =>
      editTable(site, (m) => {
        const layer = layersOf(m)[id];
        const group = groupsOf(m)[id];
        if (!layer && !group) return notFound(m, id);
        let issues: Issue[] = [];
        // What is taken out first, and what is then merged in (see `replacing`).
        const first: Record<string, unknown> = {};
        const patch: Record<string, unknown> = {};
        if (settings) {
          const given = Object.fromEntries(Object.entries(settings).filter(([, v]) => v !== null));
          const entry = layer ? layerFor(catalog, at(site), m, id) : undefined;
          if (layer && !entry) return `Layer '${id}' draws '${layer.package}', which this core does not have; remove it or fix its package.`;
          let cleaned: Record<string, unknown> = given;
          if (entry && layer?.package) {
            const checked = checkParams(entry, given, `layers.${id}.settings`);
            issues = checked.issues;
            cleaned = checked.cleaned ?? {};
          }
          const removed = Object.fromEntries(Object.entries(settings).filter(([, v]) => v === null));
          const change = replacing((layer ?? group)!.settings, { ...removed, ...cleaned }, replace_settings);
          if (change.first) first.settings = change.first;
          patch.settings = change.then;
        }
        if (card) {
          const change = cardPatch(card);
          if (typeof change === 'string') return change;
          patch.card = change;
        }
        if (hide_controls !== undefined) {
          if (!layer) return 'Only a layer has controls to hide.';
          patch.hide_controls = [...new Set(hide_controls)];
        }
        if (sound !== undefined) {
          if (!layer) return 'Only a layer has a sound; a group plays its members\' sounds.';
          if (sound !== null && layer.sound) first.sound = null;
          patch.sound = sound;
        }
        const requests: EditRequest[] = [];
        const ask = (part: Record<string, unknown>) => {
          if (!Object.keys(part).length) return;
          if (layer) requests.push({ method: 'layer.update', params: { layer: id, patch: part } });
          else requests.push({ method: 'group.update', params: { group: id, ...part } });
        };
        ask(first);
        ask(patch);
        const top = (m.top ?? []).findIndex((t) => t.ref === id);
        if (labels !== undefined || side !== undefined || hidden !== undefined) {
          if (top < 0) return `'${id}' is not on the controller's list; put it there first with edit_layer { action: "move", layer: "${id}", to: "top" }.`;
          const place: Record<string, unknown> = {};
          if (labels !== undefined) place.labels = labels?.length ? labels : null;
          if (side !== undefined) place.side = side;
          if (hidden !== undefined) place.hidden = hidden;
          requests.push({ method: 'place.set', params: { at: placeOf('top', top), patch: place } });
        }
        if (on !== undefined || opacity !== undefined) {
          const spots = spotsOf(m, id).filter((s) => s.where !== 'top');
          if (!spots.length) return `'${id}' is not in Base, At rest or a group, where a place starts on or off.`;
          const place: Record<string, unknown> = {};
          if (on !== undefined) place.on = on ? null : false;
          if (opacity !== undefined) place.opacity = opacity;
          for (const spot of spots) requests.push({ method: 'place.set', params: { at: placeOf(spot.where, spot.i), patch: place } });
        }
        return { requests, issues, summary: `Updated '${id}'`, message: (_ids, now) => `Updated '${id}'${spotsOf(now, id).length > 1 ? ` (used in ${placesText(now, id)})` : ''}.` };
      }),
  );
}

/** set_data, move_layer, copy_layer, remove_layer. */
export function registerDataAndPlaces(kit: Kit): void {
  const { catalog, tool, editTable } = kit;
  tool(
    'set_data',
    {
      title: 'Change a dataset',
      description:
        "Change a dataset of the library by id: its name, credit and licence, and for data an analysis works out (Sunlight, Wind, Stormwater, Cool paths, Isovist) its settings, which every layer drawing it shares (Sunlight's date and hour, Wind's speed). settings merge (null removes one) and are checked against the analysis's controls. Where data comes from is changed by bringing it in again (add_files). expects is the dataset's data contract (#985), as a handover states it: columns by name with type (number, text, time), unit, min, max, values, matches ('antennas.id') and optional; for a GeoTIFF unit, min and max. check_table then warns about every miss; null removes it.",
      inputSchema: {
        site: SITE,
        id: z.string().describe('Data id, from get_table'),
        name: z.string().nullable().optional(),
        credit: z.string().nullable().optional(),
        licence: z.string().nullable().optional(),
        settings: z.record(z.string(), z.unknown()).optional(),
        expects: z
          .object({
            columns: z
              .record(
                z.string(),
                z.object({
                  type: z.enum(['number', 'text', 'time']).optional(),
                  unit: z.string().optional(),
                  min: z.number().optional(),
                  max: z.number().optional(),
                  values: z.array(z.string()).optional(),
                  matches: z.string().optional().describe('<dataset>.<column> every value must be found in'),
                  optional: z.boolean().optional(),
                }),
              )
              .optional(),
            unit: z.string().optional(),
            min: z.number().optional(),
            max: z.number().optional(),
          })
          .nullable()
          .optional()
          .describe('The data contract: what the data is expected to hold'),
      },
    },
    async ({ site, id, name, credit, licence, settings, expects }) =>
      editTable(site, (m) => {
        const data = (m.data ?? {})[id];
        if (!data) return `No data '${id}'.${didYouMeanLine(Object.keys(m.data ?? {}), id)}`;
        const first: Record<string, unknown> = {};
        const patch: Record<string, unknown> = {};
        for (const [k, v] of [['name', name], ['credit', credit], ['licence', licence]] as const) {
          if (v === null || v === '') patch[k] = null;
          else if (v !== undefined) patch[k] = v.trim();
        }
        if (expects !== undefined) {
          if (expects !== null && data.expects) first.expects = null;
          patch.expects = expects;
        }
        let issues: Issue[] = [];
        if (settings) {
          const analysis = data.analysis;
          if (!analysis) return `'${id}' is not worked out by an analysis, so it has no settings.`;
          const def = catalog.analyses.find((a) => a.kind === analysis.kind);
          const own = new Set(def?.settings ?? []);
          const other = Object.keys(settings).find((k) => !own.has(k));
          if (other) return `'${other}' is not a setting of ${def?.name ?? analysis.kind} (${[...own].join(', ')}); a layer's own settings are changed with edit_layer action set.`;
          const given = Object.fromEntries(Object.entries(settings).filter(([, v]) => v !== null));
          const entry = catalog.layers.find((l) => l.id === analysis.kind);
          let cleaned: Record<string, unknown> = given;
          if (entry) {
            const checked = checkParams(entry, given, `data.${id}.analysis.settings`);
            issues = checked.issues;
            cleaned = checked.cleaned ?? {};
          }
          const removed = Object.fromEntries(Object.entries(settings).filter(([, v]) => v === null));
          const change = replacing(analysis.settings, { ...removed, ...cleaned });
          if (change.first) first.analysis = { settings: change.first };
          patch.analysis = { settings: change.then };
        }
        const requests: EditRequest[] = [first, patch].filter((part) => Object.keys(part).length).map((part) => ({ method: 'data.update', params: { data: id, patch: part } }));
        const users = dataUsers(m, id);
        return { requests, issues, summary: `Updated the data '${id}'`, message: () => `Updated the data '${id}'${users.length ? `, drawn by ${users.join(', ')}` : ''}.` };
      }),
  );

  tool(
    'move_layer',
    {
      title: 'Place a layer or group',
      description:
        "Move a layer or group to another place: to top (the controller's list), at_rest, base or a group id, at position (default the end). from says which place it leaves when it sits in more than one. also: true keeps it where it is and shows the same item in the new place too (one layer, reused: an edit changes both). Order means one thing per place: drawing order in a set, slide order in a slideshow, top and bottom in a reveal, button order on the controller.",
      inputSchema: {
        site: SITE,
        id: z.string(),
        to: WHERE,
        from: WHERE.optional(),
        position: z.number().int().optional(),
        also: z.boolean().optional(),
      },
    },
    async ({ site, id, to, from, position, also }) =>
      editTable(site, (m) => {
        if (!itemIds(m).includes(id)) return notFound(m, id);
        const dest = whereOf(m, to);
        if (noPlace(dest)) return dest.error;
        const spots = spotsOf(m, id);
        const source = from === undefined ? undefined : whereOf(m, from);
        if (noPlace(source)) return source.error;
        const said = (words: string) => ({ message: () => `${words} '${id}' in ${whereText(dest)}.` });
        // Shown in a second place too, or placed for the first time.
        if (also || !spots.length) return { requests: [{ method: 'group.move', params: { ref: id, to: placeOf(dest, position), ...(also && spots.length ? { from: placeOf(spots[0]!.where), reuse: true } : {}) } }], ...said(also ? 'Also showed' : 'Moved') };
        const leaving = source === undefined ? spots : spots.filter((s) => whereText(s.where) === whereText(source));
        if (source === undefined && spots.length > 1) return `'${id}' sits in ${placesText(m, id)}; say which with from.`;
        if (!leaving.length) return `'${id}' is not in ${whereText(source!)}.`;
        const was = leaving[0]!;
        // position counts in the list once the item has left it; the request counts before it leaves.
        const index = position !== undefined && whereText(was.where) === whereText(dest) && position > was.i ? position + 1 : position;
        return { requests: [{ method: 'group.move', params: { ref: id, from: placeOf(was.where, was.i), to: placeOf(dest, index) } }], ...said('Moved') };
      }),
  );

  tool(
    'copy_layer',
    {
      title: 'Duplicate a layer or group, or make it separate',
      description:
        "copy: duplicate makes a deep copy under new ids, named \"<name> copy\", just after the original (in from, or its first place); a group's copy holds copies of its members, so editing it never changes the original. separate makes the item in from (top, at_rest, base or a group id) a copy of its own, so it can be changed there alone; its other places keep the original, and a group's copy shares its members. Same as the editor's Duplicate and Make separate.",
      inputSchema: { site: SITE, id: z.string(), copy: z.enum(['duplicate', 'separate']), from: WHERE.optional() },
    },
    async ({ site, id, copy, from }) =>
      editTable(site, (m) => {
        if (!itemIds(m).includes(id)) return notFound(m, id);
        const source = from === undefined ? undefined : whereOf(m, from);
        if (noPlace(source)) return source.error;
        const spots = spotsOf(m, id);
        const spot = source === undefined ? undefined : spots.find((s) => whereText(s.where) === whereText(source));
        if (source !== undefined && !spot) return `'${id}' is not in ${whereText(source)}.`;
        const name = itemName(m, id);
        if (copy === 'duplicate') {
          const key = groupsOf(m)[id] ? 'group' : 'layer';
          return { requests: [{ method: `${key}.duplicate`, params: { [key]: id, ...(spot ? { at: placeOf(spot.where, spot.i) } : {}) } }], message: ([made]) => `Duplicated ${name} as '${made}'.`, id: ([made]) => made };
        }
        if (!spot) return spots.length > 1 ? `'${id}' sits in ${placesText(m, id)}; say which with from.` : `'${id}' is used in one place only; there is nothing to make separate.`;
        if (spots.length < 2) return `'${id}' is used in one place only; there is nothing to make separate.`;
        return { requests: [{ method: 'group.separate', params: { ref: id, at: placeOf(spot.where, spot.i) } }], message: ([made]) => `Made ${name} in ${whereText(spot.where)} separate, as '${made}'.`, id: ([made]) => made };
      }),
  );

  tool(
    'remove_layer',
    {
      title: 'Remove a layer or group',
      description: "Remove a layer or group from the table: from the library and every place it sits. With from (top, at_rest, base or a group id), only take it out of that place; it stays in the library and anywhere else it is used. Removing a group leaves its members in the library.",
      inputSchema: { site: SITE, id: z.string(), from: WHERE.optional() },
    },
    async ({ site, id, from }) =>
      editTable(site, (m) => {
        if (!itemIds(m).includes(id)) return notFound(m, id);
        if (from !== undefined) {
          const where = whereOf(m, from);
          if (noPlace(where)) return where.error;
          const spots = spotsOf(m, id).filter((s) => whereText(s.where) === whereText(where));
          if (!spots.length) return `'${id}' is not in ${whereText(where)}.`;
          // From the end, so the places named stay right.
          const requests = [...spots].sort((a, b) => b.i - a.i).map((s) => ({ method: 'place.remove', params: { ref: id, at: placeOf(s.where, s.i) } }));
          return { requests, message: () => `Took '${id}' out of ${whereText(where)}; it stays in the library.` };
        }
        const places = spotsOf(m, id).length;
        const request = groupsOf(m)[id] ? { method: 'group.remove', params: { group: id, everywhere: true, members: 'keep' } } : { method: 'layer.remove', params: { layer: id, everywhere: true } };
        return { requests: [request], message: () => `Removed '${id}'${places ? ` and its ${places} place${places === 1 ? '' : 's'}` : ''}.` };
      }),
  );
}

/** set_group, save_blocks_layer. */
export function registerGroupsAndLooks(kit: Kit): void {
  const { at, tool, editTable } = kit;
  tool(
    'set_group',
    {
      title: 'Make or change a group',
      description:
        "Make, change or (group null) remove a group: a set (a main layer with others shown under it live, such as trees under the wind; layers only), a reveal (1 or 2 members shown through a lens or across a line: settings shape lens or line, top the member on top) or a slideshow (members shown one at a time with Next; settings advance tap or timer, loop, transition cut, fade or dip, transition_s, then stop or then-next). members are [{ ref, place }] in order; a slideshow place has seconds, transition, transition_s, then and time { date, hour } (the table time it sets as it comes in); a set place on, opacity and switchable (visitors may switch it from their phones); any place volume (0 to 1, how loud its sound plays there). A layer's own steps (a masterplan's phases) play before the slideshow's Next moves on. Each slide's title, caption, source and the guide's notes are its member's card (set_layer). where puts a new group on top (default), at_rest or base (a set only) or nowhere. Removing a group keeps its members in the library.",
      inputSchema: {
        site: SITE,
        id: z.string(),
        group: z
          .object({
            kind: z.enum(['set', 'reveal', 'slideshow']).optional(),
            members: z.array(z.object({ ref: z.string(), place: z.record(z.string(), z.unknown()).optional() })).optional(),
            settings: z.record(z.string(), z.unknown()).optional(),
            card: CARD.optional(),
          })
          .nullable(),
        where: z.enum(['top', 'at_rest', 'base', 'none']).optional(),
      },
    },
    async ({ site, id, group, where }) =>
      editTable(site, (m) => {
        const old = groupsOf(m)[id];
        if (group === null) {
          if (!old) return notFound(m, id);
          return { requests: [{ method: 'group.remove', params: { group: id, everywhere: true, members: 'keep' } }], message: () => `Removed the group '${id}'; its members stay in the library.` };
        }
        if (!old && layersOf(m)[id]) return `'${id}' is a layer; a group needs its own id.`;
        if (!old && !ID.test(id)) return 'A group id is lowercase letters, digits and dashes, up to 40.';
        const kind = group.kind ?? old?.kind;
        if (!kind) return 'Give kind: set, reveal or slideshow.';
        for (const x of group.members ?? []) if (!itemIds(m).includes(x.ref) || x.ref === id) return `Member '${x.ref}' is not a layer or another group in the library.`;
        const card = group.card ? cardPatch(group.card) : undefined;
        if (typeof card === 'string') return card;
        const members = group.members?.map((x) => ({ ref: x.ref, ...(x.place && Object.keys(x.place).length ? { place: x.place } : {}) }));
        const requests: EditRequest[] = [];
        if (!old) {
          const made = { kind, members: (members ?? []).map((x) => x.ref), id, places: 'keep', ...(where === 'none' ? {} : { at: { in: where ?? 'top' } }), ...(group.settings ? { settings: group.settings } : {}), ...(card ? { card: Object.fromEntries(Object.entries(card).filter(([, v]) => v !== null)) } : {}) };
          requests.push({ method: 'group.make', params: made });
          if (members?.some((x) => 'place' in x)) requests.push({ method: 'group.update', params: { group: id, members } });
        } else {
          if (members) requests.push({ method: 'group.update', params: { group: id, members } });
          if (kind !== old.kind) requests.push({ method: 'group.convert', params: { group: id, kind } });
          const settings = group.settings ? replacing(old.settings, group.settings) : undefined;
          if (settings?.first) requests.push({ method: 'group.update', params: { group: id, settings: settings.first } });
          if (settings || card) requests.push({ method: 'group.update', params: { group: id, ...(settings ? { settings: settings.then } : {}), ...(card ? { card } : {}) } });
        }
        const word = old ? 'Changed' : 'Made';
        return {
          requests,
          summary: `${word} the ${kind} '${id}'`,
          message: (_ids, now) => {
            const count = groupsOf(now)[id]?.members.length ?? 0;
            return `${word} the ${kind} '${id}' (${count} member${count === 1 ? '' : 's'}).`;
          },
        };
      }),
  );

  tool(
    'save_blocks_layer',
    {
      title: 'Save a layer drawn by blocks',
      description:
        'Save (or with layer null, remove) a layer drawn by blocks, with no code. A layer has draws (the data ids it draws; they move and are controlled together), inputs (data it only reads, such as lookups behind tap info), look, motion and interaction (each a list of { id, block, data?: <data id>, on?: <look id>, props }), enter (cut or fade), controls (as in layer.json, with bind: "look.<block id>.<prop>", or "filter.<look id>.<column>" to show only matching features), legend, attract and card { name, description, icon }. interaction tap-info (props label, name, facts, headline) makes the features pickable and opens a card on the controller for the picked one: headline { column, label?, unit? } is read big as a badge in the colour the feature has on the table (an energy class), and a fact { column, label?, unit?, compare: true } on a number draws a strip of where it sits among all of them, and a fact { column: <its name>, label, flags: { <yes/no column>: <words> } } reads several yes/no columns as one (ventilation kinds); motion timeline (series: columns in time order, with time_play/time_at controls). Leave legend out and it is worked out from the looks and their data, as the editor does. The table is 2D only. Then place it with move_layer to top. The block names are in docs/blocks.md.',
      inputSchema: {
        site: SITE,
        id: z.string().describe('Layer id: lowercase letters, digits and dashes'),
        layer: z.record(z.string(), z.unknown()).nullable(),
      },
    },
    async ({ site, id, layer }) =>
      editTable(site, (m) => {
        const old = layersOf(m)[id];
        if (old?.package) return `'${id}' is drawn by its package ('${old.package}'), not by blocks; give another id.`;
        if (layer === null) {
          if (!old) return `There is no layer '${id}' drawn by blocks.`;
          const places = spotsOf(m, id).length;
          return { requests: [{ method: 'layer.remove', params: { layer: id, everywhere: true } }], message: () => `Removed the layer '${id}'${places ? ` and its ${places} place${places === 1 ? '' : 's'}` : ''}.` };
        }
        if (!old && groupsOf(m)[id]) return `'${id}' is a group; give the layer another id.`;
        if ('package' in layer) return 'A layer drawn by blocks has no package; add a core layer with edit_layer (action add).';
        // As the caller gave it, with looks named by preset made into blocks as the editor's Look gallery makes them;
        // the app checks the whole table before it is written.
        const expanded = expandLooks({ ...layer } as unknown as Layer, at(site), m.data ?? {});
        if (expanded.unknown.length) return `There is no look '${expanded.unknown[0]}'${didYouMeanLine(RECIPE_VOCABULARY.looks.map((l) => l.id), expanded.unknown[0]!)} (or it draws another geometry). The looks are in read_doc "schema/recipe" under looks; "auto" picks one for the kind of data.`;
        const saved = expanded.layer;
        let legendNote = expanded.used.length ? ` Looks: ${expanded.used.join(', ')}; they follow the table style (table_settings palette).` : '';
        if (saved.legend === undefined) {
          const legend = legendFor(asRecipe(saved, id), at(site), m.data ?? {}, m.palette);
          if (legend?.length) {
            saved.legend = legend;
            legendNote += ` The controller's legend has ${legend.length} row${legend.length === 1 ? '' : 's'} (${legend.map((row) => row.label).slice(0, 6).join(', ')}${legend.length > 6 ? ', …' : ''}), worked out from what the looks draw. The labels are the data's own values: give legend yourself ([{ label, color }]) where a visitor would not understand them.`;
          } else if ((saved.look ?? []).some((block) => block?.block === 'raster')) legendNote += ' The table works out the legend from the looks while it shows the layer.';
          else if (legend && (saved.look ?? []).length) legendNote += ' No legend rows: a look in one colour has none. Give legend yourself ([{ label, color }]) if the controller should name it.';
          else if ((saved.look ?? []).length) legendNote += ` No legend yet: no look's data file could be read (${(saved.draws ?? []).join(', ') || 'no draws'}); check the draws name data the table has, or give legend yourself.`;
        }
        // A legend row given as the replies suggest ({ label, color }) gets the id the app asks of every row.
        if (Array.isArray(saved.legend)) saved.legend = saved.legend.map((row, n) => (row && typeof row === 'object' && !row.id ? { ...row, id: `row-${n + 1}` } : row));
        // A layer saved again is replaced whole, never merged with what it was.
        const change = old ? replacing(old as unknown as Record<string, unknown>, saved as unknown as Record<string, unknown>, true) : undefined;
        const requests: EditRequest[] = !change
          ? [{ method: 'layer.create', params: { id, layer: saved } }]
          : [...(change.first ? [{ method: 'layer.update', params: { layer: id, patch: change.first } }] : []), { method: 'layer.update', params: { layer: id, patch: change.then } }];
        const placed = spotsOf(m, id).length;
        return { requests, summary: `Saved the layer '${id}'`, message: () => `Saved the layer '${id}'.${placed ? ` It shows in ${placesText(m, id)}.` : ` Place it with edit_layer { action: "move", layer: "${id}", to: "top" }.`}${legendNote}` };
      }),
  );
}

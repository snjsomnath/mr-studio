// The playbooks the server gives an LLM: short server instructions sent on connect, and
// prompts for the four jobs people bring to it.

import type { Catalog } from './core.ts';

export function serverInstructions(catalog: Catalog): string {
  return `MR Studio puts a real place on a projected physical table; a controller (a TV or touch screen) holds the words and controls, and phones join from any network.
The table is seen from above and drawn in 2D: no extrusion or 3D camera. Keep it clean and mostly visual; words belong on the controller and phones.
This server (core ${catalog.version}) builds MR Studio tables without code. A table is a folder: site.json, data/ and requests/. The scene is the "layers" list, bottom to top.

Rules:
1. Explore before proposing: explore with the person's goal, read_doc "concepts" for the three surfaces and patterns, and edit_layer action describe before setting params. Status comes from the code: available now, needs_setup (bring in the data it names), planned or unsupported (a request, never a setting). Never invent layer ids, controls or site.json keys.
2. Configure before code: layers with settings, layers drawn by blocks (design_look) and slideshows (edit_layer action group) cover most ideas.
3. Change tables only through the tools; each change is checked and refused, with nothing written, when it would break the table. Finish with check_table.
4. What does not exist yet is a request, not a stand-in: say so, offer the nearest thing, and use request_feature to search and draft; submit only after the person says yes (it opens public GitHub issues).
5. Contracts and schemas are in read_doc ("contracts/site", "schema/recipe"). Quote them rather than guess.
6. Suggest, never impose: explore action suggest finds features that fit; switch one on only after a yes.

The MR Studio skill (plugins/mr-studio in the MR Studio repository) has the design rules and worked recipes in more depth.`;
}

export function newProjectPrompt(place?: string, purpose?: string): string {
  return `Help me put together a new MR Studio project${place ? ` for ${place}` : ''}${purpose ? `, for ${purpose}` : ''}.

Work through these steps, one short question at a time, and act with the tools as soon as you have enough:

1. The story. Ask who stands around the table and what they should understand or decide. One or two sentences is enough; everything else follows from it. Design the experience before the scene: read read_doc "concepts", call explore with that goal, write it as an experience plan and check it with plan_experience (the design_experience prompt walks through this); plan_experience with build true then writes steps 3 and 8 for you.
2. The place. Agree the centre point (lon, lat in WGS84), the area the table shows in metres, and its rotation (bearing of the table's top edge, clockwise from north). Match the area's aspect ratio to the physical table. Ask the time zone. Then call start_table.
3. The scene. Call explore action layers. Pick the layers that tell the story and order them bottom to top: base and ambient layers first, analysis layers above. Start each layer as the editor's New layer does: from data in the library (design_look, or a core layer that draws it) or from a question (an analysis's layer, which explore offers once the known data it needs is in). Bringing data in never makes a layer. For each, call edit_layer action describe and set params that frame the story (a date and hour for the sun, for example), and decide which start active. Use edit_layer action add and edit_layer action set.
4. The data. Ask for the team's files and bring them in with add_files (it checks them like the editor's Add data, reprojects, and puts them in the table's library; check first, then write; a later version of buildings goes in with variant). Buildings, trees and streets can come from OpenStreetMap and the ground from free elevation (source osm or elevation). Pictures, video and sounds go in with add_files (kind picture, video or sound); get_table part files shows what is there. If the person has no data yet, the site still runs on a flat area.
5. The look and the welcome. With table_settings: branding (title, logo inside the site folder, and the welcome line under the title on the controller's home screen), the basemap (style, black and white, brightness), the table's palette, and display quality. The controller's home screen loops through the layers by itself while nobody touches it (the attract loop) and returns home after a quiet spell; each layer's card (name, icon) and its place on the controller (labels, side) are set with edit_layer action set. Read contracts/site to see what a site can configure today. If they want something the contract does not offer, do not add unknown keys; capture it with request_feature action draft, kind "site-setting".
6. The table's edges. Set table.front (the side visitors stand at) and, if the projector covers more than the model, table.ribbons: at-a-glance strips in the blank space on any side.
7. Languages. If visitors speak more than one language, set branding.languages (["en", "sv"]; the first is where the table starts) and translate the site's own words (title, welcome line, button names, slide titles) in branding.translations.
8. A guided tour. If someone will present, make a slideshow of layers with edit_layer action group and give each slide notes (its card.notes): they show on the guide's phone and in the editor, never on the table.
9. The TV. Follow the design_dashboard prompt for what the TV shows.
10. Ideas that do not fit. For any layer idea no core layer covers, follow brainstorm_layer. Many looks need no new code: a layer drawn by blocks (design_look) combines data, look, motion and interaction blocks.
11. Check. Run check_table, fix every error, and tell me how to preview it (check_table with preview true). Keys for live data (Västtrafik, Lantmäteriet, Mapbox and the like) are set up in the app under Sources and keys, never in site.json.

Keep the person's words in names and titles. Explain choices in a line each, not in essays.`;
}

export function brainstormPrompt(idea?: string): string {
  return `Brainstorm a new MR Studio layer with me${idea ? `: "${idea}"` : ''}.

MR Studio layers are short compositions of shared building blocks: kernels in the engine compute (sunlight, wind, stormwater), visual blocks draw (field overlays, particles, marks and arrows, animated paths, choropleths, place motions, ribbons), data blocks feed (site scene, datasets, live feeds, point questions to a kernel, street network, thermal comfort, isovist) and interaction blocks let people steer (generated controls, time control, phone tools, table pointer, sound, languages, guided tours). A new layer should be mostly reuse, and a layer drawn by blocks (design_look) often needs no core change at all. Everything on the table is 2D, seen from above.

1. Understand the idea: what question does it answer at the table, for whom, and what do people do with it (watch, scrub time, place things, compare scenarios)?
2. Call explore with the idea, explore action layers, and read_doc "roadmap". Offer two or three ways to realise it, each named in terms of existing layers, kernels and blocks. Prefer the version that reuses most. Say which roadmap items it is close to.
3. Write it as a one-step plan and call plan_experience. A buildable step is configured with edit_layer or design_look: done, no request needed. A needs_development step is a request.
4. For a request: request_feature action search, then action draft with the kind plan_experience gave, the controls, tools, kernels, blocks and data it would need, and the layer.json it would have as the example.
5. Show me the draft. Submit it only if I say so.

Do not write layer code, shaders or solver code in the project, and do not suggest forking MR Studio. Requests go to the core so every team benefits.`;
}

export function dashboardPrompt(site?: string, catalog?: Catalog): string {
  const hasDashboard = Boolean(catalog?.docs['contracts/dashboard']);
  return `Design what the TV shows for ${site ? `the site at ${site}` : 'this MR Studio site'}.

The TV is where people steer the table and read results. ${
    hasDashboard
      ? 'Read read_doc "contracts/dashboard" and "dashboard" first: panels sit on a 12 by 6 grid, come in fixed sizes, and a screen has a density budget (reads and panel count). Layers bring their own panels; a site may arrange pages in site.json "tv" (rail, theme tokens, rotate_s, pages).'
      : 'In this core the TV generates a control card for each active layer from its layer.json controls, and a layer may add its own panel. Read read_doc "contracts/layer" and "contracts/site"; site.json "tv" is reserved for dashboard configuration, so check the docs before writing to it.'
  }

1. Ask what the audience should take away in ten seconds of looking. That decides the two or three numbers or charts that matter.
2. List the active layers (get_table) and what each already shows on the TV (edit_layer action describe: controls, panels).
3. Propose a layout using only existing widgets and panel sizes. Keep within the budget; put extra content on a second page rather than shrinking it.
4. Write it with table_settings ("tv" section) and run check_table.
5. A widget, binding or chart the core lacks becomes a module request (kind "block" or "contract"), not custom code.`;
}

export function requestPrompt(need?: string): string {
  return `Ask the MR Studio core team for something${need ? `: "${need}"` : ''}.

1. Check it is really missing: explore and plan_experience. If an existing layer, param or recipe covers it, say so and stop. Then request_feature action search: if an issue already asks for it, point the person there and stop.
2. Write it for the core maintainers with request_feature action draft: the goal in the person's words, why existing pieces fall short, a proposal in terms of reusable blocks (a block earns its place when a second layer can use it), what it reuses, a user story, what the table, controller and phones do, acceptance criteria, and an example configuration (the layer.json or site.json fragment a team would write once it exists).
3. Show the person the draft. Call request_feature action submit only after they agree.`;
}

const DESIGN_RULES = `How to design for MR Studio:
- Read read_doc "concepts" first: the table (2D, seen from above, almost no text), the controller (words, controls, legends, step titles) and phones (a few controls, placing points, routes and areas; the guide's notes). Read the patterns (read_doc "patterns/<id>") and pick the one or two that fit.
- Call explore with the person's goal in their words. Use what is available; name what needs setup (data, keys, services); treat planned and unsupported as development, never as settings.
- Write the experience as a plan: title, goal, audience, and 3 to 8 steps. Each step says what the table shows, what the controller says, what phones do, and what the guide says (notes). Add layers at rest and other needs.
- Call plan_experience. Show the person the plan and the verdict in a few lines: what works now, what needs setup, and each gap.
- With their yes, call plan_experience with build true on their site (start_table first if there is none), then check_table and check_table with preview true.
- For each gap, look for an existing issue (request_feature action search); if one asks for it, point the person to it instead. Otherwise draft a development request (request_feature action draft with the kind plan_experience gave, a user story and acceptance criteria). Show the drafts; send them with request_feature action submit only after the person says yes, and one yes may cover the batch.`;

export function designExperiencePrompt(goal?: string, place?: string, audience?: string): string {
  return `Design an MR Studio experience with me${goal ? ` so that ${goal}` : ''}${place ? `, at ${place}` : ''}${audience ? `, for ${audience}` : ''}.

Start by asking, one short question at a time, only what you cannot infer: who stands around the table, what they should leave understanding or having said, how long they have, and whether a guide presents. Then propose one experience (not three), in the person's words.

${DESIGN_RULES}`;
}

export function planWorkshopPrompt(topic?: string, minutes?: string, participants?: string): string {
  return `Plan a workshop at the MR Studio table${topic ? ` about ${topic}` : ''}${minutes ? `, ${minutes} minutes long` : ''}${participants ? `, for ${participants}` : ''}.

A workshop is a guided story with moments where people contribute. Shape it as: an opening that shows the place today (at rest: ambient life), two to four steps that each answer one question (a simulation, a comparison, a view), a contribution step where people place points, draw routes or areas from their phones (pattern map-it-together), and a closing step that shows what the group made. Give each step a time, a question the guide asks (notes) and what the controller says.

${DESIGN_RULES}`;
}

export function compareScenariosPrompt(today?: string, proposal?: string): string {
  return `Design a comparison of two scenarios at the MR Studio table${today ? `: today is ${today}` : ''}${proposal ? `, the proposal is ${proposal}` : ''}.

The table shows one layer at a time, so comparison is built from a reveal line (swipe), a magnifier (lens), a plan revealed phase by phase (plan), or a sequence that shows the same question twice (sun at 3 pm today, then with the proposal). Read read_doc "patterns/compare-existing-proposed". Ask which question matters most (sun, wind, water, views, movement) and what data exists for each scenario. Each scenario is data in the site: name the files the person must bring.

${DESIGN_RULES}`;
}

export function buildFromDataPrompt(data?: string): string {
  return `Make an MR Studio experience from data${data ? `: ${data}` : ''}.

1. Ask what the data is (points, lines, areas; which columns), where it is, and what story it should tell. GeoJSON in WGS84 or a CSV with lon and lat columns goes into the site's data/ folder.
2. Read read_doc "patterns/data-story" and read_doc "schema/recipe". Most datasets need no code: a layer drawn by blocks (design_look) colours areas by a column, pulses places by a weight, flows along lines, and reveals things over time. The legend is worked out from the data. A WMS map is shown with the wms layer.
3. Decide what the table shows (one look, at most two) and what the controller explains (legend, a control bound to the recipe), then save the layer with design_look and use it as a step (use "<its id>") in an experience plan.

${DESIGN_RULES}`;
}

/** A team's own code layer (#284): blocks first, code last. */
export function buildCodeLayerPrompt(idea?: string): string {
  return `Build an MR Studio site layer with its own code${idea ? ` for: "${idea}"` : ''}, the way a layer like ECOM is built: blocks first, code last.

1. Make sure code is needed. explore and plan_experience with the idea; if an existing layer, a layer drawn by blocks (design_look) or a slideshow does it, build that and stop. Code is for behaviour: a model behind the table, an interaction no layer has, a controller panel of its own.
2. Plan the three surfaces before any code (read read_doc "concepts"): what the table shows (visual, almost no text), what the controller does (layer buttons, the layer's controls, panels within the TV's density budget) and what phones do. Read docs/contracts/layer.md, "Site layers".
3. If a model computes the answer (Python, an optimiser), put it behind a service: add_service with its folder and command (or url), then requires.services in layer.json and ctx.service(id).job(...) in the code, publishing 'busy' while it runs. The host caches the last answers for when it is down.
4. Before code, try a stage made of panels in layer.json (stage: { panels: [...] }): control panels put the layer's own controls on screen, a map panel picks entities or sends points to a tool, and the core widgets show values the layer publishes. A widget the core lacks can be the layer's own (defineWidget, listed in the module's widgets).
5. create_layer, then look up every API with sdk_reference before using it (defineLayer, TableContext, PanelContext, ctx.publish, ctx.pointer, ctx.sendTool, ctx.service, the drawing blocks). Write against what it returns; something the SDK lacks is a development request of kind sdk-runtime (request_feature action draft), never a copy of core code.
6. Put every place and number that belongs to this table in the site's data or the layer's params, never in code. Give every word people see a Swedish line in locales/sv.json.
7. check_layer until it passes, build_layer, edit_layer action add with use "./layers/<id>", check_table, then preview_layer and look at /dev with the person: its Developer workbench shows the widgets, live values, the controller at its real size and any problems.

${DESIGN_RULES}`;
}

/** A custom map app on the controller (#284), such as a picker or a mini map that drives the table. */
export function buildControllerAppPrompt(idea?: string): string {
  return `Build a controller map app for MR Studio${idea ? `: "${idea}"` : ''}: something people do on the controller's screen that changes the table.

1. Check what exists first: explore with "controller map", "stage", "tools", "picker". The controller already has the layer's controls, tools that place points, lines and areas on the table, and a stage per layer (docs/contracts/layer.md, "The controller stage" and "Tools"). Use them when they fit.
2. Design it as the controller's centre: big touch targets, words on the controller and not on the table, one task at a time. The table answers visually.
3. Most controller apps need no code: a map stage in layer.json (stage: { map: {...}, panels: [...] }) fills the centre with the site's map, coloured by data with fill_by / stroke_by (a feature property, an entity value or a shared value; docs/contracts/layer.md, A map stage), with up to 4 small panels along its edge. Or a stage made of panels (stage: { panels: [...] }) with a map panel (pick an entity, or send a point to a tool), control panels for the layer's controls, and widgets showing what the layer publishes (docs/contracts/layer.md, A stage made of panels). If it needs code: create_layer, then sdk_reference for controllerMap, stage(), defineWidget, PanelContext and ctx.sendTool. Inputs go through the host (ctx.sendTool, ctx.publish), so the table, TV and phones agree; never message a surface directly.
4. check_layer (density budget, Swedish words, no site coordinates), build_layer, edit_layer action add, preview_layer and try it in /dev.
5. A missing SDK piece is a development request of kind sdk-runtime or interaction, after request_feature action search.

${DESIGN_RULES}`;
}

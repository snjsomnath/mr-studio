# Weather the city

A planning game for one to four phones, played on any MR Studio table, made as a plugin (#946–#949,
label "side quest"). It is not part of the core: it is a plain JavaScript site layer package that an
editor installs from one `.mrsplugin` file.

## Play

1. Install: `mrstudio plugin pack samples/plugins/weather-the-city` and open the file with the editor's
   **Insert, Plugin…** (or `mrstudio plugin install <file> --site <table>`).
2. Turn it on from the controller. It works out where water gathers and where the sun is hottest on this
   table (a minute or so on a slow computer).
3. Each phone opens the layer and taps the map to join. Districts split the table between the players.
4. **Start a game** (or it starts by itself 30 s after the first player joins).
5. Six years. Each year: a forecast, 22 s to play cards on your district, the weather lands, then income.

| Card | Cost | Helps with |
| --- | --- | --- |
| 🌳 Tree | 10 | heat (grows over two years), birds |
| 💧 Rain garden | 15 | cloudbursts, birds |
| ☀️ Solar | 40 | earns more in sunny years, more on sunny roofs |
| 🏠 Renovate | 50 | energy price spikes, +2 health |

Events: cloudburst, heatwave, energy price spike, sunny year. The first year is gentle; the last brings rain
and heat together. The healthiest district wins; the coins break ties.

## Any table

Nothing is written for a place. Each building gets traits from the kernels on this table: flooding from the
stormwater depth around it, heat from the sun on the ground around it, roof sun from the sun on its roof, each
as a share of the table's own range. Districts are balanced by building area. Without a kernel the game falls
back to building sizes and says so on the controller.

## Files

- `rules.js` the game, pure and deterministic (seeded by the start time, so every window agrees)
- `traits.js` building traits from kernel fields
- `table.js` the table: districts, weather from the real kernels, cards, birds, coins, fireworks
- `board.js` the controller's scoreboard; `phone.js` each player's coins and cards
- `art.js` sprites drawn on canvases; `sound.js` music and effects synthesised with Web Audio (no files)
- `test/` `node --test samples/plugins/weather-the-city/test/*.test.mjs` (includes a fairness simulation)

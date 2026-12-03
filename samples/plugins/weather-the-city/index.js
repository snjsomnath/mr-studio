// Weather the city (#948): a planning game for the table, as a plugin. Keep your district healthy
// through six years of weather, spending your coins wisely. It is a plain site layer package
// (#680): no build step. The SDK is the app's own, `globalThis.MRStudio.sdk`.
import { table } from './table.js';
import { board } from './board.js';
import { phonePanel } from './phone.js';

export default {
  table,
  hero: board,
  phone: phonePanel,
};

// Promise checks for the code that runs in the windows (#264): a promise nobody awaits or
// catches is how errors end up invisible (#259, #260). `void promise` says on purpose; a
// `.catch()` should report or say why it ignores. Run with `pnpm lint`.
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', '**/target/**', 'packages/**/*.js', 'packages/**/*.cjs', 'packages/**/*.mjs', 'apps/studio/src-tauri/gen/**', 'sites/**', 'samples/**', 'docs/**'] },
  // The plain JavaScript no type check reads (#544): the app's own pages, the scripts the
  // shell puts into windows, and the scripts that build and release. A name that does not
  // exist, or one nobody uses, is an error here because nothing else would say so.
  {
    files: ['apps/studio/ui/**/*.js', 'apps/studio/src-tauri/src/**/*.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.browser } },
    rules: { 'no-undef': 'error', 'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', vars: 'local' }] },
  },
  // The Displays and settings window loads several files into one page: these names come from launcher.js.
  {
    files: ['apps/studio/ui/colour.js', 'apps/studio/ui/calibration.js', 'apps/studio/ui/updates.js', 'apps/studio/ui/cli.js', 'apps/studio/ui/licence.js'],
    languageOptions: { globals: { $: 'readonly', el: 'readonly', invoke: 'readonly', showError: 'readonly' } },
  },
  {
    files: ['scripts/**/*.mjs', 'scripts/**/*.cjs', '*.mjs', 'packages/*/scripts/**/*.mjs', 'apps/studio/*.mjs'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } }, // the end-to-end scripts hold code that runs in the page
    rules: { 'no-undef': 'error', 'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }] },
  },
  // Other tools' directives (`no-var` for a global declaration) stay without complaint.
  { linterOptions: { reportUnusedDisableDirectives: 'off' } },
  {
    files: ['packages/runtime/src/**/*.ts', 'packages/sdk/src/**/*.ts', 'packages/layers/*/src/**/*.ts', 'packages/dashboard/src/**/*.ts', 'packages/mcp/src/**/*.ts', 'packages/join/src/**/*.ts'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: {
      '@typescript-eslint/no-floating-promises': ['error', { ignoreVoid: true }],
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: { arguments: false, attributes: false } }],
    },
  },
  // No new function over 200 lines of code (#1145): one that long holds several jobs and is where
  // changes go wrong. The files below each still hold one from before the rule; take a file off
  // the list when its long function is split, and never add one.
  {
    files: ['packages/*/src/**/*.ts', 'packages/layers/*/src/**/*.ts', 'apps/studio/ui/**/*.js', 'apps/studio/src-tauri/src/**/*.js'],
    rules: { 'max-lines-per-function': ['error', { max: 200, skipBlankLines: true, skipComments: true }] },
  },
  {
    files: [
      'packages/dashboard/src/widgets/chart.ts',
      'packages/dashboard/src/widgets/map.ts',
      'packages/layers/basemap/src/index.ts',
      'packages/layers/cars/src/index.ts',
      'packages/layers/coolpaths/src/index.ts',
      'packages/layers/fieldwalk/src/hero.ts',
      'packages/layers/isovist/src/index.ts',
      'packages/layers/plan/src/index.ts',
      'packages/layers/sunlight/src/hero.ts',
      'packages/layers/sunlight/src/index.ts',
      'packages/layers/transit/src/index.ts',
      'packages/layers/wind/src/hero.ts',
      'packages/mcp/src/server.ts',
      'packages/mcp/src/site.ts',
      'packages/runtime/src/controller/control-widgets.ts',
      'packages/runtime/src/controller/controller.ts',
      'packages/runtime/src/editor/builder/builder-interaction.ts',
      'packages/runtime/src/editor/builder/builder-look.ts',
      'packages/runtime/src/editor/builder/builder-motion.ts',
      'packages/runtime/src/editor/editor.ts',
      'packages/runtime/src/editor/data/feed-dialog.ts',
      'packages/runtime/src/editor/builder/new-layer.ts',
      'packages/runtime/src/editor/pages/pages-editor.ts',
      'packages/runtime/src/editor/ribbon/ribbon-commands.ts',
      'packages/runtime/src/phone/field-phone.ts',
      'packages/runtime/src/main.ts',
      'packages/runtime/src/present/playback.ts',
      'packages/runtime/src/shared/recipe-player.ts',
      'packages/runtime/src/table/table.ts',
      'packages/sdk/src/draw/controller-map.ts',
    ],
    rules: { 'max-lines-per-function': 'off' },
  },
  // The MCP server is driven by an LLM with nobody watching and writes into people's table folders:
  // it reads site.json and layer.json through their types (#543), not as loose objects.
  { files: ['packages/mcp/src/**/*.ts'], rules: { '@typescript-eslint/no-explicit-any': 'error' } },
);

# __NAME__

A layer of this site with its own code, written as plain JavaScript. MR Studio loads `index.js`
as it is: there is no build step, and no Node is needed on any computer.

- `layer.json`: name, controls, tools and controller panels (docs/contracts/layer.md)
- `index.js`: what it draws on the table (`table`) and in its custom panels (`panel`). It is an
  ES module that default-exports the layer. The SDK is `globalThis.MRStudio.sdk`, with the same
  functions as `@mrstudio/sdk`. It may import other `.js` files beside it with relative paths.
- `locales/sv.json`: its words in Swedish

Edit `index.js` and reload the table to see the change. When a table with this layer is opened
on another computer, MR Studio asks before it runs the code, as for any layer with code (#506).
For TypeScript and a bundler, make the layer with `mrstudio layer new <id>` instead.

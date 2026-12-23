# Releasing MR Studio

A release is made when Sanjay asks for one (#1221). Merges to `main` collect until then, each built as a preview to try first. Nobody tags or writes notes by hand.

1. A pull request adds a release note to `changes/` (below). CI fails without one. Its "Desktop app" run builds the installers too: `bash scripts/install-latest-mac.sh --pr <number>` installs that build on a Mac, to try it before merging.
2. When it merges, the "Desktop app" workflow runs the checks (unless the pull request's own head already passed them with the same files) and builds `main` as a **preview**: the installers are attached to the run and nothing is released. `bash scripts/install-latest-mac.sh --main` installs the newest preview on a Mac. The notes keep waiting in `changes/`. (Both need the GitHub command line signed in once: `brew install gh && gh auth login`.)
3. To release, run the "Desktop app" workflow on `main` with **release** ticked (Actions › Desktop app › Run workflow, or `gh api -X POST repos/snjsomnath/mr-studio/actions/workflows/desktop.yml/dispatches -f ref=main -F 'inputs[release]=true'`). It first runs the same checks a pull request gets (`ci.yml`) on that commit. Only when they pass does it go on (#505). Those checks run the site, host and command line tests on Windows and macOS as well as Linux, open tables as earlier versions saved them, and turn every core layer on in three browser engines, failing by the layer's name (#514). After the installer is built, the built program is started on the sample table and must answer and draw a window (`scripts/launch-check.mjs`), or nothing is published. When they fail, nothing is released: the notes wait in `changes/`, and the run's summary says so under "Nothing was released".
4. It then turns the notes waiting in `changes/` into the next version: it raises `version` under `[workspace.package]` in `Cargo.toml` (with `Cargo.lock` and the `package.json` files), adds the version's section to [CHANGELOG.md](../CHANGELOG.md), removes the notes, commits "Release vX.Y.Z" to `main` and tags it.
5. The same run builds the Windows installer and the macOS dmg from that tag and publishes the GitHub release, with the notes and their screenshots, and the MCP server of the same version (`mrstudio-mcp.mjs`, and `mr-studio.mcpb` for Claude Desktop). Once switched on, it also publishes the server to npm and the MCP Registry (below).
6. Installed apps see it the next time they start: Home shows **What's new**.

`node scripts/release.mjs pending` prints the version the waiting notes would make. `node scripts/release.mjs apply` does step 3 on your computer, if you ever need to.

## Writing a release note

One file per pull request, `changes/<short-name>.md`:

```markdown
---
bump: minor
issues: 195, 230
---
### Street life at rest

Walkers on the footways, cyclists on the cycleways and warm streetlights along the main streets, while nobody touches the controller.

![Street life on the table at rest](docs/screenshots/195-at-rest.png)
```

- `bump`: `minor` for something new (the default), `patch` for a fix only, `none` for a change nobody running a table notices (docs, CI, tests). `major` only on purpose. The biggest bump among the waiting notes decides the next version.
- `issues` (optional): the issues the pull request closes. They are linked after the title.
- `breaking` (optional): one sentence of what stops working the way it did and what people must do, for example `breaking: Tables saved by this version do not open in older versions; update the app on every computer.` Breaking changes are listed first, and the app shows them in red before anyone updates.
- `audience` (optional, #593): `developers` for a change only people who write layers or build MR Studio notice, such as the SDK's types or the command line. It stays in the changelog and the app's full notes under **For developers**, and Home's What's new does not show it as a tile. Write everything else for the people who make and run tables.
- The `###` line is the title the app shows on Home next to the first picture. Write it for the people who run a table, in their words.
- Every `###` feature in a note people see needs a picture under it, fixes too: Home shows each one as a tile, and a tile without a picture only shows its version (#1229). The check fails otherwise. Notes with `bump: none` or `audience: developers` need none.
- Pictures are paths from the repository root, usually `docs/screenshots/<issue>-<what>.png`, committed in the same pull request. The check fails if a picture is missing. In the published notes they become links to the tagged commit, so they keep working. Keep each under 1 MB (CI's size guard fails bigger ones, #738). Other screenshots for the pull request go on the `screenshots` branch, not in `docs/screenshots` (CONTRIBUTING.md).
- A pull request with several separate changes may add several notes.

## What people with the app installed see

The app asks GitHub for the published releases a few seconds after it starts (this can be turned off on the Updates tab). The request carries nothing about the computer or its user.

- **Home** shows a What's new card when a newer version exists: which version, how many releases newer it is, and each new feature as a tile with its first picture. A tile opens the full notes at that feature. **Download** opens this computer's installer (the Windows setup or the macOS dmg) in the browser. After an update, Home shows what the running version brought, once, until "Put away".
- **Settings, Updates** has the same notes, breaking changes first in a red box, and the build stamp: the version, the commit and the date it was built.
- Drafts and pre-releases are never offered.

Installing stays by hand: run the downloaded installer. On a Mac, `bash scripts/install-latest-mac.sh` does it in one command: it downloads the latest release's dmg, quits MR Studio if it is running, replaces `/Applications/MR Studio.app` and clears the download quarantine, so the app opens without right click, Open. Give it a tag (`bash scripts/install-latest-mac.sh v0.15.0`) to install that release instead. Use it before a test session. Tables are not touched. It also links `/usr/local/bin/mrstudio` to the command inside the app, so a new Terminal finds `mrstudio` (it asks for the password once if that folder needs it; `--no-cli` skips it). The installers are not code-signed, so Windows SmartScreen asks once ("More info", "Run anyway"), and on macOS the first open is right click, Open.

## Publishing the MCP server

After each release, the `publish-mcp` job (`.github/workflows/mcp-publish.yml`) builds `@mrstudio/mcp` from the release tag and **stages** it on npm. A staged version is not public: a maintainer approves it, with two-factor authentication, before anyone can install it. Once it is approved, the same workflow lists it in the [MCP Registry](https://registry.modelcontextprotocol.io) as `io.github.snjsomnath/mr-studio`, with the npm package and the release's Claude Desktop extension. The `.mcpb` on the GitHub release does not wait for any of this.

**After each release**

1. On [npmjs.com](https://www.npmjs.com), click your avatar, then **Packages**, **@mrstudio/mcp**, and the **Staged Packages** tab (or run `npm stage list @mrstudio/mcp`).
2. Check the version matches the release, then **Approve** and enter your 2FA code (or `npm stage approve <stage-id>`).
3. On GitHub, **Actions**, **MCP publish**, **Run workflow**: the release tag (for example `v0.14.0`) and step `registry`. It lists that version in the MCP Registry.

**Setting it up (once)**

1. On npmjs.com, create the free organisation `mrstudio` (the `@mrstudio` scope). Turn on two-factor authentication for your account.
2. Make a granular access token with read and write access to the `mrstudio` organisation (no 2FA bypass needed: staging does not ask for 2FA). In the repository's settings, under Secrets and variables, Actions, add it as the secret `NPM_TOKEN`, and add the variable `MCP_PUBLISH` set to `true`.
3. After the first version exists, replace the token with a trusted publisher, so no long-lived token is needed: **@mrstudio/mcp**, **Settings**, **Trusted publishing**, **GitHub Actions**. Organization or user `snjsomnath`, repository `mr-studio`, workflow filename `desktop.yml`, and allow only stage publish. Add a second one with workflow filename `mcp-publish.yml`, for runs started by hand. Then delete the `NPM_TOKEN` secret, and under **Settings**, **Publishing access**, choose "Require two-factor authentication and disallow tokens".
4. The MCP Registry needs no key: it signs in with the workflow's GitHub identity, which owns the `io.github.snjsomnath/` names.

To stage a release that is already out, run **MCP publish** by hand with its tag and step `both` (or `stage`). A version already on npm is skipped, so re-running is safe. To stop, set `MCP_PUBLISH` to anything else.

## Installing in place (optional, not set up)

The app can also install an update itself and restart, if releases are signed with an updater key. It is not set up, and nothing above needs it. If it is wanted later:

1. Make the key pair: `pnpm --filter @mrstudio/studio exec tauri signer generate -w ~/.tauri/mr-studio.key`, with a password.
2. In the repository's settings, under Secrets and variables, Actions, add the secrets `TAURI_SIGNING_PRIVATE_KEY` (the key file) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, and the variable `MRS_UPDATER_PUBKEY` (the `.pub` file).
3. From then on, releases carry signed update files and `latest.json`, and the Home button reads "Update to x" and installs. Copies installed before that need one manual install. If the key is lost, installed copies need one manual install of a build made with a new key.

## Older site files

`site.json` carries a `format` number, and the app reads one format (`crates/mrs-site/src/format.rs`). A site saved by a newer version than the app is refused with a message that says to update the app. An older site is refused too. Format 3 tables were converted once with `mrstudio convert` in 0.88, and the converter was removed after that (#1124). A future format change ships its converter for as long as tables still need it, and its release note says so under `breaking`.

The script has tests of its own (`pnpm test:release`, run in CI): change them with it.

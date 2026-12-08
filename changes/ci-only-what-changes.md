---
bump: none
audience: developers
---
### Pull requests run only the checks their files need

A new first job, "What this change needs" (`scripts/ci-scope.mjs`), reads which files a pull request changes and skips the checks those files cannot break. A pull request with only release notes, read-me pages or docs pictures runs just "Release note and docs"; a guide page also rebuilds the runtime (Help is built from the docs); Rust crates skip the MCP server; the MCP server alone skips Rust, the browsers and the installers. The Windows and macOS installers are built on a pull request only when it changes what goes into the app. A file no rule names, a change to the checks themselves, and every push to main or a version tag still run everything.

The release run's "Already checked on its pull request" job now finds the merged pull request through GitHub, so squash merges also skip the second run of the checks, not only merge commits. As before, a pull request that was behind main is checked again in full, because the merged files differ from what was tested.

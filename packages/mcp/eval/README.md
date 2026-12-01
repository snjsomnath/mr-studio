# MR Studio MCP eval set

Fifteen real tasks, written the way a table's author would say them (#862). The set tells us
whether a change to the MCP server, its tool descriptions or the MR Studio skill actually helped.

| File | What |
| --- | --- |
| `tasks.json` | The tasks. The five marked `holdout` are never looked at while tuning descriptions or the skill; run them only to confirm a change |
| `run.mjs` | Runs tasks through Claude Code in headless mode, each in a fresh workspace: a copy of `sites/sample` as the folder `district`, and `samples/kit` (with its broken files) as `inbox/` |
| `check.mjs` | Scores the runs: each task's checks on the files left behind and on the reply, plus tool calls, tool errors, tokens, cost and time. Writes `results.json` and `summary.md` |
| `results/` | Summaries of recorded runs, to compare against |

## Run it

```sh
pnpm install && pnpm mcp                     # builds packages/mcp/dist/mrstudio-mcp.mjs
cargo build -p mrs-cli --release              # the command line: imports and validate
node packages/mcp/eval/run.mjs --tasks tuning            # or holdout, all, or t05-vote,t13-3d
node packages/mcp/eval/run.mjs --tasks tuning --skill    # with the MR Studio skill in the system prompt
node packages/mcp/eval/run.mjs --arm cli --tasks tuning  # files and the mrstudio command line instead of the MCP
node packages/mcp/eval/check.mjs packages/mcp/eval/runs/<date>
```

`claude` must be logged in. The default model is Sonnet (`--model` to change it), with one run
per task. The tuning set costs about $1.30 and the whole set about $2. Nothing can be posted:
GitHub is a dead address and `gh` is a stub that fails, so nothing reaches GitHub.
Fetching from OpenStreetMap may be blocked where it runs (it is in the cloud), so t01 checks that
Claude asks for buildings instead of needing them.

The checks are deliberately concrete (a layer exists with this name, a step has hour 18, nothing
was written for a 3 km-off file, a request draft exists for voting). When a check fails, read the
run's `stream.jsonl` before changing the task: a failure is either the server's or the check's.

## Results so far (2026-12-01, Sonnet)

| Set-up | Tasks | Passed all checks | Tool calls | Tool errors | Tokens | Cost |
| --- | --- | --- | --- | --- | --- | --- |
| Server 0.75.1, no skill | the 10 tuning tasks | 9 | 96 | 15 | 2.98 M | $1.64 |
| With the skill, and import_data showing columns | the 10 tuning tasks | 10 | 63 | 3 | 1.87 M | $1.27 |
| Server 0.75.1, no skill | all 15 | 14 | 111 | 17 | 3.49 M | $1.88 |
| Twelve task tools (#863), with the skill | the 10 tuning tasks | 10 | 48 | 2 | 1.16 M | $0.95 |
| Twelve task tools (#863), with the skill | the 5 hold-out tasks | 5 | 21 | 1 | 0.50 M | $0.27 |

Most baseline errors were the model reaching for a file reader or a shell it does not have in a
chat app, to see a file's columns. The skill says what to use instead, and `import_data` now
reports the columns without writing anything. The two changes were measured together. t04 was
first a hold-out task. Its baseline failure led to the `import_data` change, so it is now a
tuning task, and t13 took its place in the hold-out set.

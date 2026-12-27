# Contributing

## Develop

```sh
npm install
npm run check   # Biome lint and format, then typecheck; npm run fix applies fixes
npm test
pi -e .         # try the working copy in pi
```

Behavior is specified in [docs/spec.md](docs/spec.md) and looks in [docs/ux.md](docs/ux.md); a change to either updates the doc in the same change.

## How it works

- Each subagent is a `Run` (`src/run.ts`) driving a `pi --mode rpc` child that lives only while the run is active. Every launch bumps a generation counter, so a replaced process's late events can't touch the current launch; that's what keeps a resume racing a stop, or a steer racing the end of a run, safe.
- The extension (`src/index.ts`) snapshots each report into an outbox when its run settles, since a resume would replace the result; a stopped run queues none, since whoever stopped it already knows. `subagent_start_and_wait` takes its run's report from it, finding its launch's by its `done` promise; otherwise reports are flushed at the parent's next `turn_end` boundary, which follows the step's tool calls so a script's call has already taken its own, or with the wake once it's idle. A finished run stays in the widget until an `agent_settled` finds its report gone from the outbox, so the turn that read it has ended; changing how reports are delivered changes how long rows stay.
- The reminder after a compaction is built when it's delivered, at `turn_end` or `before_agent_start`, not sent from `session_compact`: pi would hold it until after the step's reports, when what it says is running may have finished.
- Runs are recorded in the parent session as `basic-subagent` custom entries, a record at start then patches with status changes, and merged by id on `session_start` to restore them. A settle patch also records the report's file under a key that a later patch marks delivered, so a reopened session sends exactly the reports the parent missed. A report a tool call took is marked once the turn ends, when the call's result is in the session. A report delivered at a boundary is marked in the boundary's own entries, so it commits with the notification; if another extension drops them, the report is requeued at the next `turn_start` or `agent_settled`. Patches also carry the run's metrics for the UI.
- Renderers draw from tool `details` and arguments, never from the text the model reads, so that text stands on its own in modes that render nothing. The widget reads current runs; tool and report renderers draw only their saved results.
- Everything a model reads (tool descriptions, results, errors, reports, and the subagents' role prompt) is in `src/prompts.ts`, so it can be reviewed as a whole; run failure reasons stay in `src/run.ts`.
- Launch flags are computed per launch in `launchArgs()`.

## Tests

- `test/run.test.ts` and `test/extension.test.ts` drive a scripted fake pi (`test/fake-pi.mjs`), which can stage races and misbehaving children that a real pi won't produce on demand.
- `test/pi.test.ts` runs the real pi from `devDependencies` with a scripted model (`test/faux-provider.ts`), so it fails when pi's RPC protocol or extension API drifts from what the fake assumes.

## Dependencies

- pi provides `@earendil-works/*` and `typebox` at runtime, so they're `peerDependencies` (`*`) and `devDependencies`, never `dependencies`: a bundled copy would bypass pi's module mapping.
- `devDependencies` use caret ranges; `package-lock.json` pins what CI installs. Dependabot opens weekly grouped updates, and patch and minor ones merge on their own once CI passes.
- CI runs only the latest Node, since pi users mostly run current Node on their own machines. `@types/node` stays on the major of pi's minimum Node (`engines`), so the typecheck catches newer APIs instead.

## Release

Run `npm version <patch|minor|major>` and `git push --follow-tags`. The tag's workflow checks that it matches `package.json`, publishes to npm with trusted publishing, and creates the GitHub release with notes that [git-cliff](https://git-cliff.org) builds from the commit subjects since the previous tag (`cliff.toml`), so commits follow the conventions in [AGENTS.md](AGENTS.md#commits). Preview the next release's notes with `npx git-cliff --unreleased --strip all`.

### Trusted publishing

The npm package authorizes GitHub Actions through a trusted publisher:

- Owner: `parshap`
- Repository: `pi-basic-subagents`
- Workflow filename: `publish.yml`
- Environment: none
- Allow `npm publish`: enabled

Publishing uses OIDC; no npm token secret is required. If this configuration is recreated, complete a successful automated publish within two days before it expires.

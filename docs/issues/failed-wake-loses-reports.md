# A wake that pi fails to start loses its reports

> **open — further research** (raised 2026-12-16). If pi can't start the run that an idle parent's notification triggers, the reports never reach the model, and a reopened session won't resend them. Not seen in practice.

## Situation

An idle parent gets its reports as one custom message sent with `triggerTurn: true`, which starts its turn ([spec §3](../spec.md#3-reports)). `deliver()` in `src/index.ts` records the reports delivered, then sends. pi saves the message only once the run starts. If preparing the run throws first (pi 1.10: in `_prepareRun`, the compaction check or `before_agent_start` setup), pi catches the rejection and reports an extension error, and the message is never saved.

## What is wrong

The reports are marked delivered but aren't in the conversation. The model never sees them, and a reopened session skips them as delivered. The report files are still on disk.

## How it shows

- An extension error from `<runtime>` on event `send_message`.
- A subagent's widget row turns completed, but no report block appears and the agent doesn't respond.
- Workaround: have the agent read `<parent session file without .jsonl>/<id>-<key>.md`, or `subagent_message` the subagent to report again.

## Fixes considered

- Append the reports with `triggerTurn: false`, then start the turn with a hidden custom message (`display: false`), as `pi-subagent-manager` does. Costs a filler message in the model's context every wake, hands other extensions' `before_agent_start` a meaningless trigger, and lets the pre-run compaction check summarize the reports before the model reads them.
- Record delivery only once the notification starts a run, requeuing otherwise. pi fires `turn_start` before the starting message's `message_end`, so the existing requeue would duplicate it; telling our run from a later one relies on pi passing `details` through by identity.

## Related

- [spec §3](../spec.md#3-reports)
- [research memo](../research/2026-12-16-mid-turn-reports.md)
- `deliver()` in `src/index.ts`

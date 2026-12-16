# Delivering reports to a busy parent

> **Status: settled (2026-12-16).** Prompted by GPT parents that told subagents to write their reports to files and polled those files with `sleep` loops, then got the real report in a wake after they'd acted on it. Outcome: reports reach a busy parent at the end of its step ([spec §3](../spec.md#3-reports)). Findings are as of the date and are not updated.

## Question

Why do GPT models, and not Claude, route around our report delivery, how do Codex and Claude Code deliver results to a parent that's still working, and how can one behavior suit both model families?

## Findings

**What the GPT parent did** (a web-access-mcp session, 2026-12-16, `openai-codex/gpt-6.3-astra`). It started reviewers with "Save your concise verdict … in `/tmp/…/${name}.md`", asked running ones by `subagent_message` to save theirs "so I can act on it during the offline test run", then polled with `for i in {1..12}; do test -s …; sleep 3; done` between other steps while its own background `npm run check` ran. Before that, it searched codemode's API for a way to wait on a running subagent and found none. Our results said "Its report starts a new turn after you end yours": true, and read as "unreachable while you work", which a model unwilling to end its turn routes around.

**Codex** (openai/codex `179e18d`, 2026-12-14, `codex-rs/core/src`) delivers results mid-turn:

- A finished child's result goes to the parent's mailbox without triggering a turn (`agent/control/completion.rs`, `trigger_turn: false`).
- While the turn hasn't given its final answer (`MailboxDeliveryPhase::CurrentTurn`), queued mail joins the next model request after a tool step (`accept_mailbox_delivery_for_current_turn`, `session/turn.rs`). Unless `DeferMailboxPreemption` is on, arriving mail can also cut a streaming step short, denying its remaining tool calls.
- After the final answer, mail waits for the next turn. An idle parent is woken only with `wake_on_agent_messages`.
- `wait_agent` (v2) waits for any mailbox activity or user steer and returns only a summary; content comes through the mailbox. "Call wait_agent very sparingly."

**Claude Code** (2.1.282, strings from the installed binary) also delivers mid-turn. Task notifications are queued with `priority: "next"`; after each tool batch the query loop folds queued commands up to that priority into the running turn (`getCommandsByMaxPriority("next")`, "absorbed_mid_turn"). An idle session is woken. The model is told "If it exits while you are still working you will be notified" and "If the only work left is waiting for a background task … end your turn now … Do not poll, sleep, or re-read its output." Long leading `sleep` commands are blocked. The [October memo](2026-10-20-subagent-waiting.md)'s "queued for the next turn" doesn't hold for this version.

**Why only GPT showed it.** Both harnesses train the same expectation: results arrive while the model works. They differ only when waiting is all that's left. Claude learned to end its turn and be woken, which holding reports until idle happens to reward. GPT learned to keep the turn open (`wait_agent`, "wait for them before yielding"), so holding reports until idle left it no in-harness way to get them.

## What we did with it

- Queued reports join the parent at the end of each completed step, through pi's `turn_end` boundary, which follows the step's tool calls. A step that ended the turn continues it for one request rather than waking it later. Aborted and failed steps leave them queued. An idle parent is still woken, as in Claude Code, by the notification itself: pi 1.2 runs `before_agent_start` for a run a custom message starts, which retires the user-message wake prompt.
- One wording for every report, in every result that launches or resumes a run: it arrives on its own, between steps or as a new turn, so don't sleep or poll; if waiting is all that's left, end the turn. No model-specific behavior.
- "Still running" moved from the wake prompt into the notification, so mid-turn deliveries name the rest of a batch too.
- Not adopted: Codex's preemption of a streaming step (pi's boundary is the end of the step), and Codex's default of not waking an idle parent.
- pi's `sendMessage` steer was considered and rejected: a steer queued after the loop's last poll is cleared at run end, and the outbox would already have marked it delivered. The `turn_end` boundary commits the message with the step instead.

## Shelf life

The pattern (deliver between steps, wake when idle, one instruction not to poll) matches both reference harnesses and should last. Versions, flags, and verbatim wording will drift.

## Sources

- openai/codex at `179e18d246cca3aa83927f0d91f0a4437204ebb6` (2026-12-14): `agent/control/completion.rs`, `session/turn.rs`, `session/input_queue.rs`, `state/turn.rs`, `tools/handlers/multi_agents_spec.rs`.
- Claude Code `@anthropic-ai/claude-code` 2.1.282, strings from the native linux-x64 binary.
- pi `@earendil-works/pi-coding-agent` 1.10.0: `agent-session.js` (`sendCustomMessage`, `_dispatchTurnEndBoundary`) and `pi-agent-core` `agent-loop.js`, `agent.js`.

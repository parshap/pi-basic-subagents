// Everything a model reads from this extension, in one place so it can be reviewed and edited as a whole.
// Run failure reasons, which are diagnostics, stay in run.ts.

import type { Report } from "./render.ts";
import type { RunView, Status } from "./run.ts";

/** How every report reaches the model, said wherever it decides what's next. */
const ARRIVES = "on its own, between your steps or as a new turn";
/** Holding a report back would only prompt a model to wait for it some other way, such as polling a file. */
const NO_WAIT = "Don't sleep or poll for it; if waiting is all that's left, end your turn.";

// Tools and parameters.

export const descriptions = {
	start: (maxConcurrent: number) =>
		[
			"Start a subagent: a fresh pi session with your tools, skills, and project context, but not this conversation.",
			`It returns at once, and its report arrives on its own when it finishes. At most ${maxConcurrent} run at once.`,
		].join(" "),
	startAndWait:
		"Like subagent_start, but resolves with its report. A subagent still running when the script ends is stopped. The user can't talk to you until the script ends, so use it only when the script needs the report; otherwise use subagent_start.",
	message:
		"Send a message to a subagent. A running one gets it after its current step; a finished or stopped one resumes with its history and reports again.",
	stop: "Stop a running subagent. subagent_message resumes it.",
	prompt: "All the subagent sees: the goal, relevant context, constraints, and what to report.",
	description: "3-5 words, for display.",
	model: 'Model as "provider/id" with optional ":thinking". Defaults to the current model.',
};

// Tool results and errors. Each says what happens next, so the model doesn't wait to find out.

export const results = {
	// Right where the model decides what's next; a description alone doesn't stop the reflexive wait.
	started: (id: string) => `Started ${id}. Its report arrives ${ARRIVES}. ${NO_WAIT}`,
	/** `finished` is the status of a report the model hasn't had yet: it may not know the run had finished. */
	sent: (id: string, resumed: boolean, finished?: Status) => {
		const head = finished
			? `Resumed ${id}, which had ${finished}. Each report`
			: `${resumed ? "Resumed" : "Sent to"} ${id}. Its report`;
		return `${head} arrives ${ARRIVES}. ${NO_WAIT}`;
	},
	stop: (id: string, status: Status, queued: boolean) => {
		const tail =
			status === "stopped" ? ". subagent_message resumes it." : queued ? `. Its report arrives ${ARRIVES}.` : ".";
		return `${id}: ${status}${tail}`;
	},
};

export const errors = {
	modelNotAllowed: (models: string[]) => `Model not allowed. Allowed models: ${models.join(", ") || "none"}.`,
	atCapacity: (max: number) => `${max} subagents are already running. Try again after a report arrives.`,
	cancelled: (id: string) => `Cancelled; ${id} stopped. subagent_message resumes it.`,
	unknownId: (id: string) => `Unknown subagent id: ${id}`,
};

// Reports.

/** A stopped run's result. */
export const STOPPED = "(Stopped. subagent_message resumes it.)";
/** The result of a run the parent session's exit cut short. */
export const INTERRUPTED = "(Stopped when the parent session ended. subagent_message resumes it.)";

/**
 * A report as the model reads it, without the metrics the UI shows. The transcript path is left out too:
 * the JSONL would flood its context. A failed run keeps its context, so the model can ask it what it has.
 */
export function formatReport(r: Report): string {
	const head = `${r.id} (${r.description}) ${r.status}`;
	const text = r.result !== undefined ? `${head}\n\n${r.result}` : head;
	return r.status === "failed" ? `${text}\n\nsubagent_message resumes it.` : text;
}

/** `compacted`: the context was compacted, so the model may have lost what it launched and how reports arrive. */
export function notification(reports: Report[], running: RunView[], compacted: boolean): string {
	const parts = reports.map(formatReport);
	// Said outright: only some of a batch's reports is when a model reaches for a wait.
	if (running.length) {
		const names = running.map((r) => (compacted ? `${r.id} (${r.description})` : r.id)).join(", ");
		parts.push(`Still running: ${names}.${compacted ? ` Each report arrives ${ARRIVES}. ${NO_WAIT}` : ""}`);
	}
	return `<subagent_notification>\n${parts.join("\n\n---\n\n")}\n</subagent_notification>`;
}

/** Appended to a truncated result; `file` holds the full report, when it could be written. */
export function truncationNote(shown: number, total: number, file: string | undefined): string {
	const rest = file ? `in ${file}` : "the last message in the transcript";
	return `[Result truncated to ${shown} of ${total} lines. The full text is ${rest}.]`;
}

/** A report reduced to where to read it, for the ones a reopened session missed, which could be many. */
export const briefReport = (file: string, lines: number) => `Report: ${file} (${lines} line${lines === 1 ? "" : "s"})`;

const ROLE_PROMPT = `You are a subagent. Your first message is a task from another agent.

Complete the task. Then, respond with a concise report covering what was done and any key findings and evidence. Others may be working in this directory; don't undo changes you didn't make.

You can't ask questions mid-task. If you need input and a reasonable guess exists: make it, note the assumption, keep working. When truly stuck, stop and report what's needed.`;

/** Appended to every subagent's system prompt. One without the subagent tools would otherwise improvise its own. */
export const rolePrompt = (canDelegate: boolean) =>
	canDelegate
		? ROLE_PROMPT
		: `${ROLE_PROMPT}\n\nYou can't delegate. Do the work yourself; don't start other agents through a shell or other tools.`;

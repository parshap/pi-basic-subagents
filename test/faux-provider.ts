// A scripted model for test/pi.test.ts, loaded into the real pi with -e (and inherited by its subagents).
import {
	type AssistantMessage,
	fauxAssistantMessage,
	fauxProvider,
	fauxToolCall,
	getCurrentSystemPrompt,
	type TranscriptContext,
} from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const text = (content: unknown): string =>
	typeof content === "string"
		? content
		: Array.isArray(content)
			? content.map((c) => (c.type === "text" ? c.text : "")).join("")
			: "";

const call = (name: string, args: Parameters<typeof fauxToolCall>[1]) =>
	fauxAssistantMessage(fauxToolCall(name, args), { stopReason: "toolUse" });

/** In the prompt, and in the summary that replaces it: start a busy subagent, then work until reminded of it. */
const COMPACT = "compact mid-turn";

/**
 * The parent awaits a subagent in a codemode script, which also starts and stops one in the background,
 * then starts another directly and ends its turn. Once it has that report, it starts a third and keeps
 * working until that report arrives between its steps, then repeats all three. A subagent answers its brief.
 */
function respond(context: TranscriptContext): AssistantMessage {
	const messages = context.messages as { role: string; content: unknown }[];
	if (getCurrentSystemPrompt(context.messages).includes("You are a subagent")) {
		const brief = text(messages.find((m) => m.role === "user")?.content);
		if (brief === "busy" && messages.at(-1)?.role === "user") return call("bash", { command: "sleep 60" });
		return fauxAssistantMessage(`pong: ${brief}`);
	}
	const results = messages.filter((m) => m.role === "toolResult");
	const notes = messages.filter((m) => text(m.content).startsWith("<subagent_notification>"));
	const start = { description: "echo" };
	if (text(messages.find((m) => m.role === "user")?.content).includes(COMPACT)) {
		if (notes.length > 0) return fauxAssistantMessage(`parent saw: ${text(notes[0].content)}`);
		if (results.length === 0) return call("subagent_start", { ...start, prompt: "busy" });
		if (results.length > 20) return fauxAssistantMessage("parent saw: no reminder");
		return call("bash", { command: "echo working" });
	}
	if (results.length === 0) {
		const code = [
			`const r = await tools.subagent_start_and_wait(${JSON.stringify({ ...start, prompt: "scripted" })});`,
			`const { id } = await tools.subagent_start(${JSON.stringify({ ...start, prompt: "background" })});`,
			"const { status } = await tools.subagent_stop({ id });",
			'return r.result + " " + status;',
		].join("\n");
		return call("codemode", { code });
	}
	if (results.length === 1) return call("subagent_start", { ...start, prompt: "direct" });
	if (notes.length === 0) return fauxAssistantMessage("started");
	if (notes.length === 1) {
		if (results.length === 2) return call("subagent_start", { ...start, prompt: "mid-turn" });
		if (results.length > 50) return fauxAssistantMessage("no report mid-turn");
		return call("bash", { command: "sleep 0.2" }); // Other work.
	}
	const before = messages[messages.indexOf(notes[1]) - 1];
	return fauxAssistantMessage(
		`parent saw: ${text(results[0].content)} | ${text(notes[0].content)} | after ${before.role}: ${text(notes[1].content)}`,
	);
}

export default function (pi: ExtensionAPI) {
	const faux = fauxProvider({ provider: "faux", models: [{ id: "faux-1" }] });
	faux.setResponses(Array(100).fill(respond));
	pi.registerProvider(faux.provider);

	// The test's settings put every context over the threshold. Compact once, keeping only the last step, as
	// server-side compaction does: here, the step after the launch.
	let compacted = false;
	pi.on("session_before_compact", ({ branchEntries, preparation }) => {
		const steps = branchEntries.filter((e) => e.type === "message" && e.message.role === "assistant");
		if (compacted || steps.length < 2) return { cancel: true };
		compacted = true;
		const { tokensBefore } = preparation;
		return { compaction: { summary: COMPACT, firstKeptEntryId: steps.at(-1)!.id, tokensBefore } };
	});
}

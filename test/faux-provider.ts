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

/**
 * The parent awaits a subagent in a codemode script, which also starts and stops one in the background,
 * then starts another directly and ends its turn. Once it has that report, it starts a third and keeps
 * working until that report arrives between its steps, then repeats all three. A subagent answers its brief.
 */
function respond(context: TranscriptContext): AssistantMessage {
	const messages = context.messages as { role: string; content: unknown }[];
	if (getCurrentSystemPrompt(context.messages).includes("You are a subagent")) {
		const brief = text(messages.find((m) => m.role === "user")?.content);
		return fauxAssistantMessage(`pong: ${brief}`);
	}
	const results = messages.filter((m) => m.role === "toolResult");
	const notes = messages.filter((m) => text(m.content).startsWith("<subagent_notification>"));
	const start = { description: "echo" };
	const call = (name: string, args: Parameters<typeof fauxToolCall>[1]) =>
		fauxAssistantMessage(fauxToolCall(name, args), { stopReason: "toolUse" });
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
}

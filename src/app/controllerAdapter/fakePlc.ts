import type { TSignals } from "../domain/signal.domain";

// -----how the light answers a command
export type TControllerResponse = "ACK" | "NACK" | "OFFLINE" | "DELAYED_ACK";

// -----reply function type
type TReplyHandler = (
	junctionId: string,
	commandId: string,
	reply: "ACK" | "NACK",
) => void;

// -----engine reply function (set when server starts)
let sendReply: TReplyHandler | null = null;

// -----answer setting of every junction light (no setting = normal ACK)
const responses = new Map<
	string,
	{ response: TControllerResponse; delayMs: number }
>();

// -------saving engine reply function
const onReply = (handler: TReplyHandler) => {
	sendReply = handler;
};

// -------setting how the light of a junction answers (from controller ack API)
const setResponse = (
	junctionId: string,
	response: TControllerResponse,
	delayMs: number,
) => {
	responses.set(junctionId, { response, delayMs });
};

// -------fake light: getting command and answering by its setting
const sendCommand = (
	junctionId: string,
	commandId: string,
	signals: TSignals,
) => {
	const setting = responses.get(junctionId) ?? {
		response: "ACK",
		delayMs: 0,
	};

	// ------offline light, command lost and no answer
	if (setting.response === "OFFLINE") {
		console.log("[fake light] offline, command lost");
		return;
	}

	// ------showing signals
	console.log(`[fake light] ${JSON.stringify(signals)}`);

	// ------NACK light refuses, others say ACK
	const reply = setting.response === "NACK" ? "NACK" : "ACK";

	// ------answer after 300ms (delayed ACK after its own delay)
	const afterMs = setting.response === "DELAYED_ACK" ? setting.delayMs : 300;

	setTimeout(() => {
		sendReply?.(junctionId, commandId, reply);
	}, afterMs);
};

// -------fail safe: light shows all red by itself, no answer
const sendFailSafe = (signals: TSignals) => {
	console.log(`[fake light] fail safe ${JSON.stringify(signals)}`);
};

export const fakePlc = {
	onReply,
	setResponse,
	sendCommand,
	sendFailSafe,
};

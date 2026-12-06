import type { TSignals } from "../domain/signal.domain";

// -----reply function type
type TReplyHandler = (
	junctionId: string,
	commandId: string,
	reply: "ACK" | "NACK",
) => void;

// -----engine reply function (set when server starts)
let sendReply: TReplyHandler | null = null;

// -------saving engine reply function
const onReply = (handler: TReplyHandler) => {
	sendReply = handler;
};

// -------fake light: showing signals in console and sending ACK after 300ms
const sendCommand = (
	junctionId: string,
	commandId: string,
	signals: TSignals,
) => {
	// ------showing signals
	console.log(`[fake light] ${JSON.stringify(signals)}`);

	// ------sending ACK to engine after 300ms
	setTimeout(() => {
		sendReply?.(junctionId, commandId, "ACK");
	}, 300);
};

export const fakePlc = {
	onReply,
	sendCommand,
};

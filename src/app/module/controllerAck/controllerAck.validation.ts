import z from "zod";

// -----controller ack validation
export const controllerAckSchema = z.strictObject({
	junction_id: z
		.string("junction_id must be a string")
		.trim()
		.min(1, "junction_id is required"),
	response: z.enum(["ACK", "NACK", "OFFLINE", "DELAYED_ACK"], {
		error: "response must be ACK, NACK, OFFLINE or DELAYED_ACK",
	}),
	delay_ms: z
		.number("delay_ms must be a number")
		.int("delay_ms must be a whole number")
		.min(0, "delay_ms can't be negative")
		.max(60000, "delay_ms can't be more than 60000")
		.optional(),
});

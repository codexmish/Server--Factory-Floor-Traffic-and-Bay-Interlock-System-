import httpStatus from "http-status";
import { JunctionMode } from "../../../generated/prisma/enums";
import { fakePlc } from "../../controllerAdapter/fakePlc";
import { prisma } from "../../lib/prisma";
import { signalEngine } from "../../runtime/signalEngine";
import { AppError } from "../../utils/appError";
import type { IControllerAck } from "./controllerAck.interface";

// -------controller ack services (setting how the light answers)
const setControllerResponseServices = async (payload: IControllerAck) => {
	// ------checking junction exist or not
	const junction = await prisma.junction.findUnique({
		where: {
			id: payload.junction_id,
		},
	});

	if (!junction) {
		throw new AppError(httpStatus.NOT_FOUND, "Junction not found");
	}

	// ------delay only for DELAYED_ACK (default 5000ms)
	const delayMs =
		payload.response === "DELAYED_ACK" ? (payload.delay_ms ?? 5000) : 0;

	// ------setting how the fake light answers from now
	fakePlc.setResponse(junction.id, payload.response, delayMs);

	// ------message of this setting
	let message = `Controller will answer ${payload.response}`;
	if (payload.response === "OFFLINE") {
		message = "Controller is OFFLINE, it will not answer";
	}
	if (payload.response === "DELAYED_ACK") {
		message = `Controller will answer ACK after ${delayMs} ms`;
	}

	// ------audit log entry
	await prisma.auditLog.create({
		data: {
			junctionId: junction.id,
			eventType: "CONTROLLER_RESPONSE_SET",
			mode: junction.mode,
			actor: "CONTROLLER",
			message: message,
			details: {
				response: payload.response,
				delayMs: delayMs,
			},
		},
	});

	// ------light answers ACK again, degraded junction starts recovery
	const recoveryStarted =
		payload.response === "ACK" && junction.mode === JunctionMode.DEGRADED;

	if (recoveryStarted) {
		await signalEngine.recoverJunction(junction.id);
	}

	return {
		message: recoveryStarted ? `${message}, recovery started` : message,
		data: {
			junction_id: junction.id,
			response: payload.response,
			delay_ms: delayMs,
			recovery_started: recoveryStarted,
		},
	};
};

export const controllerAckServices = {
	setControllerResponseServices,
};

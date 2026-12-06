import httpStatus from "http-status";
import { Prisma } from "../../../generated/prisma/client";
import {
	TelemetryEventType,
	TelemetryOutcome,
	VehicleStatus,
} from "../../../generated/prisma/enums";
import { decideTelemetryOutcome } from "../../domain/telemetry.domain";
import { prisma } from "../../lib/prisma";
import { signalEngine } from "../../runtime/signalEngine";
import { AppError } from "../../utils/appError";
import { ITelemetryEvent } from "./telemetry.interface";

// -------telemetry event services
const createTelemetryEventServices = async (payload: ITelemetryEvent) => {
	// ------checking junction exist or not
	const junction = await prisma.junction.findUnique({
		where: {
			id: payload.junction_id,
		},
	});

	if (!junction) {
		throw new AppError(httpStatus.NOT_FOUND, "Junction not found");
	}

	// ------checking this junction has that direction or not
	if (!junction.directions.includes(payload.direction)) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`${junction.name} has no ${payload.direction} direction`,
		);
	}

	// ------checking same event already came or not
	const oldEvent = await prisma.telemetryEvent.findUnique({
		where: {
			eventId: payload.event_id,
		},
	});

	if (oldEvent) {
		return {
			isDuplicate: true,
			event: oldEvent,
		};
	}

	// ------checking vehicle's saved info in this junction
	const vehicle = await prisma.vehicle.findUnique({
		where: {
			junctionId_vehicleId: {
				junctionId: payload.junction_id,
				vehicleId: payload.vehicle_id,
			},
		},
	});

	// -----domain engine decides what will happen
	const { outcome, status } = decideTelemetryOutcome(
		vehicle,
		payload.event_type,
		payload.sequence_no,
	);

	const occurredAt = new Date(payload.timestamp);

	// -----vehicle row changes (always remember the newest sequence_no)
	let vehicleUpdate: Prisma.VehicleUpdateInput = {
		lastSequenceNo: payload.sequence_no,
	};

	if (
		outcome === TelemetryOutcome.APPLIED &&
		status === VehicleStatus.WAITING
	) {
		// ------vehicle joined the queue (again)
		vehicleUpdate = {
			...vehicleUpdate,
			status: status,
			direction: payload.direction,
			vehicleType: payload.vehicle_type,
			arrivedAt: occurredAt,
			clearedAt: null,
		};
	}

	if (
		outcome === TelemetryOutcome.APPLIED &&
		status === VehicleStatus.CLEARED
	) {
		// ------vehicle left the queue
		vehicleUpdate = {
			...vehicleUpdate,
			status: status,
			clearedAt: occurredAt,
		};
	}

	const result = await prisma.$transaction(async (tx) => {
		// --------first time this vehicle seen in this junction
		if (!vehicle) {
			await tx.vehicle.create({
				data: {
					junctionId: payload.junction_id,
					vehicleId: payload.vehicle_id,
					direction: payload.direction,
					vehicleType: payload.vehicle_type,
					status: status,
					lastSequenceNo: payload.sequence_no,
					arrivedAt: status === VehicleStatus.WAITING ? occurredAt : null,
					clearedAt: status === VehicleStatus.CLEARED ? occurredAt : null,
				},
			});
		}

		// --------vehicle seen before (stale event changes nothing)
		if (vehicle && outcome !== TelemetryOutcome.STALE_IGNORED) {
			await tx.vehicle.update({
				where: {
					id: vehicle.id,
				},
				data: vehicleUpdate,
			});
		}

		// --------saving the event (event_id is @id, so same event can't save twice)
		const event = await tx.telemetryEvent.create({
			data: {
				eventId: payload.event_id,
				junctionId: payload.junction_id,
				eventType: payload.event_type,
				vehicleId: payload.vehicle_id,
				vehicleType: payload.vehicle_type,
				direction: payload.direction,
				sequenceNo: payload.sequence_no,
				outcome: outcome,
				occurredAt: occurredAt,
			},
		});

		// --------audit log entry
		const action =
			payload.event_type === TelemetryEventType.VEHICLE_ARRIVED
				? "arrived at"
				: "cleared from";

		await tx.auditLog.create({
			data: {
				junctionId: payload.junction_id,
				eventType: payload.event_type,
				direction: payload.direction,
				mode: junction.mode,
				actor: "SENSOR",
				message: `${payload.vehicle_type} ${payload.vehicle_id} ${action} ${payload.direction} (${outcome})`,
				details: {
					eventId: payload.event_id,
					vehicleId: payload.vehicle_id,
					vehicleType: payload.vehicle_type,
					sequenceNo: payload.sequence_no,
					outcome: outcome,
				},
			},
		});

		return event;
	});

	// ------vehicle queue changed, telling signal engine to check the junction
	if (outcome === TelemetryOutcome.APPLIED) {
		signalEngine.notifyJunction(payload.junction_id);
	}

	return {
		isDuplicate: false,
		event: result,
	};
};

export const telemetryServices = {
	createTelemetryEventServices,
};

import z from "zod";
import {
	Direction,
	TelemetryEventType,
	VehicleType,
} from "../../../generated/prisma/enums";

// -----telemetry event validation
export const telemetryEventSchema = z.strictObject({
	event_id: z
		.string("event_id must be a string")
		.trim()
		.min(1, "event_id is required"),
	event_type: z.enum(TelemetryEventType, {
		error: "event_type must be VEHICLE_ARRIVED or VEHICLE_CLEARED",
	}),
	junction_id: z
		.string("junction_id must be a string")
		.trim()
		.min(1, "junction_id is required"),
	direction: z.enum(Direction, {
		error: "direction must be NORTH, SOUTH, EAST or WEST",
	}),
	vehicle_id: z
		.string("vehicle_id must be a string")
		.trim()
		.min(1, "vehicle_id is required"),
	vehicle_type: z.enum(VehicleType, {
		error:
			"vehicle_type must be EMERGENCY, TRUCK, FORKLIFT or EMPLOYEE_VEHICLE",
	}),
	sequence_no: z
		.number("sequence_no must be a number")
		.int("sequence_no must be a whole number")
		.min(0, "sequence_no can't be negative"),
	timestamp: z.iso.datetime({
		offset: true,
		error: "timestamp must be an ISO date like 2026-12-06T10:00:00Z",
	}),
});

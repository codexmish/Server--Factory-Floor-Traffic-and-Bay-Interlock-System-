import {
	Direction,
	TelemetryEventType,
	VehicleType,
} from "../../../generated/prisma/enums";

// -----telemetry event interface
export interface ITelemetryEvent {
	event_id: string;
	event_type: TelemetryEventType;
	junction_id: string;
	direction: Direction;
	vehicle_id: string;
	vehicle_type: VehicleType;
	sequence_no: number;
	timestamp: string;
}

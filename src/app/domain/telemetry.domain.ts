import {
	TelemetryEventType,
	TelemetryOutcome,
	VehicleStatus,
} from "../../generated/prisma/enums";

// ----- vehicle data
type TSavedVehicle = {
	status: VehicleStatus;
	lastSequenceNo: number;
} | null;

// -------deciding telemetry result
export const decideTelemetryOutcome = (
	savedVehicle: TSavedVehicle,
	eventType: TelemetryEventType,
	sequenceNo: number,
) => {
	// ------old or out of order event, newer info already saved
	if (savedVehicle && sequenceNo <= savedVehicle.lastSequenceNo) {
		return {
			outcome: TelemetryOutcome.STALE_IGNORED,
			status: savedVehicle.status,
		};
	}

	if (eventType === TelemetryEventType.VEHICLE_ARRIVED) {
		// ------already waiting, same vehicle can't join queue twice
		if (savedVehicle?.status === VehicleStatus.WAITING) {
			return {
				outcome: TelemetryOutcome.IGNORED,
				status: VehicleStatus.WAITING,
			};
		}

		return {
			outcome: TelemetryOutcome.APPLIED,
			status: VehicleStatus.WAITING,
		};
	}

	// ------VEHICLE_CLEARED
	if (savedVehicle?.status === VehicleStatus.WAITING) {
		return {
			outcome: TelemetryOutcome.APPLIED,
			status: VehicleStatus.CLEARED,
		};
	}

	return {
		outcome: TelemetryOutcome.IGNORED,
		status: VehicleStatus.CLEARED,
	};
};

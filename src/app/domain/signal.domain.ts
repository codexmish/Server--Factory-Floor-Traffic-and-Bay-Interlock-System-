import {
	type Direction,
	JunctionMode,
	SignalStage,
	VehicleType,
} from "../../generated/prisma/enums";

// -----signal color of every direction, like { NORTH: "GREEN", SOUTH: "RED" }
export type TSignals = Record<string, "RED" | "YELLOW" | "GREEN">;

// -----waiting vehicle data
export type TWaitingVehicle = {
	direction: Direction;
	vehicleType: VehicleType;
	arrivedAt: Date | null;
};

// -----junction data needed for decision
export type TJunctionNow = {
	directions: Direction[];
	stage: SignalStage;
	activeDirection: Direction | null;
	nextDirection: Direction | null;
	manualDirection: Direction | null; // -----operator's manual green direction (null = no manual)
	stageStartedAt: Date | null; // -----current stage start time (set after ACK)
	lastGreenAt: Record<string, Date>; // -----last green time of every direction
	yellowMs: number;
	allRedMs: number;
	minGreenMs: number;
	maxGreenMs: number;
};

// -----decision result
export type TNextStep =
	| { action: "WAIT" } // -----do nothing
	| { action: "CHECK_LATER"; afterMs: number } // -----check again after afterMs
	| {
			action: "CHANGE"; // -----change the signal
			stage: SignalStage;
			direction: Direction | null;
			nextDirection: Direction | null;
			reason: string;
	  };

// -----manual override (saved in junction.manualOverride)
export type TManualOverride = {
	direction: Direction;
	operatorId: string;
	expiresAt: string;
};

// -----operator command
export type TOperatorCommand =
	| {
			command: "MANUAL_GREEN_REQUEST";
			direction: Direction;
			operatorId: string;
			durationMs: number;
	  }
	| {
			command: "RETURN_TO_AUTOMATIC";
			operatorId: string;
	  };

// -----command result (accepted or rejected)
export type TCommandDecision =
	| {
			accepted: true;
			manualOverride: TManualOverride | null;
			startRecovery: boolean;
			message: string;
	  }
	| {
			accepted: false;
			message: string;
	  };

// -----vehicle priority
const PRIORITY: Record<VehicleType, number> = {
	EMERGENCY: 4,
	TRUCK: 3,
	FORKLIFT: 2,
	EMPLOYEE_VEHICLE: 1,
};

// -------making signal colors (active direction gets the color, others red)
export const makeSignals = (
	directions: Direction[],
	stage: SignalStage,
	activeDirection: Direction | null,
) => {
	let color: "GREEN" | "YELLOW" | "RED" = "RED";
	if (stage === SignalStage.GREEN) color = "GREEN";
	if (stage === SignalStage.YELLOW) color = "YELLOW";

	const signals: TSignals = {};
	for (const direction of directions) {
		signals[direction] = direction === activeDirection ? color : "RED";
	}

	return signals;
};

// -------checking signals are safe or not
export const isSafeSignals = (signals: TSignals) => {
	// ------north and south can't be green together
	if (signals.NORTH === "GREEN" && signals.SOUTH === "GREEN") return false;
	// ------east and west can't be green together
	if (signals.EAST === "GREEN" && signals.WEST === "GREEN") return false;

	// ------only one direction can be green or yellow at a time
	const moving = Object.values(signals).filter((color) => color !== "RED");
	return moving.length <= 1;
};

// -------checking stage change order (green, yellow, all red, green)
export const isAllowedChange = (from: SignalStage, to: SignalStage) => {
	if (from === SignalStage.GREEN) return to === SignalStage.YELLOW;
	if (from === SignalStage.YELLOW) return to === SignalStage.ALL_RED;
	return to === SignalStage.GREEN;
};

// -------direction score
// -------score = vehicles x 10 + top priority x 15 + wait seconds (max 120) + 1000 if no green for 90s
export const getScore = (
	vehicles: TWaitingVehicle[],
	lastGreenAt: Date,
	now: Date,
) => {
	// ------no waiting vehicle, score 0
	if (vehicles.length === 0) return 0;

	// ------highest priority of waiting vehicles
	const topPriority = Math.max(
		...vehicles.map((vehicle) => PRIORITY[vehicle.vehicleType]),
	);

	// ------oldest vehicle wait time in seconds (max 120)
	const oldestArrival = Math.min(
		...vehicles.map((vehicle) => (vehicle.arrivedAt ?? now).getTime()),
	);
	const waitSeconds = Math.min(
		Math.max(0, Math.floor((now.getTime() - oldestArrival) / 1000)),
		120,
	);

	// ------no green for 90 seconds, gets bonus
	const isStarving = now.getTime() - lastGreenAt.getTime() > 90 * 1000;

	return (
		vehicles.length * 10 +
		topPriority * 15 +
		waitSeconds +
		(isStarving ? 1000 : 0)
	);
};

// -------deciding next signal step (only rules, no database)
export const decideNextStep = (
	junction: TJunctionNow,
	vehicles: TWaitingVehicle[],
	now: Date,
): TNextStep => {
	// ------score of one direction
	const scoreOf = (direction: Direction) =>
		getScore(
			vehicles.filter((vehicle) => vehicle.direction === direction),
			junction.lastGreenAt[direction],
			now,
		);

	// ------highest score direction (null if nobody waiting)
	const bestOf = (directions: Direction[]) => {
		let best: Direction | null = null;
		let bestScore = 0;

		for (const direction of directions) {
			const score = scoreOf(direction);
			if (score > bestScore) {
				best = direction;
				bestScore = score;
			}
		}

		return best;
	};

	// ------first waiting emergency vehicle
	const emergency = vehicles.find(
		(vehicle) => vehicle.vehicleType === VehicleType.EMERGENCY,
	);

	// ------current stage running time
	const runningMs = junction.stageStartedAt
		? now.getTime() - junction.stageStartedAt.getTime()
		: Number.POSITIVE_INFINITY;

	// ------yellow stage
	if (junction.stage === SignalStage.YELLOW) {
		// --------yellow time not over, check again later
		if (runningMs < junction.yellowMs) {
			return { action: "CHECK_LATER", afterMs: junction.yellowMs - runningMs };
		}

		// --------yellow time over, go all red
		return {
			action: "CHANGE",
			stage: SignalStage.ALL_RED,
			direction: null,
			nextDirection: junction.nextDirection,
			reason: "Yellow time over",
		};
	}

	// ------all red stage
	if (junction.stage === SignalStage.ALL_RED) {
		// --------all red time not over, check again later
		if (runningMs < junction.allRedMs) {
			return { action: "CHECK_LATER", afterMs: junction.allRedMs - runningMs };
		}

		// --------choosing next green direction (emergency, manual, planned direction, highest score)
		let next = bestOf(junction.directions);
		if (junction.nextDirection && scoreOf(junction.nextDirection) > 0) {
			next = junction.nextDirection;
		}
		if (junction.manualDirection) {
			next = junction.manualDirection;
		}
		if (emergency) {
			next = emergency.direction;
		}

		// --------nobody waiting, stay all red
		if (!next) {
			return { action: "WAIT" };
		}

		// --------reason of this green
		let reason = `Score ${scoreOf(next)}`;
		if (next === junction.manualDirection) reason = "Manual green request";
		if (emergency) reason = "Emergency vehicle";

		// --------next direction goes green
		return {
			action: "CHANGE",
			stage: SignalStage.GREEN,
			direction: next,
			nextDirection: null,
			reason,
		};
	}

	// ------green stage
	const active = junction.activeDirection as Direction;

	// ------making yellow step for active direction
	const goYellow = (next: Direction, reason: string): TNextStep => ({
		action: "CHANGE",
		stage: SignalStage.YELLOW,
		direction: active,
		nextDirection: next,
		reason,
	});

	// ------checking emergency vehicle in active direction or not
	const emergencyHere = vehicles.some(
		(vehicle) =>
			vehicle.direction === active &&
			vehicle.vehicleType === VehicleType.EMERGENCY,
	);
	// ------emergency vehicle in another direction, go yellow now (min green skipped)
	if (emergency && !emergencyHere) {
		return goYellow(
			emergency.direction,
			`Emergency vehicle at ${emergency.direction}`,
		);
	}

	// ------emergency vehicle passing, stay green
	if (emergencyHere) {
		return { action: "WAIT" };
	}

	// ------manual green request
	if (junction.manualDirection) {
		// --------manual direction is green, stay green until manual ends
		if (active === junction.manualDirection) {
			return { action: "WAIT" };
		}

		// --------min green time not over, check again later
		if (runningMs < junction.minGreenMs) {
			return {
				action: "CHECK_LATER",
				afterMs: junction.minGreenMs - runningMs,
			};
		}

		// --------go yellow, manual direction is next
		return goYellow(
			junction.manualDirection,
			`Manual green request for ${junction.manualDirection}`,
		);
	}

	// ------checking other directions have waiting vehicles or not
	const othersWaiting = vehicles.some(
		(vehicle) => vehicle.direction !== active,
	);
	// ------nobody waiting in other directions, stay green
	if (!othersWaiting) {
		return { action: "WAIT" };
	}

	// ------min green time not over, check again later
	if (runningMs < junction.minGreenMs) {
		return { action: "CHECK_LATER", afterMs: junction.minGreenMs - runningMs };
	}

	// ------highest score direction except active direction
	const best = bestOf(
		junction.directions.filter((direction) => direction !== active),
	) as Direction;

	// ------active direction queue empty, go yellow
	if (scoreOf(active) === 0) {
		return goYellow(best, `${active} queue empty`);
	}
	// ------max green time over, go yellow
	if (runningMs >= junction.maxGreenMs) {
		return goYellow(best, "Max green time reached");
	}
	// ------other direction score is higher, go yellow
	if (scoreOf(best) > scoreOf(active)) {
		return goYellow(best, `${best} score is higher`);
	}

	// ------active direction still better, check again after 1 second
	return {
		action: "CHECK_LATER",
		afterMs: Math.min(1000, junction.maxGreenMs - runningMs),
	};
};

// -------deciding operator command (accept or reject, only rules)
export const decideCommand = (
	junction: { mode: JunctionMode; manualOverride: TManualOverride | null },
	hasEmergency: boolean,
	command: TOperatorCommand,
	now: Date,
): TCommandDecision => {
	// ------manual override still running or not (time over = not running)
	const manual =
		junction.manualOverride && new Date(junction.manualOverride.expiresAt) > now
			? junction.manualOverride
			: null;

	// ------return to automatic
	if (command.command === "RETURN_TO_AUTOMATIC") {
		// --------degraded junction: controller must confirm all red first (recovery)
		if (junction.mode === JunctionMode.DEGRADED) {
			return {
				accepted: true,
				manualOverride: null,
				startRecovery: true,
				message: "Junction is DEGRADED, recovery started",
			};
		}

		// --------no manual override running, nothing to end
		if (!manual) {
			return {
				accepted: true,
				manualOverride: null,
				startRecovery: false,
				message: "No manual override running, junction stays automatic",
			};
		}

		// --------ending manual override (any operator can, it is always safe)
		return {
			accepted: true,
			manualOverride: null,
			startRecovery: false,
			message: `Manual override for ${manual.direction} ended, back to automatic`,
		};
	}

	// ------manual green not allowed while degraded
	if (junction.mode === JunctionMode.DEGRADED) {
		return {
			accepted: false,
			message: "Junction is DEGRADED, manual green is not allowed",
		};
	}

	// ------manual green not allowed while emergency vehicle waiting
	if (hasEmergency) {
		return {
			accepted: false,
			message: "Emergency vehicle in progress, manual green is not allowed",
		};
	}

	// ------another operator's manual override is running (first one wins)
	if (manual && manual.operatorId !== command.operatorId) {
		return {
			accepted: false,
			message: `Manual override already running by ${manual.operatorId} for ${manual.direction}`,
		};
	}

	// ------new manual override (same operator can change or extend own override)
	const expiresAt = new Date(now.getTime() + command.durationMs);

	return {
		accepted: true,
		manualOverride: {
			direction: command.direction,
			operatorId: command.operatorId,
			expiresAt: expiresAt.toISOString(),
		},
		startRecovery: false,
		message: `Manual green for ${command.direction} accepted until ${expiresAt.toISOString()}`,
	};
};

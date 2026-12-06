import { randomUUID } from "node:crypto";
import { type Junction, Prisma } from "../../generated/prisma/client";
import {
	ControllerStatus,
	type Direction,
	JunctionMode,
	SignalStage,
	VehicleStatus,
	VehicleType,
} from "../../generated/prisma/enums";
import { fakePlc } from "../controllerAdapter/fakePlc";
import {
	decideNextStep,
	isAllowedChange,
	isSafeSignals,
	makeSignals,
	type TSignals,
} from "../domain/signal.domain";
import { prisma } from "../lib/prisma";

// -----command waiting for ACK (saved in junction.pendingCommand)
type TPendingCommand = {
	commandId: string;
	signals: TSignals;
};

// -----audit log data
type TLog = {
	eventType: string;
	message: string;
	direction?: Direction | null;
};

// -----timer of every junction (one timer per junction)
const timers = new Map<string, NodeJS.Timeout>();

// -------setting timer (old timer of this junction is removed)
const setTimer = (junctionId: string, afterMs: number, job: () => void) => {
	clearTimeout(timers.get(junctionId));
	timers.set(junctionId, setTimeout(job, Math.max(0, afterMs)));
};

// -------signal name for log message, like "NORTH GREEN" or "ALL_RED"
const lightName = (stage: SignalStage, direction: Direction | null) => {
	return direction ? `${direction} ${stage}` : stage;
};

// -------showing engine error in console (server keeps running)
const logError = (error: Error) => {
	console.error(`[signal engine] ${error.message}`);
};

// -------saving junction changes with audit log (only if version is same)
const saveJunction = async (
	junction: Junction,
	changes: Prisma.JunctionUpdateManyMutationInput,
	log: TLog,
) => {
	return prisma.$transaction(async (tx) => {
		// --------updating junction if version not changed
		const result = await tx.junction.updateMany({
			where: {
				id: junction.id,
				version: junction.version,
			},
			data: {
				...changes,
				version: {
					increment: 1,
				},
			},
		});

		// --------version changed, someone else saved first
		if (result.count === 0) {
			return false;
		}

		// --------audit log entry
		await tx.auditLog.create({
			data: {
				junctionId: junction.id,
				eventType: log.eventType,
				direction: log.direction ?? null,
				mode: (changes.mode as JunctionMode | undefined) ?? junction.mode,
				actor: "ENGINE",
				message: log.message,
			},
		});

		return true;
	});
};

// -------getting junction from database
const getJunction = (junctionId: string) => {
	return prisma.junction.findUnique({
		where: {
			id: junctionId,
		},
	});
};

// -------waking up engine for a junction
const notifyJunction = (junctionId: string) => {
	step(junctionId).catch(logError);
};

// -------checking junction and doing next step
const step = async (junctionId: string): Promise<void> => {
	// ------getting junction
	const junction = await getJunction(junctionId);

	// ------junction degraded or waiting for ACK, do nothing
	if (
		!junction ||
		junction.mode === JunctionMode.DEGRADED ||
		junction.pendingCommand
	) {
		return;
	}

	// ------getting waiting vehicles (oldest first)
	const vehicles = await prisma.vehicle.findMany({
		where: {
			junctionId,
			status: VehicleStatus.WAITING,
		},
		orderBy: {
			arrivedAt: "asc",
		},
		select: {
			direction: true,
			vehicleType: true,
			arrivedAt: true,
		},
	});

	// ------emergency vehicle waiting = EMERGENCY mode, otherwise AUTOMATIC
	const mode = vehicles.some(
		(vehicle) => vehicle.vehicleType === VehicleType.EMERGENCY,
	)
		? JunctionMode.EMERGENCY
		: JunctionMode.AUTOMATIC;

	// ------mode changed, saving new mode and checking again
	if (mode !== junction.mode) {
		await saveJunction(
			junction,
			{ mode },
			{
				eventType: "MODE_CHANGED",
				message: `Mode changed ${junction.mode} → ${mode}`,
			},
		);
		return step(junctionId);
	}

	// ------last green time of every direction (never green = junction create time)
	const savedGreenAt = junction.lastServedAt as Record<string, string>;
	const lastGreenAt: Record<string, Date> = {};
	for (const direction of junction.directions) {
		lastGreenAt[direction] = savedGreenAt[direction]
			? new Date(savedGreenAt[direction])
			: junction.createdAt;
	}

	// ------domain decides next step
	const next = decideNextStep(
		{ ...junction, lastGreenAt },
		vehicles,
		new Date(),
	);

	// ------check again later with timer
	if (next.action === "CHECK_LATER") {
		setTimer(junctionId, next.afterMs, () => notifyJunction(junctionId));
	}

	// ------changing signal
	if (next.action === "CHANGE") {
		await changeLight(
			junction,
			next.stage,
			next.direction,
			next.nextDirection,
			next.reason,
		);
	}
};

// -------changing signal (safety check, saving desired signals, sending command to light)
const changeLight = async (
	junction: Junction,
	stage: SignalStage,
	direction: Direction | null,
	nextDirection: Direction | null,
	reason: string,
): Promise<void> => {
	// ------making new signal colors
	const signals = makeSignals(junction.directions, stage, direction);

	// ------unsafe change, stopping here
	if (!isAllowedChange(junction.stage, stage) || !isSafeSignals(signals)) {
		throw new Error(`Unsafe change blocked: ${junction.stage} → ${stage}`);
	}

	// ------new command
	const command: TPendingCommand = {
		commandId: randomUUID(),
		signals,
	};

	// ------saving desired signals and pending command (actual signals change after ACK)
	const saved = await saveJunction(
		junction,
		{
			stage,
			activeDirection: direction,
			nextDirection,
			desiredSignals: signals,
			pendingCommand: command,
			stageStartedAt: null,
		},
		{
			eventType: "SIGNAL_COMMAND_SENT",
			direction,
			message: `${lightName(stage, direction)} command sent (${reason})`,
		},
	);

	// ------someone else saved first, checking again with new data
	if (!saved) {
		return step(junction.id);
	}

	// ------sending command to light
	sendToLight(junction, command);
};

// -------sending command to light and starting ACK timer
const sendToLight = (junction: Junction, command: TPendingCommand) => {
	// ------no ACK in time, junction goes degraded
	setTimer(junction.id, junction.ackTimeoutMs, () => {
		onAckTimeout(junction.id, command.commandId).catch(logError);
	});

	// ------sending command to fake light
	fakePlc.sendCommand(junction.id, command.commandId, command.signals);
};

// -------light reply (ACK or NACK)
const onControllerReply = async (
	junctionId: string,
	commandId: string,
	reply: "ACK" | "NACK",
) => {
	// ------getting junction and its pending command
	const junction = await getJunction(junctionId);
	const pending = junction?.pendingCommand as TPendingCommand | null;

	if (!junction) {
		return;
	}

	// ------reply of an old command (late reply), only saving it in audit log
	if (!pending || pending.commandId !== commandId) {
		await prisma.auditLog.create({
			data: {
				junctionId,
				eventType: "CONTROLLER_REPLY_IGNORED",
				mode: junction.mode,
				actor: "CONTROLLER",
				message: `Late ${reply} ignored (no command waiting for it)`,
				details: {
					commandId,
				},
			},
		});
		return;
	}

	// ------NACK, junction goes degraded (light is online but refused)
	if (reply === "NACK") {
		await goDegraded(
			junction,
			"Controller rejected the command (NACK)",
			ControllerStatus.ONLINE,
		);
		return;
	}

	// ------ACK, saving last green time of active direction
	const now = new Date();
	const lastServedAt = {
		...(junction.lastServedAt as Record<string, string>),
	};
	if (junction.stage === SignalStage.GREEN && junction.activeDirection) {
		lastServedAt[junction.activeDirection] = now.toISOString();
	}

	// ------actual signals, stage start time and light online
	const changes: Prisma.JunctionUpdateManyMutationInput = {
		actualSignals: pending.signals,
		pendingCommand: Prisma.DbNull,
		stageStartedAt: now,
		controllerStatus: ControllerStatus.ONLINE,
		lastServedAt,
	};
	let log: TLog = {
		eventType: "CONTROLLER_ACK",
		direction: junction.activeDirection,
		message: `Controller confirmed ${lightName(junction.stage, junction.activeDirection)} (ACK)`,
	};

	// ------ACK of recovery command, junction back to AUTOMATIC
	if (junction.mode === JunctionMode.DEGRADED) {
		changes.mode = JunctionMode.AUTOMATIC;
		changes.degradedReason = null;
		log = {
			eventType: "RECOVERED",
			message: "Controller confirmed ALL_RED (ACK), back to AUTOMATIC",
		};
	}

	// ------saving changes
	const saved = await saveJunction(junction, changes, log);

	// ------checking junction again for next step
	if (saved) {
		await step(junctionId);
	}
};

// -------no ACK in time
const onAckTimeout = async (junctionId: string, commandId: string) => {
	// ------getting junction and its pending command
	const junction = await getJunction(junctionId);
	const pending = junction?.pendingCommand as TPendingCommand | null;

	// ------ACK already came, nothing to do
	if (!junction || !pending || pending.commandId !== commandId) {
		return;
	}

	// ------junction goes degraded (light gave no answer = offline)
	await goDegraded(
		junction,
		`No ACK from controller in ${junction.ackTimeoutMs} ms`,
		ControllerStatus.OFFLINE,
	);
};

// -------degraded mode: all signals red and engine stops for this junction
const goDegraded = async (
	junction: Junction,
	reason: string,
	controllerStatus: ControllerStatus,
) => {
	// ------stopping junction timer
	clearTimeout(timers.get(junction.id));

	// ------all red signals
	const signals = makeSignals(junction.directions, SignalStage.ALL_RED, null);

	// ------saving degraded mode and all red (no yellow, safety first)
	const saved = await saveJunction(
		junction,
		{
			mode: JunctionMode.DEGRADED,
			degradedReason: reason,
			controllerStatus,
			stage: SignalStage.ALL_RED,
			activeDirection: null,
			nextDirection: null,
			desiredSignals: signals,
			pendingCommand: Prisma.DbNull,
			stageStartedAt: null,
		},
		{
			eventType: "DEGRADED",
			message: `DEGRADED: ${reason}. All signals RED`,
		},
	);

	// ------light goes all red by itself (fail safe, no answer needed)
	if (saved) {
		fakePlc.sendFailSafe(signals);
	}
};

// -------recovery: light confirms all red, then junction goes back to AUTOMATIC
const recoverJunction = async (junctionId: string) => {
	// ------getting junction
	const junction = await getJunction(junctionId);

	// ------only degraded junction, and not already recovering
	if (
		!junction ||
		junction.mode !== JunctionMode.DEGRADED ||
		junction.pendingCommand
	) {
		return;
	}

	// ------all red command
	const command: TPendingCommand = {
		commandId: randomUUID(),
		signals: makeSignals(junction.directions, SignalStage.ALL_RED, null),
	};

	// ------saving pending command
	const saved = await saveJunction(
		junction,
		{
			pendingCommand: command,
		},
		{
			eventType: "RECOVERY_STARTED",
			message: "Controller is back, asking it to confirm ALL_RED",
		},
	);

	// ------sending all red to light (ACK = recovered)
	if (saved) {
		sendToLight(junction, command);
	}
};

// -------starting engine when server starts (every junction continues from saved state)
const start = async () => {
	// ------light replies go to onControllerReply
	fakePlc.onReply((junctionId, commandId, reply) => {
		onControllerReply(junctionId, commandId, reply).catch(logError);
	});

	// ------getting all junctions
	const junctions = await prisma.junction.findMany();

	for (const junction of junctions) {
		const pending = junction.pendingCommand as TPendingCommand | null;

		if (pending) {
			// --------ACK did not come before server stopped, sending same command again
			sendToLight(junction, pending);
		} else {
			// --------checking junction (timers continue from saved stage start time)
			notifyJunction(junction.id);
		}
	}

	console.log(`Signal engine started for ${junctions.length} junction(s)`);
};

// -----engine functions used outside this file
export const signalEngine = {
	start,
	notifyJunction,
	recoverJunction,
};

import httpStatus from "http-status";
import { Prisma } from "../../../generated/prisma/client";
import {
	Direction,
	JunctionMode,
	VehicleStatus,
} from "../../../generated/prisma/enums";
import { IQuery } from "../../interfaces";
import type { TOperatorCommand } from "../../domain/signal.domain";
import { prisma } from "../../lib/prisma";
import { signalEngine } from "../../runtime/signalEngine";
import { AppError } from "../../utils/appError";
import { ICreateJunction, IJunctionCommand } from "./junction.interface";

// -------create junction services
const createJunctionServices = async (payload: ICreateJunction) => {
	// ------checking same name already exist or not
	const isExist = await prisma.junction.findFirst({
		where: {
			name: {
				equals: payload.name,
				mode: "insensitive",
			},
		},
	});

	if (isExist) {
		throw new AppError(
			httpStatus.CONFLICT,
			"Junction with this name already exist",
		);
	}

	// -----if directions not given, all 4 directions
	const directions = payload.directions ?? [
		Direction.NORTH,
		Direction.SOUTH,
		Direction.EAST,
		Direction.WEST,
	];

	// -----new junction starts with all red (safest state)
	const allRed = Object.fromEntries(
		directions.map((direction) => [direction, "RED"]),
	);

	const result = await prisma.$transaction(async (tx) => {
		// --------creating junction
		const junction = await tx.junction.create({
			data: {
				name: payload.name,
				directions: directions,
				desiredSignals: allRed,
				actualSignals: allRed,
			},
		});

		// --------first entry of the audit log
		await tx.auditLog.create({
			data: {
				junctionId: junction.id,
				eventType: "JUNCTION_CREATED",
				mode: junction.mode,
				actor: "OPERATOR",
				message: `${junction.name} created with ${directions.join(", ")}`,
				details: {
					directions: directions,
				},
			},
		});

		return junction;
	});

	return result;
};

// -------get all junctions services
const getAllJunctionsServices = async () => {
	const result = await prisma.junction.findMany({
		orderBy: {
			createdAt: "asc",
		},
		select: {
			id: true,
			name: true,
			directions: true,
			mode: true,
			stage: true,
			activeDirection: true,
			controllerStatus: true,
			createdAt: true,
			_count: {
				select: {
					vehicles: {
						where: {
							status: VehicleStatus.WAITING, // -----how many vehicles are waiting now
						},
					},
				},
			},
		},
	});

	return result;
};

// -------get single junction services
const getSingleJunctionServices = async (id: string) => {
	// ------checking junction exist or not
	const junction = await prisma.junction.findUnique({
		where: {
			id,
		},
	});

	if (!junction) {
		throw new AppError(httpStatus.NOT_FOUND, "Junction not found");
	}

	// -----waiting vehicles of this junction (oldest first)
	const waitingVehicles = await prisma.vehicle.findMany({
		where: {
			junctionId: id,
			status: VehicleStatus.WAITING,
		},
		orderBy: {
			arrivedAt: "asc",
		},
		select: {
			vehicleId: true,
			vehicleType: true,
			direction: true,
			arrivedAt: true,
		},
	});

	// -----making queue of each direction { NORTH: { count, vehicles }, ... }
	const queues: Record<
		string,
		{ count: number; vehicles: typeof waitingVehicles }
	> = {};

	for (const direction of junction.directions) {
		const vehicles = waitingVehicles.filter(
			(vehicle) => vehicle.direction === direction,
		);

		queues[direction] = {
			count: vehicles.length,
			vehicles: vehicles,
		};
	}

	return {
		...junction,
		queues,
	};
};

// -------get junction history (audit log) services
const getJunctionHistoryServices = async (id: string, query: IQuery) => {
	// ------checking junction exist or not
	const junction = await prisma.junction.findUnique({
		where: {
			id,
		},
	});

	if (!junction) {
		throw new AppError(httpStatus.NOT_FOUND, "Junction not found");
	}

	// -----limit
	let limit = Number(query.limit) || 20;
	if (limit < 1) limit = 1;
	if (limit > 100) limit = 100;
	// -----page
	let page = Number(query.page) || 1;
	if (page < 1) page = 1;
	const skip = (page - 1) * limit;

	// -----set sort order
	const sortOrder = query.sortOrder === "asc" ? "asc" : "desc";

	// ------only this junction's log
	const andCondition: Prisma.AuditLogWhereInput[] = [{ junctionId: id }];

	// ------event type filter
	if (query.eventType) {
		andCondition.push({
			eventType: String(query.eventType).toUpperCase(),
		});
	}

	// ------direction filter
	if (query.direction) {
		const direction = String(query.direction).toUpperCase();

		if (!Object.values(Direction).includes(direction as Direction)) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"direction must be NORTH, SOUTH, EAST or WEST",
			);
		}

		andCondition.push({
			direction: direction as Direction,
		});
	}

	// ------mode filter
	if (query.mode) {
		const mode = String(query.mode).toUpperCase();

		if (!Object.values(JunctionMode).includes(mode as JunctionMode)) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"mode must be AUTOMATIC, MANUAL, EMERGENCY or DEGRADED",
			);
		}

		andCondition.push({
			mode: mode as JunctionMode,
		});
	}

	// -----finding logs
	const history = await prisma.auditLog.findMany({
		where: {
			AND: andCondition,
		},
		take: limit,
		skip: skip,
		orderBy: [
			{ createdAt: sortOrder },
			{ id: sortOrder }, // -----same time logs stay in saved order
		],
	});

	// -----total number of logs
	const total = await prisma.auditLog.count({
		where: {
			AND: andCondition,
		},
	});

	return {
		data: history,
		meta: {
			page,
			limit,
			total,
			totalPages: Math.ceil(total / limit),
		},
	};
};

// -------junction command services (manual green or back to automatic)
const sendJunctionCommandServices = async (
	id: string,
	payload: IJunctionCommand,
) => {
	// ------checking junction exist or not
	const junction = await prisma.junction.findUnique({
		where: {
			id,
		},
	});

	if (!junction) {
		throw new AppError(httpStatus.NOT_FOUND, "Junction not found");
	}

	// ------checking this junction has that direction or not
	if (payload.direction && !junction.directions.includes(payload.direction)) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`${junction.name} has no ${payload.direction} direction`,
		);
	}

	// ------making operator command
	const command: TOperatorCommand =
		payload.command === "MANUAL_GREEN_REQUEST"
			? {
					command: "MANUAL_GREEN_REQUEST",
					direction: payload.direction as Direction,
					operatorId: payload.operator_id,
					durationMs: payload.duration_ms ?? 60000,
				}
			: {
					command: "RETURN_TO_AUTOMATIC",
					operatorId: payload.operator_id,
				};

	// ------engine checks rules and saves command
	const decision = await signalEngine.handleCommand(id, command);

	// ------command rejected (conflict)
	if (!decision.accepted) {
		throw new AppError(httpStatus.CONFLICT, decision.message);
	}

	return {
		message: decision.message,
		data: {
			junction_id: id,
			command: payload.command,
			manual_override: decision.manualOverride,
			recovery_started: decision.startRecovery,
		},
	};
};

export const junctionServices = {
	createJunctionServices,
	getAllJunctionsServices,
	getSingleJunctionServices,
	getJunctionHistoryServices,
	sendJunctionCommandServices,
};

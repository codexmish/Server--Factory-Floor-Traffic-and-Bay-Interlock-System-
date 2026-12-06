import httpStatus from "http-status";
import { Direction, VehicleStatus } from "../../../generated/prisma/enums";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/appError";
import { ICreateJunction } from "./junction.interface";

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

export const junctionServices = {
	createJunctionServices,
	getAllJunctionsServices,
	getSingleJunctionServices,
};

import { NextFunction, Request, Response } from "express";
import httpStatus from "http-status";
import { Prisma } from "../../generated/prisma/client";
import { AppError } from "../utils/appError";
import envConfig from "../envConfig";

export const globalErrorHandler = async (
	err: any,
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	// -----initial error res data
	let statusCode: number = httpStatus.INTERNAL_SERVER_ERROR;
	let errMessage = err.message;
	let errorName = err.name || "Internal server error";

	// -----err set for broken json body (express.json can't parse it)
	if (err.type === "entity.parse.failed") {
		statusCode = httpStatus.BAD_REQUEST;
		errMessage = "Malformed JSON body";
	}
	// -----err set for prisma error
	else if (err instanceof Prisma.PrismaClientValidationError) {
		statusCode = httpStatus.BAD_REQUEST;
		errMessage = "You have provided incorrect data type or missing data";
	} else if (err instanceof Prisma.PrismaClientKnownRequestError) {
		if (err.code === "P2002") {
			statusCode = httpStatus.CONFLICT;
			errMessage = "Duplicate key Error";
		} else if (err.code === "P2003") {
			statusCode = httpStatus.BAD_REQUEST;
			errMessage = "Foreign key constraint failed";
		} else if (err.code === "P2025") {
			statusCode = httpStatus.NOT_FOUND;
			errMessage =
				"An operation failed because it depends on one or more records that were required but not found.";
		}
	} else if (err instanceof Prisma.PrismaClientInitializationError) {
		statusCode = httpStatus.INTERNAL_SERVER_ERROR;
		errMessage = "The provided credentials for the database are invalid";
	} else if (err instanceof Prisma.PrismaClientUnknownRequestError) {
		statusCode = httpStatus.INTERNAL_SERVER_ERROR;
		errMessage = "Error occurred during query execution";
	} else if (err instanceof AppError) {
		statusCode = err.statusCode;
		errMessage = err.message;
	} else if (err instanceof Error) {
		errMessage = err.message;
	}

	// ------final err response send to client
	res.status(statusCode).json({
		success: false,
		statusCode: statusCode,
		name: errorName,
		message: errMessage,
		error: envConfig.node_env === "development" ? err.stack : "",
	});
};

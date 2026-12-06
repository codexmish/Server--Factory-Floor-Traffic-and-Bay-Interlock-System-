import z from "zod";
import { catchAsync } from "../utils/catchAsync";
import { NextFunction, Request, Response } from "express";
import httpStatus from "http-status";
import { AppError } from "../utils/appError";

// -----ZodType so object, array and union schema all work
export const zodValidation = (zodSchema: z.ZodType) => {
	return catchAsync((req: Request, res: Response, next: NextFunction) => {
		const payload = req.body ?? {};

		// -----checking data
		const result = zodSchema.safeParse(payload);
		if (!result.success) {
			const issue = result.error.issues[0];
			const field = issue.path.join(".");

			throw new AppError(
				httpStatus.BAD_REQUEST,
				field ? `${field}: ${issue.message}` : issue.message,
			);
		}

		// ----setting verified data to body
		req.body = result.data;
		next();
	});
};

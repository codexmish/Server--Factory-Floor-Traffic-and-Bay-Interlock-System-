import { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { telemetryServices } from "./telemetry.services";

// -------telemetry event controller
const createTelemetryEventController = catchAsync(
	async (req: Request, res: Response) => {
		const result = await telemetryServices.createTelemetryEventServices(
			req.body,
		);

		// -----duplicate = already processed before, so 200 (not error)
		sendResponse(res, {
			statusCode: result.isDuplicate ? httpStatus.OK : httpStatus.CREATED,
			success: true,
			message: result.isDuplicate
				? "Duplicate event, already processed"
				: `Event processed (${result.event.outcome})`,
			data: result.event,
		});
	},
);

export const telemetryControllers = {
	createTelemetryEventController,
};

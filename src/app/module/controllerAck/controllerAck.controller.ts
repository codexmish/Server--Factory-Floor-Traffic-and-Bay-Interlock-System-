import { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { controllerAckServices } from "./controllerAck.services";

// -------controller ack controller
const setControllerResponseController = catchAsync(
	async (req: Request, res: Response) => {
		const result = await controllerAckServices.setControllerResponseServices(
			req.body,
		);

		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: result.message,
			data: result.data,
		});
	},
);

export const controllerAckControllers = {
	setControllerResponseController,
};

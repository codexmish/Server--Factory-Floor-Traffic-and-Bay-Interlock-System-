import { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { junctionServices } from "./junction.services";

// -------create junction controller
const createJunctionController = catchAsync(
	async (req: Request, res: Response) => {
		const result = await junctionServices.createJunctionServices(req.body);

		sendResponse(res, {
			statusCode: httpStatus.CREATED,
			success: true,
			message: "Junction created Successfully",
			data: result,
		});
	},
);

// -------get junction list controller
const getAllJunctionsController = catchAsync(
	async (req: Request, res: Response) => {
		const result = await junctionServices.getAllJunctionsServices();

		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Junctions get Successfully",
			data: result,
		});
	},
);

// -------get single junction controller
const getSingleJunctionController = catchAsync(
	async (req: Request, res: Response) => {
		const result = await junctionServices.getSingleJunctionServices(
			req.params.id as string,
		);

		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Junction get Successfully",
			data: result,
		});
	},
);

// -------get junction history controller
const getJunctionHistoryController = catchAsync(
	async (req: Request, res: Response) => {
		const result = await junctionServices.getJunctionHistoryServices(
			req.params.id as string,
			req.query,
		);

		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Junction history get Successfully",
			data: result.data,
			meta: result.meta,
		});
	},
);

// -------junction command controller
const sendJunctionCommandController = catchAsync(
	async (req: Request, res: Response) => {
		const result = await junctionServices.sendJunctionCommandServices(
			req.params.id as string,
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

export const junctionControllers = {
	createJunctionController,
	getAllJunctionsController,
	getSingleJunctionController,
	getJunctionHistoryController,
	sendJunctionCommandController,
};

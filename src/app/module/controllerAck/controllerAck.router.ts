import { Router } from "express";
import { zodValidation } from "../../middleWares/zodValidation";
import { controllerAckSchema } from "./controllerAck.validation";
import { controllerAckControllers } from "./controllerAck.controller";

const router = Router();

// -----setting how the fake light answers (ACK, NACK, OFFLINE, DELAYED_ACK)
router.post(
	"/ack",
	zodValidation(controllerAckSchema),
	controllerAckControllers.setControllerResponseController,
);

export const controllerAckRouter = router;

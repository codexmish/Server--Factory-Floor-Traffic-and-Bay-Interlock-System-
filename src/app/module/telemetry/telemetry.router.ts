import { Router } from "express";
import { zodValidation } from "../../middleWares/zodValidation";
import { telemetryEventSchema } from "./telemetry.validation";
import { telemetryControllers } from "./telemetry.controller";

const router = Router();

// -----vehicle arrived / cleared event
router.post(
	"/events",
	zodValidation(telemetryEventSchema),
	telemetryControllers.createTelemetryEventController,
);

export const telemetryRouter = router;

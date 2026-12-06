import { Router } from "express";
import { zodValidation } from "../../middleWares/zodValidation";
import { createJunctionSchema } from "./junction.validation";
import { junctionControllers } from "./junction.controller";

const router = Router();

// -----create new junction
router.post(
	"/",
	zodValidation(createJunctionSchema),
	junctionControllers.createJunctionController,
);

// -----get all junctions
router.get("/", junctionControllers.getAllJunctionsController);

// -----get single junction (current state)
router.get("/:id", junctionControllers.getSingleJunctionController);

// -----get junction history (audit log with filters)
router.get("/:id/history", junctionControllers.getJunctionHistoryController);

export const junctionRouter = router;

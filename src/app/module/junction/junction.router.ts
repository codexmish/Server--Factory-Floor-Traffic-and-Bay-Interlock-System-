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

export const junctionRouter = router;

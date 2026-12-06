import z from "zod";
import { Direction } from "../../../generated/prisma/enums";

// -----create junction validation
export const createJunctionSchema = z.strictObject({
	name: z
		.string("Name must be a string")
		.trim()
		.min(2, "name must be 2 characters long")
		.max(50, "name max 50 characters long"),

	// ----if not given, junction gets all 4 directions
	directions: z
		.array(
			z.enum(Direction, {
				error: "Direction must be NORTH, SOUTH, EAST or WEST",
			}),
			"Directions must be an array",
		)
		.min(2, "Junction needs at least 2 directions")
		.refine((list) => new Set(list).size === list.length, {
			message: "Same direction can't be given twice",
		})
		.optional(),
});

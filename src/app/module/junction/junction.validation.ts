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

// -----junction command validation
export const junctionCommandSchema = z
	.strictObject({
		command: z.enum(["MANUAL_GREEN_REQUEST", "RETURN_TO_AUTOMATIC"], {
			error: "command must be MANUAL_GREEN_REQUEST or RETURN_TO_AUTOMATIC",
		}),
		direction: z
			.enum(Direction, {
				error: "direction must be NORTH, SOUTH, EAST or WEST",
			})
			.optional(),
		operator_id: z
			.string("operator_id must be a string")
			.trim()
			.min(1, "operator_id is required"),
		// ----manual green time (default 60000ms)
		duration_ms: z
			.number("duration_ms must be a number")
			.int("duration_ms must be a whole number")
			.min(10000, "duration_ms must be at least 10000")
			.max(600000, "duration_ms can't be more than 600000")
			.optional(),
	})
	// ----manual green needs a direction
	.refine(
		(data) =>
			data.command !== "MANUAL_GREEN_REQUEST" || data.direction !== undefined,
		{
			message: "direction is required for MANUAL_GREEN_REQUEST",
			path: ["direction"],
		},
	);

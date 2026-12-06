import { Direction } from "../../../generated/prisma/enums";

// -----create junction interface
export interface ICreateJunction {
	name: string;
	directions?: Direction[];
}

// -----junction command interface (manual green or back to automatic)
export interface IJunctionCommand {
	command: "MANUAL_GREEN_REQUEST" | "RETURN_TO_AUTOMATIC";
	direction?: Direction;
	operator_id: string;
	duration_ms?: number;
}

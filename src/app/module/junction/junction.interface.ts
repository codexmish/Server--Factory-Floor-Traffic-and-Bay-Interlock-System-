import { Direction } from "../../../generated/prisma/enums";

// -----create junction interface
export interface ICreateJunction {
	name: string;
	directions?: Direction[];
}

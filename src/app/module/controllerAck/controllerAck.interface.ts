import type { TControllerResponse } from "../../controllerAdapter/fakePlc";

// -----controller ack interface
export interface IControllerAck {
	junction_id: string;
	response: TControllerResponse;
	delay_ms?: number;
}

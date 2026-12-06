import express, { Application, Request, Response } from "express";
import cors from "cors";
import helmet from "helmet";
import envConfig from "./app/envConfig";
import { notFoundRoute } from "./app/middleWares/notFoundRoute";
import { globalErrorHandler } from "./app/middleWares/globalErrorHandler";
import { junctionRouter } from "./app/module/junction/junction.router";
import { telemetryRouter } from "./app/module/telemetry/telemetry.router";
import { controllerAckRouter } from "./app/module/controllerAck/controllerAck.router";

const app: Application = express();

app.use(helmet());
app.use(express.json());

app.use(
	cors({
		origin: envConfig.frontend_url,
	}),
);
app.use(express.urlencoded({ extended: true }));

// ========Test route======
app.get("/", async (req: Request, res: Response) => {
	res.status(200).json({
		success: true,
		message: "Welcome to Factory Floor Traffic & Bay Interlock System",
	});
});

// =======router
app.use(`${envConfig.BASE_URL}/junctions`, junctionRouter);
app.use(`${envConfig.BASE_URL}/telemetry`, telemetryRouter);
app.use(`${envConfig.BASE_URL}/controller`, controllerAckRouter);

app.use(notFoundRoute);
app.use(globalErrorHandler);

export default app;

import app from "./app";
import envConfig from "./app/envConfig";
import { prisma } from "./app/lib/prisma";
import { signalEngine } from "./app/runtime/signalEngine";
const port = envConfig.port;

const main = async () => {
	try {
		// -----connecting db
		await prisma.$connect();

		// -----checking db really answers (adapter connects lazily)
		await prisma.$queryRaw`SELECT 1`;
		console.log("Connected to the database successfully.");

		// -----signal engine loads every junction and starts timers
		await signalEngine.start();

		app.listen(port, () => {
			console.log(`server running on port ${port}`);
		});
	} catch (error) {
		console.error("Error starting the server:", error);
		await prisma.$disconnect();
		process.exit(1);
	}
};

main();

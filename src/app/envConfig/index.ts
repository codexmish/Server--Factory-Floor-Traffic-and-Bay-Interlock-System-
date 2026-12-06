import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.join(process.cwd(), ".env") });

export default {
	node_env: process.env.NODE_ENV,
	port: process.env.PORT,
	frontend_url: process.env.FRONTEND_URL,
	BASE_URL: process.env.BASE_URL,
	DATABASE_URL: process.env.DATABASE_URL,
};

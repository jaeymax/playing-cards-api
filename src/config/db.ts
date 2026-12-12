
import { neon, Pool } from "@neondatabase/serverless";
import dotenv from "dotenv";

dotenv.config();

const connectionString = process.env.DATABASE_URI;

if (!connectionString) {
  throw new Error("DATABASE_URI is not configured");
}

// HTTP client for ordinary queries
const sql = neon(connectionString);

// WebSocket pool for interactive transactions
export const pool = new Pool({
  connectionString,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

pool.on("error", (error: Error) => {
  console.error("Unexpected Neon pool error:", error);
});

export default sql;

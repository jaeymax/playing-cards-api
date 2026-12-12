"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.pool = void 0;
const serverless_1 = require("@neondatabase/serverless");
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const connectionString = process.env.DATABASE_URI;
if (!connectionString) {
    throw new Error("DATABASE_URI is not configured");
}
// HTTP client for ordinary queries
const sql = (0, serverless_1.neon)(connectionString);
// WebSocket pool for interactive transactions
exports.pool = new serverless_1.Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
});
exports.pool.on("error", (error) => {
    console.error("Unexpected Neon pool error:", error);
});
exports.default = sql;

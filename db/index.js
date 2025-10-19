import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { recipes } from "./schema.js";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Create SQLite database connection
const sqlite = new Database(path.join(__dirname, "../recipe-dl.db"));

// Create Drizzle instance
export const db = drizzle(sqlite, { schema: { recipes } });

// Run migrations automatically on import
try {
  migrate(db, { migrationsFolder: path.join(__dirname, "../drizzle") });
} catch (error) {
  // Migrations folder might not exist yet, that's okay
}

export { recipes };

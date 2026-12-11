import fs from "node:fs";
import path from "node:path";

/**
 * Loads `.env.local` and `.env` for standalone Node CLI scripts when present,
 * never logging or exposing credential values.
 */
export function loadLocalEnv(cwd = process.cwd()): void {
  if (typeof process.loadEnvFile !== "function") return;
  for (const filename of [".env.local", ".env"]) {
    const filePath = path.join(/*turbopackIgnore: true*/ cwd, filename);
    if (fs.existsSync(/*turbopackIgnore: true*/ filePath)) {
      process.loadEnvFile(filePath);
    }
  }
}

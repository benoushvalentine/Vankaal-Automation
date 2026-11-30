import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, openSync, closeSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Always build fictional fixtures in an isolated database. Deployment settings
// and the developer's .env must never select the database being reset here.
const directory = mkdtempSync(join(tmpdir(), "vankaal-build-"));
const database = join(directory, "template.db");
closeSync(openSync(database, "wx"));
const env = { ...process.env, DATABASE_URL: `file:${database}`, AI_MODE: "mock" };
try {
  for (const args of [
    ["node_modules/prisma/build/index.js", "migrate", "deploy"],
    ["--import", "tsx", "prisma/seed.ts"],
  ]) {
    const result = spawnSync(process.execPath, args, { env, stdio: "inherit" });
    if (result.status !== 0) throw new Error("Vercel demo database build failed.");
  }
  copyFileSync(database, resolve("prisma/vercel-template.db"));
  console.log("Prepared a fresh Vankaal demo database for Vercel.");
} finally {
  rmSync(directory, { recursive: true, force: true });
}

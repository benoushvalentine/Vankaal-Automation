import type { Request, Response } from "express";
import { copyFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let application: Promise<typeof import("../server/app.js")> | undefined;

function loadApplication() {
  application ??= Promise.resolve().then(async () => {
    // Deployed source files are read-only. Each function instance gets its own
    // writable demo database; never copy the developer's database into a build.
    const directory = mkdtempSync(join(tmpdir(), "vankaal-demo-"));
    const database = join(directory, "workspace.db");
    copyFileSync(join(process.cwd(), "prisma/vercel-template.db"), database);
    process.env.DATABASE_URL = `file:${database}`;
    process.env.VANKAAL_EPHEMERAL_STORAGE = "1";
    return import("../server/app.js");
  });
  return application;
}

export default async function handler(req: Request, res: Response) {
  try {
    const { default: app } = await loadApplication();
    app(req, res);
  } catch (error) {
    console.error("Vankaal API initialization failed", error);
    res.statusCode = 503;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({
      error: "The API could not initialize. Check the function logs and redeploy using npm run build:vercel.",
    }));
  }
}

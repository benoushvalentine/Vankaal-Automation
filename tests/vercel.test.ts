import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Request, Response } from "express";
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { api } from "../src/api.js";

let server: Server;
let base: string;
let runtimeDirectory: string;
const template = "prisma/vercel-template.db";
const savedTemplate = mkdtempSync(join(tmpdir(), "vankaal-template-backup-"));
const hadTemplate = existsSync(template);

before(async () => {
  if (hadTemplate) copyFileSync(template, join(savedTemplate, "template.db"));
  // Build in the same isolated way as Vercel; never use/reset the local DB.
  const result = spawnSync(process.execPath, ["scripts/build-vercel.mjs"], {
    stdio: "pipe",
    env: process.env,
  });
  assert.equal(result.status, 0, result.stderr?.toString());
  const { default: handler } = await import("../api/index.js");
  server = createServer((req, res) => {
    void handler(req as Request, res as Response);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (runtimeDirectory) {
    const { db } = await import("../server/db.js");
    await db.$disconnect();
    rmSync(runtimeDirectory, { recursive: true, force: true });
  }
  if (hadTemplate) copyFileSync(join(savedTemplate, "template.db"), template);
  else rmSync(template, { force: true });
  rmSync(savedTemplate, { recursive: true, force: true });
});

test("Vercel cold-start requests return seeded JSON and retain writes on the same instance", async () => {
  const responses = await Promise.all(
    Array.from({ length: 3 }, () => fetch(`${base}/api/workspace`)),
  );
  for (const response of responses) {
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") || "", /application\/json/);
    const workspace = await response.json();
    assert.equal(workspace.retailer.name, "Vankaal E-Commerce");
    assert.equal(workspace.customers.length, 12);
    assert.equal(workspace.products.length, 16);
    assert.equal(workspace.mode.storage, "temporary");
  }
  const { dirname } = await import("node:path");
  runtimeDirectory = dirname(process.env.DATABASE_URL!.slice(5));
  assert.match(runtimeDirectory, /vankaal-demo-/);

  const update = await fetch(`${base}/api/retailer`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://vankaal-ecom.vercel.app",
    },
    body: JSON.stringify({ paused: true }),
  });
  assert.equal(update.status, 200);
  const workspace = await (await fetch(`${base}/api/workspace`)).json();
  assert.equal(workspace.retailer.paused, true);
  const missing = await fetch(`${base}/api/not-a-route`);
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).error, "API route not found.");
});

test("the client reports static-host responses instead of accepting HTML as workspace data", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => new globalThis.Response("<html>SPA fallback</html>", {
      status: 200,
      headers: { "Content-Type": "text/html" },
    });
    await assert.rejects(api("/workspace"), /instead of JSON/);
  } finally {
    globalThis.fetch = original;
  }
});

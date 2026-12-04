// Run after the game build: node .funnygames/readiness-regression.mjs /path/to/infra
// The HTML menu paints before its delayed module installs the real handlers.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const infra = path.resolve(process.argv[2]);
const { chromium } = await import(
  pathToFileURL(path.join(infra, "node_modules/playwright/index.mjs"))
);
const { verifyGameInPortal, chromiumLaunchOptions } = await import(
  pathToFileURL(path.join(infra, "tools/game-checks.mjs"))
);
const output = path.resolve(import.meta.dirname, "../dist");
const prefix = `/releases/${"a".repeat(40)}-12345-1/`;
const failures = [];
let delayedModules = 0;
const types = {
  ".html": "text/html",
  ".js": "application/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".txt": "text/plain",
  ".md": "text/plain",
};
const server = createServer(async (request, response) => {
  const pathname = new URL(request.url, "http://localhost").pathname;
  const file = path.resolve(output, pathname.slice(prefix.length));
  if (!pathname.startsWith(prefix) || !file.startsWith(output + path.sep)) {
    failures.push(`Outside immutable release: ${pathname}`);
    response.writeHead(404).end();
    return;
  }
  try {
    const bytes = await readFile(file);
    if (pathname === prefix + "app/js/game.js") {
      delayedModules++;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    response.setHeader(
      "content-type",
      types[path.extname(file)] || "application/octet-stream",
    );
    response.end(bytes);
  } catch (error) {
    failures.push(`Missing asset: ${pathname}: ${error.message}`);
    response.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch(chromiumLaunchOptions());
try {
  await verifyGameInPortal(browser, {
    id: "dungeon-scoundrel",
    entrypoint: origin + prefix + "index.html",
    timeoutMs: 8000,
    failureScreenshot: process.env.DUNGEON_READINESS_SCREENSHOT,
  });
  assert.ok(
    delayedModules >= 3,
    "Fixture did not delay the initial game and both reloads",
  );
  assert.deepEqual(failures, []);
  console.log(
    `PASS delayed game module (${delayedModules} loads): Classic + Adventure + reload/persistence + guest checks in strict canonical portal`,
  );
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}

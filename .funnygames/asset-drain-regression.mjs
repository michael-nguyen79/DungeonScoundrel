// Run after the build: node .funnygames/asset-drain-regression.mjs /path/to/infra
// A prefetched background has headers but an unfinished body when gameplay ends.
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
let delayedBodies = 0;
const trace = [];
const mark = (event, url) =>
  trace.push({ ms: Math.round(performance.now()), event, url });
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
    response.setHeader(
      "content-type",
      types[path.extname(file)] || "application/octet-stream",
    );
    if (pathname === prefix + "assets/images/bg-act3.webp") {
      delayedBodies++;
      mark("background body pending", request.url);
      response.write(bytes.subarray(0, 1));
      await new Promise((resolve) => setTimeout(resolve, 2000));
      response.end(bytes.subarray(1));
      return;
    }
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
  const tracedBrowser = {
    newContext: async (options) => {
      const context = await browser.newContext(options);
      context.on("request", (request) => {
        if (
          request.isNavigationRequest() ||
          request.url().includes("bg-act3.webp")
        )
          mark("request", request.url());
      });
      context.on("requestfinished", (request) => {
        if (request.url().includes("bg-act3.webp"))
          mark("body finished", request.url());
      });
      context.on("requestfailed", (request) =>
        mark(`failed ${request.failure()?.errorText}`, request.url()),
      );
      return context;
    },
  };
  await verifyGameInPortal(tracedBrowser, {
    id: "dungeon-scoundrel",
    entrypoint: origin + prefix + "index.html",
    timeoutMs: 10000,
    failureScreenshot: process.env.DUNGEON_DRAIN_SCREENSHOT,
  });
  assert.ok(
    delayedBodies >= 1,
    "Adventure background prefetch was not exercised",
  );
  const pending = trace.findIndex(
    (event) => event.event === "background body pending",
  );
  const finished = trace.findIndex((event) => event.event === "body finished");
  const reload = trace.findIndex(
    (event, index) =>
      index > pending &&
      event.event === "request" &&
      event.url.endsWith("/index.html"),
  );
  assert.ok(
    pending >= 0 && finished > pending && reload > finished,
    "Iframe reload began before the delayed background body finished",
  );
  assert.deepEqual(failures, []);
  console.log(
    "PASS delayed background body: completed before reload; Classic + Adventure + persistence and strict asset checks retained",
  );
} finally {
  console.log(JSON.stringify(trace, null, 2));
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}

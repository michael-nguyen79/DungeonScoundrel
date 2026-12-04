// Local release-only integration check. Usage: node .funnygames/verify.mjs /path/to/funny-games-infra
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
const infra = path.resolve(process.argv[2]);
const { chromium } = await import(
  pathToFileURL(path.join(infra, "node_modules/playwright/index.mjs"))
);
const { checkDungeonScoundrel } = await import(
  pathToFileURL(path.join(infra, "tools/game-checks-dungeon.mjs"))
);
const { chromiumLaunchOptions } = await import(
  pathToFileURL(path.join(infra, "tools/game-checks.mjs"))
);
const { observeAssetRequests } = await import(
  pathToFileURL(path.join(infra, "tools/asset-idle.mjs"))
);
const output = path.resolve(import.meta.dirname, "../dist");
const prefixes = ["a", "b"].map(
  (sha) => `/releases/${sha.repeat(40)}-12345-1/`,
);
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".txt": "text/plain",
  ".md": "text/markdown",
};
const failures = [];
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/portal") {
    res.setHeader("content-type", "text/html");
    res.end(
      '<!doctype html><link rel="icon" href="data:,"><style>html,body,iframe{margin:0;width:100%;height:100%;border:0}</style><iframe sandbox="allow-scripts allow-same-origin" allow="fullscreen; autoplay; gamepad" src="' +
        prefixes[0] +
        'index.html"></iframe>',
    );
    return;
  }
  const base = prefixes.find((prefix) => url.pathname.startsWith(prefix));
  const file =
    base &&
    path.resolve(
      output,
      "." + "/" + decodeURIComponent(url.pathname.slice(base.length)),
    );
  if (!file || !file.startsWith(output + path.sep)) {
    failures.push("Outside release: " + req.url);
    res.writeHead(404).end();
    return;
  }
  try {
    res.setHeader(
      "content-type",
      types[path.extname(file)] || "application/octet-stream",
    );
    res.end(await readFile(file));
  } catch {
    failures.push("Missing: " + req.url);
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch(chromiumLaunchOptions());
try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
  });
  const page = await context.newPage();
  const waitForAssets = observeAssetRequests(page);
  page.on("pageerror", (error) => failures.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") failures.push(message.text());
  });
  page.on("requestfailed", (request) =>
    failures.push(request.url() + ": " + request.failure()?.errorText),
  );
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      failures.push("External: " + url.href);
      return route.abort();
    }
    return route.continue();
  });
  await page.goto(origin + "/portal");
  const frame = page.frameLocator("iframe");
  const child = async () => {
    await frame.locator("body").waitFor();
    return page
      .frames()
      .find((candidate) => candidate.url().startsWith(origin + "/releases/"));
  };
  await checkDungeonScoundrel({ page, frame, child, context, waitForAssets });
  const game = await child();
  // Focused regression: invoke the existing victory boundary after real play.
  // This is separate from the actual gameplay assertions above.
  await frame.locator("#btnStartClassic").click();
  await frame.locator("#playerNameInput").fill("R2Guest");
  await frame.locator('#difficultySelector [data-difficulty="normal"]').click();
  await frame.locator("#btnStartGameModal").click();
  await frame.locator('.class-card[data-class="scoundrel"]').click();
  await frame.locator("#btnConfirmClass").click();
  await game.evaluate(() => window.endGame("victory"));
  await frame.locator("#btnPlayAgain").waitFor();
  assert.equal(
    await frame.locator("#btnSubmitScore").count(),
    0,
    "Guest victory offered an online submission",
  );
  const saved = await game.evaluate(() => ({
    stats: localStorage.getItem("scoundrel_lifetime_stats"),
    intro: localStorage.getItem("dungeon_scoundrel_adventure_intro_seen"),
  }));
  await waitForAssets({ timeoutMs: 30000 });
  await game.goto(origin + prefixes[1] + "index.html");
  await frame.locator("#btnStartClassic").waitFor();
  assert.deepEqual(
    await game.evaluate(() => ({
      stats: localStorage.getItem("scoundrel_lifetime_stats"),
      intro: localStorage.getItem("dungeon_scoundrel_adventure_intro_seen"),
    })),
    saved,
  );
  await game.waitForFunction(
    () => window.game && document.fonts.status === "loaded",
  );
  assert.equal(
    await game.evaluate(
      async () => (await navigator.serviceWorker.getRegistrations()).length,
    ),
    0,
  );
  assert.deepEqual(failures, []);
  console.log(
    "PASS guest Classic + Adventure card input, local progression/reload/two release prefixes, guest victory gate, no external/missing requests or service worker",
  );
  await context.close();
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}

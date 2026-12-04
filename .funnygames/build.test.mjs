import assert from "node:assert/strict";
import {
  cp,
  copyFile,
  mkdtemp,
  mkdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { releaseEnvironment, buildRelease } from "./build.mjs";
const releaseId = `${"a".repeat(40)}-12345-1`;
const basePath = `/releases/${releaseId}/`;
test("requires the exact immutable release identity before touching output", async () => {
  assert.deepEqual(
    releaseEnvironment({
      GAME_RELEASE_ID: releaseId,
      GAME_BASE_PATH: basePath,
    }),
    { releaseId, basePath },
  );
  for (const id of [
    "",
    "a-1-1",
    `${"A".repeat(40)}-1-1`,
    `${"a".repeat(40)}-0-1`,
    `${releaseId}\n`,
  ])
    assert.throws(
      () =>
        releaseEnvironment({
          GAME_RELEASE_ID: id,
          GAME_BASE_PATH: `/releases/${id}/`,
        }),
      /GAME_RELEASE_ID/,
    );
  for (const base of ["/", `${basePath}../`, "https://game.example" + basePath])
    assert.throws(
      () =>
        releaseEnvironment({
          GAME_RELEASE_ID: releaseId,
          GAME_BASE_PATH: base,
        }),
      /GAME_BASE_PATH/,
    );
  const root = await mkdtemp(path.join(os.tmpdir(), "dungeon-invalid-"));
  try {
    await mkdir(path.join(root, "dist"));
    await writeFile(path.join(root, "dist/index.html"), "previous");
    await assert.rejects(buildRelease(root, {}), /GAME_RELEASE_ID/);
    assert.equal(
      await readFile(path.join(root, "dist/index.html"), "utf8"),
      "previous",
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test("ships a local guest game with stable storage and preserved notices", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "dungeon-build-"));
  try {
    await cp(new URL("../public", import.meta.url), path.join(root, "public"), {
      recursive: true,
    });
    await cp(
      new URL("./fonts", import.meta.url),
      path.join(root, ".funnygames/fonts"),
      { recursive: true },
    );
    await copyFile(
      new URL("../LICENSE", import.meta.url),
      path.join(root, "LICENSE"),
    );
    await buildRelease(root, {
      GAME_RELEASE_ID: releaseId,
      GAME_BASE_PATH: basePath,
    });
    const output = path.join(root, "dist");
    const html = await readFile(path.join(output, "index.html"), "utf8");
    assert.doesNotMatch(
      html,
      /<[^>]+(?:src|href)=["'](?:https?:|\/src\/)|firebase-config|firebase-auth|register-sw|site.webmanifest|email.min.js/,
    );
    assert.match(html, /app\/js\/guest-release.js/);
    assert.match(html, /Cloud Sync unavailable/);
    const game = await readFile(path.join(output, "app/js/game.js"), "utf8");
    assert.match(game, /isVictory\s*&&\s*!window.FUNNYGAMES_GUEST/);
    assert.match(game, /scoundrel_unlocks/);
    assert.equal(
      await readFile(path.join(output, "LICENSE.txt"), "utf8"),
      await readFile(new URL("../LICENSE", import.meta.url), "utf8"),
    );
    await assert.rejects(
      readFile(path.join(output, "src/js/game.js")),
      /ENOENT/,
    );
    await assert.rejects(readFile(path.join(output, "sw.js")), /ENOENT/);
    await assert.rejects(readFile(path.join(output, "_headers")), /ENOENT/);
    assert.match(
      await readFile(path.join(output, "notices/fonts.md"), "utf8"),
      /SIL Open Font License/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

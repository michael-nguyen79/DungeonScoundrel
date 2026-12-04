import {
  cp,
  copyFile,
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { transform } from "esbuild";

export function releaseEnvironment(env = process.env) {
  const releaseId = env.GAME_RELEASE_ID;
  if (
    typeof releaseId !== "string" ||
    !/^[a-f0-9]{40}-[1-9][0-9]*-[1-9][0-9]*$/.test(releaseId) ||
    releaseId !== releaseId.trim()
  )
    throw new Error(
      "GAME_RELEASE_ID must be {lowercase sha40}-{positive run id}-{positive attempt}.",
    );
  const basePath = env.GAME_BASE_PATH;
  if (basePath !== `/releases/${releaseId}/`)
    throw new Error(
      "GAME_BASE_PATH must exactly match /releases/{GAME_RELEASE_ID}/.",
    );
  return { releaseId, basePath };
}

// All adaptation happens in dist: upstream development/Netlify files are intact.
export async function buildRelease(root, env = process.env) {
  const release = releaseEnvironment(env);
  const output = path.join(root, "dist");
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  await cp(path.join(root, "public"), output, { recursive: true });
  await cp(path.join(root, "public/src"), path.join(output, "app"), {
    recursive: true,
  });
  await rm(path.join(output, "src"), { recursive: true });
  for (const file of [
    "_headers",
    "sw.js",
    "site.webmanifest",
    "app/js/register-sw.js",
    "app/js/core/firebase-auth.js",
    "app/js/firebase-ready.js",
    "app/js/init-emailjs.js",
    "app/config",
  ])
    await rm(path.join(output, file), { recursive: true, force: true });
  let html = await readFile(path.join(output, "index.html"), "utf8");
  html = html
    .split("\n")
    .filter(
      (line) => !(/<(?:script|link)\b/.test(line) && /https?:\/\//.test(line)),
    )
    .join("\n");
  html = html
    .replace(
      /<script\b[^>]*src="[^"]*(?:firebase-config|firebase-auth|firebase-ready|init-emailjs|register-sw)[^"]*"[^>]*><\/script>/g,
      "",
    )
    .replace(/<link\b[^>]*href="site.webmanifest"[^>]*>/g, "")
    .replaceAll('"src/', '"app/')
    .replaceAll('href="/privacy-policy.html"', 'href="privacy-policy.html"')
    .replace(
      /(<(?:meta)\b[^>]*(?:property|name)="(?:og:image|twitter:image)" content=")[^"]+"/g,
      `$1${release.basePath}og-image.jpg"`,
    )
    .replace(
      "<!-- Critical CSS (inline for FCP) -->",
      '<link rel="stylesheet" href="fonts/fonts.css">\n<!-- Critical CSS (inline for FCP) -->',
    )
    .replace(
      "<body>",
      '<body>\n<script src="app/js/guest-release.js"></script>',
    )
    .replace(
      'id="btnGoogleLogin"',
      'id="btnGoogleLogin" disabled title="Cloud Sync unavailable in this guest edition"',
    )
    .replace(
      'id="btnWelcomeLeaderboard"',
      'id="btnWelcomeLeaderboard" disabled title="Online leaderboards unavailable in this guest edition"',
    )
    .replace(
      "<!-- Music Controls (Minimalist) -->",
      '<p id="guestNotice" style="text-align:center;color:#a89a85">Guest edition · Progress saves on this device. Cloud Sync unavailable.</p>\n<!-- Music Controls (Minimalist) -->',
    );
  await writeFile(path.join(output, "index.html"), html);
  let game = await readFile(path.join(output, "app/js/game.js"), "utf8");
  const autoSubmitMarker = "    if (isVictory) {\n        const btnSubmitScore";
  if (!game.includes(autoSubmitMarker))
    throw new Error("Victory auto-submit contract changed.");
  game = game
    .replace(
      "const submitButtonHTML = isVictory ?",
      "const submitButtonHTML = isVictory && !window.FUNNYGAMES_GUEST ?",
    )
    .replace(
      autoSubmitMarker,
      "    if (isVictory && !window.FUNNYGAMES_GUEST) {\n        const btnSubmitScore",
    );
  await writeFile(path.join(output, "app/js/game.js"), game);
  await writeFile(
    path.join(output, "app/js/guest-release.js"),
    `window.FUNNYGAMES_GUEST = true;\nwindow.currentUser = null;\ndocument.addEventListener('DOMContentLoaded', () => {\n  for (const button of document.querySelectorAll('[onclick]')) {\n    if (/joinWaitlist|bugReportModal|contactModal/.test(button.getAttribute('onclick'))) {\n      button.disabled = true;\n      button.title = 'Online contact unavailable in this guest edition';\n      button.removeAttribute('onclick');\n    }\n  }\n});\n`,
  );
  await writeFile(
    path.join(output, "app/js/systems/leaderboard.js"),
    `// Standalone guest edition: no network calls or fictitious submissions.\nfunction showLeaderboard() {}\nfunction switchLeaderboardMode() {}\nfunction switchLeaderboardDifficulty() {}\nfunction switchLeaderboardSort() {}\nasync function submitScoreToLeaderboard() { throw new Error('Online leaderboards unavailable in this guest edition.'); }\n`,
  );
  await cp(path.join(root, ".funnygames/fonts"), path.join(output, "fonts"), {
    recursive: true,
  });
  await writeFile(
    path.join(output, "fonts/fonts.css"),
    `@font-face{font-family:Cinzel;font-style:normal;font-weight:400 900;font-display:swap;src:url('./Cinzel-Variable.ttf') format('truetype')}\n@font-face{font-family:'Cinzel Decorative';font-style:normal;font-weight:700;font-display:swap;src:url('./CinzelDecorative-Bold.ttf') format('truetype')}\n@font-face{font-family:'Cinzel Decorative';font-style:normal;font-weight:900;font-display:swap;src:url('./CinzelDecorative-Black.ttf') format('truetype')}\n@font-face{font-family:MedievalSharp;font-style:normal;font-weight:400;font-display:swap;src:url('./MedievalSharp-Regular.ttf') format('truetype')}\n`,
  );
  // Auxiliary privacy document must also remain local when opened by the player.
  const privacy = path.join(output, "privacy-policy.html");
  await writeFile(
    privacy,
    (await readFile(privacy, "utf8"))
      .split("\n")
      .filter((line) => !/<link.*https?:/.test(line))
      .join("\n")
      .replace('href="/"', 'href="index.html"'),
  );
  await mkdir(path.join(output, "notices"), { recursive: true });
  await copyFile(path.join(root, "LICENSE"), path.join(output, "LICENSE.txt"));
  await copyFile(
    path.join(root, ".funnygames/fonts/README.md"),
    path.join(output, "notices/fonts.md"),
  );
  async function minify(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) await minify(file);
      else if (/\.(?:js|css)$/.test(entry.name)) {
        const result = await transform(await readFile(file, "utf8"), {
          loader: entry.name.endsWith(".css") ? "css" : "js",
          minifyWhitespace: true,
          minifySyntax: true,
          minifyIdentifiers: false,
          charset: "utf8",
          legalComments: "inline",
        });
        await writeFile(file, result.code);
      }
    }
  }
  await minify(path.join(output, "app"));
  return release;
}
if (import.meta.main)
  await buildRelease(path.resolve(import.meta.dirname, ".."));

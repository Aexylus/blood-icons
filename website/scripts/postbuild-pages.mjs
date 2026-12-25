import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEBSITE_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(WEBSITE_ROOT, "..");
const DIST_CLIENT = path.join(WEBSITE_ROOT, "dist", "client");
const MANIFEST_PATH = path.join(REPO_ROOT, "icons_manifest.json");

function main() {
  if (!fs.existsSync(DIST_CLIENT)) {
    throw new Error(`Expected TanStack Start SPA build output at ${DIST_CLIENT}, but it was not found.`);
  }

  const shellPath = path.join(DIST_CLIENT, "_shell.html");
  const indexPath = path.join(DIST_CLIENT, "index.html");

  let templateHtml;
  if (fs.existsSync(shellPath)) {
    templateHtml = fs.readFileSync(shellPath, "utf8");
    if (!fs.existsSync(indexPath)) {
      fs.writeFileSync(indexPath, templateHtml);
      console.log("Copied _shell.html -> index.html");
    }
  } else if (fs.existsSync(indexPath)) {
    templateHtml = fs.readFileSync(indexPath, "utf8");
  } else {
    throw new Error(`Neither _shell.html nor index.html found in ${DIST_CLIENT}.`);
  }

  // Ensure GitHub Pages SPA deep-link fallback exists
  fs.writeFileSync(path.join(DIST_CLIENT, "404.html"), templateHtml);

  // Prevent Jekyll from stripping underscore-prefixed files
  fs.writeFileSync(path.join(DIST_CLIENT, ".nojekyll"), "");

  // Generate pack/<packId>/index.html for clean HTTP 200 direct pack routes
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  for (const pack of manifest.packs) {
    const packDir = path.join(DIST_CLIENT, "pack", pack.id);
    fs.mkdirSync(packDir, { recursive: true });
    fs.writeFileSync(path.join(packDir, "index.html"), templateHtml);
  }

  console.log(
    `Prepared GitHub Pages output in dist/client (index.html, 404.html, .nojekyll, and ${manifest.packs.length} pack routes).`,
  );
}

main();

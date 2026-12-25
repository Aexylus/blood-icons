import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { Worker } from "node:worker_threads";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import { DESCRIPTOR_SCHEMA_VERSION, PACKED_BYTES } from "../src/lib/shape-descriptor.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEBSITE_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(WEBSITE_ROOT, "..");
const MANIFEST_PATH = path.join(REPO_ROOT, "icons_manifest.json");
const DATA_DIR = path.join(WEBSITE_ROOT, "public", "data");
const PACKS_OUT_DIR = path.join(DATA_DIR, "packs");
const FAVICON_SVG_PATH = path.join(WEBSITE_ROOT, "public", "favicon.svg");
const APPLE_ICON_PATH = path.join(WEBSITE_ROOT, "public", "apple-touch-icon.png");
const FAVICON_64_PATH = path.join(WEBSITE_ROOT, "public", "favicon-64.png");
const META_PATH = path.join(DATA_DIR, "meta.json");
const CATALOG_PATH = path.join(DATA_DIR, "catalog.json");
const SHAPES_PATH = path.join(DATA_DIR, "shapes.bin.gz");

const force = process.argv.includes("--force");

const ICON_LINE_RE =
  /^pub fn ([a-zA-Z0-9_]+)\(\) -> blood_icons\.Icon \{ blood_icons\.Icon \{ pack: "((?:\\.|[^"\\])*)", name: "((?:\\.|[^"\\])*)", view_box: "((?:\\.|[^"\\])*)", body: "((?:\\.|[^"\\])*)", is_stroke: (true|false), stroke_width: ([0-9.]+), multi_color: (true|false) \} \}$/;

function unescapeBloodStr(s) {
  return s.replace(/\\(.)/g, (_, ch) => {
    if (ch === "\\") return "\\";
    if (ch === '"') return '"';
    if (ch === "$") return "$";
    if (ch === "n") return "\n";
    if (ch === "r") return "\r";
    if (ch === "t") return "\t";
    return ch;
  });
}

function generateFaviconPngs() {
  if (!fs.existsSync(FAVICON_SVG_PATH)) return;
  const svg = fs.readFileSync(FAVICON_SVG_PATH, "utf8");
  for (const [size, dest] of [
    [180, APPLE_ICON_PATH],
    [64, FAVICON_64_PATH],
  ]) {
    const resvg = new Resvg(svg, {
      fitTo: { mode: "width", value: size },
      font: { loadSystemFonts: false },
    });
    const pngData = resvg.render().asPng();
    fs.writeFileSync(dest, pngData);
  }
}

function isCacheValid(manifest, fingerprint) {
  if (force) return false;
  if (!fs.existsSync(META_PATH) || !fs.existsSync(CATALOG_PATH) || !fs.existsSync(SHAPES_PATH)) {
    return false;
  }
  if (!fs.existsSync(APPLE_ICON_PATH) || !fs.existsSync(FAVICON_64_PATH)) {
    return false;
  }
  try {
    const meta = JSON.parse(fs.readFileSync(META_PATH, "utf8"));
    if (meta.fingerprint !== fingerprint) return false;
  } catch {
    return false;
  }
  for (const pack of manifest.packs) {
    if (!fs.existsSync(path.join(PACKS_OUT_DIR, `${pack.id}.json`))) {
      return false;
    }
  }
  return true;
}

function parsePackIcons(pack) {
  const srcDir = path.join(REPO_ROOT, pack.path, "src");
  const files = fs
    .readdirSync(srcDir)
    .filter((f) => /^icons_\d+\.blood$/.test(f))
    .sort();

  const items = [];
  for (const file of files) {
    const content = fs.readFileSync(path.join(srcDir, file), "utf8");
    const lines = content.split(/\r?\n/);
    for (const line of lines) {
      if (!line.startsWith("pub fn ")) continue;
      const m = ICON_LINE_RE.exec(line);
      if (!m) {
        throw new Error(`Failed to parse icon line in ${pack.id}/${file}: ${line.slice(0, 120)}`);
      }
      items.push({
        packId: unescapeBloodStr(m[2]),
        name: unescapeBloodStr(m[3]),
        viewBox: unescapeBloodStr(m[4]),
        body: unescapeBloodStr(m[5]),
        isStroke: m[6] === "true",
        strokeWidth: Number.parseFloat(m[7]),
        multiColor: m[8] === "true",
      });
    }
  }
  return items;
}

function runWorker(items, startOffset) {
  return new Promise((resolve, reject) => {
    const workerUrl = new URL("./index-worker.mjs", import.meta.url);
    const worker = new Worker(workerUrl, {
      workerData: { items, startOffset },
    });
    worker.once("message", (msg) => resolve(msg));
    worker.once("error", reject);
    worker.once("exit", (code) => {
      if (code !== 0) reject(new Error(`index-worker exited with code ${code}`));
    });
  });
}

async function main() {
  const t0 = Date.now();
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const fingerprint = `${manifest.generatedAt}|${manifest.packCount}|${manifest.totalIcons}|s${DESCRIPTOR_SCHEMA_VERSION}`;

  if (isCacheValid(manifest, fingerprint)) {
    console.log(
      `Icon index up-to-date (${manifest.totalIcons.toLocaleString()} icons across ${manifest.packCount} packs).`,
    );
    return;
  }

  fs.mkdirSync(PACKS_OUT_DIR, { recursive: true });
  generateFaviconPngs();

  console.log(
    `Parsing ${manifest.packCount} icon packs from pkg/*/src/icons_*.blood...`,
  );

  const catalogPacks = [];
  const allItems = [];
  let cursor = 0;

  for (const pack of manifest.packs) {
    const items = parsePackIcons(pack);
    if (items.length !== pack.count) {
      throw new Error(
        `Pack ${pack.id} count mismatch: manifest=${pack.count}, parsed=${items.length}`,
      );
    }

    const names = new Array(items.length);
    const flags = new Array(items.length);
    const packEntries = new Array(items.length);

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      names[i] = it.name;
      flags[i] = (it.isStroke ? 1 : 0) | (it.multiColor ? 2 : 0);
      if (it.strokeWidth !== 2 && Number.isFinite(it.strokeWidth)) {
        packEntries[i] = [it.viewBox, it.body, it.strokeWidth];
      } else {
        packEntries[i] = [it.viewBox, it.body];
      }
      allItems.push({
        viewBox: it.viewBox,
        body: it.body,
        isStroke: it.isStroke,
        strokeWidth: it.strokeWidth,
        multiColor: it.multiColor,
      });
    }

    fs.writeFileSync(
      path.join(PACKS_OUT_DIR, `${pack.id}.json`),
      JSON.stringify(packEntries),
    );

    catalogPacks.push({
      id: pack.id,
      name: pack.name,
      namespace: pack.namespace,
      path: pack.path,
      count: items.length,
      startIndex: cursor,
      version: pack.version,
      projectUrl: pack.projectUrl,
      license: pack.license,
      licenseUrl: pack.licenseUrl,
      names,
      flags,
    });
    cursor += items.length;
  }

  if (allItems.length !== manifest.totalIcons) {
    throw new Error(
      `Total icon mismatch: manifest=${manifest.totalIcons}, parsed=${allItems.length}`,
    );
  }

  const workerCount = Math.max(1, Math.min(os.cpus().length, 8));
  console.log(
    `Rasterizing & indexing ${allItems.length.toLocaleString()} icons across ${workerCount} worker threads...`,
  );

  const chunkSize = Math.ceil(allItems.length / workerCount);
  const jobs = [];
  for (let w = 0; w < workerCount; w++) {
    const start = w * chunkSize;
    if (start >= allItems.length) break;
    const end = Math.min(allItems.length, start + chunkSize);
    jobs.push(runWorker(allItems.slice(start, end), start));
  }

  const results = await Promise.all(jobs);
  const packed = new Uint8Array(allItems.length * PACKED_BYTES);
  let totalFailed = 0;
  let totalBlank = 0;

  for (const r of results) {
    packed.set(new Uint8Array(r.buffer), r.startOffset * PACKED_BYTES);
    totalFailed += r.failed;
    totalBlank += r.blank;
  }

  const gz = zlib.gzipSync(packed, { level: 9 });
  fs.writeFileSync(SHAPES_PATH, gz);

  const catalogObj = {
    generatedAt: manifest.generatedAt,
    packCount: manifest.packCount,
    totalIcons: allItems.length,
    schemaVersion: DESCRIPTOR_SCHEMA_VERSION,
    packs: catalogPacks,
  };
  const catalogJson = JSON.stringify(catalogObj);
  fs.writeFileSync(CATALOG_PATH, catalogJson);

  const metaObj = {
    fingerprint,
    generatedAt: new Date().toISOString(),
    packCount: manifest.packCount,
    totalIcons: allItems.length,
    schemaVersion: DESCRIPTOR_SCHEMA_VERSION,
    rawShapesBytes: packed.byteLength,
    gzipShapesBytes: gz.byteLength,
    catalogBytes: Buffer.byteLength(catalogJson),
    failedIcons: totalFailed,
    blankIcons: totalBlank,
  };
  fs.writeFileSync(META_PATH, JSON.stringify(metaObj, null, 2) + "\n");

  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(
    `Done in ${elapsedSec}s: ${allItems.length.toLocaleString()} icons indexed (blank=${totalBlank}, failed=${totalFailed}).`,
  );
  console.log(
    `  catalog.json:  ${(metaObj.catalogBytes / 1024 / 1024).toFixed(2)} MiB`,
  );
  console.log(
    `  shapes.bin.gz: ${(metaObj.gzipShapesBytes / 1024 / 1024).toFixed(2)} MiB (raw ${(metaObj.rawShapesBytes / 1024 / 1024).toFixed(2)} MiB)`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

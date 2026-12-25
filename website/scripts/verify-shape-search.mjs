import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import {
  computeDescriptorFromRgba,
  scoreIcon,
  unpackAllDescriptors,
} from "../src/lib/shape-descriptor.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEBSITE_ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(WEBSITE_ROOT, "public", "data");

const TEST_SKETCHES = [
  {
    label: "circle",
    svgBody:
      '<path d="M48 16 C67 16 80 30 79 49 C78 67 64 81 46 80 C28 79 16 65 17 47 C18 29 31 16 48 16 Z" />',
  },
  {
    label: "heart",
    svgBody:
      '<path d="M48 79 C44 76 16 56 16 35 C16 23 25 16 35 16 C42 16 46 21 48 26 C50 21 55 16 62 16 C72 16 80 23 80 35 C80 56 52 76 48 79 Z" />',
  },
  {
    label: "star",
    svgBody:
      '<path d="M48 13 L58 35 L82 38 L64 54 L69 78 L48 66 L27 78 L32 54 L14 38 L38 35 Z" />',
  },
  {
    label: "arrow_right",
    svgBody: '<path d="M16 48 L78 48 M54 25 L79 48 L54 71" />',
  },
  {
    label: "check",
    svgBody: '<path d="M16 50 L38 72 L80 26" />',
  },
  {
    label: "search",
    svgBody:
      '<circle cx="42" cy="42" r="22" /><path d="M58 58 L78 78" />',
  },
  {
    label: "home",
    svgBody:
      '<path d="M14 46 L48 18 L82 46 M24 41 L24 78 L72 78 L72 41 M41 78 L41 56 L55 56 L55 78" />',
  },
  {
    label: "plus",
    svgBody: '<path d="M48 16 L48 80 M16 48 L80 48" />',
  },
];

function renderSketchDescriptor(svgBody) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96" fill="none" stroke="#BE123C" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">${svgBody}</svg>`;
  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: 96 },
    font: { loadSystemFonts: false },
  });
  const rendered = resvg.render();
  return computeDescriptorFromRgba(rendered.pixels, rendered.width, rendered.height);
}

function main() {
  const catalog = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "catalog.json"), "utf8"));
  const gz = fs.readFileSync(path.join(DATA_DIR, "shapes.bin.gz"));
  const packed = new Uint8Array(zlib.gunzipSync(gz));
  const { unpacked, hogNorm, occNorm } = unpackAllDescriptors(packed, catalog.totalIcons);

  const labels = new Array(catalog.totalIcons);
  let luPack = null;
  for (const p of catalog.packs) {
    if (p.id === "lu") luPack = p;
    for (let i = 0; i < p.count; i++) {
      labels[p.startIndex + i] = `${p.id}.${p.names[i]}`;
    }
  }

  for (const sketch of TEST_SKETCHES) {
    const q = renderSketchDescriptor(sketch.svgBody);
    const t0 = performance.now();
    const scoredAll = [];
    for (let i = 0; i < catalog.totalIcons; i++) {
      scoredAll.push({ i, s: scoreIcon(q, unpacked, hogNorm, occNorm, i) });
    }
    scoredAll.sort((a, b) => b.s - a.s);
    const dt = (performance.now() - t0).toFixed(1);

    const topGlobal = scoredAll
      .slice(0, 8)
      .map((x) => `${labels[x.i]}(${(x.s * 100).toFixed(0)}%)`)
      .join(", ");

    let topLu = "";
    if (luPack) {
      const scoredLu = [];
      for (let i = luPack.startIndex; i < luPack.startIndex + luPack.count; i++) {
        scoredLu.push({ i, s: scoreIcon(q, unpacked, hogNorm, occNorm, i) });
      }
      scoredLu.sort((a, b) => b.s - a.s);
      topLu = scoredLu
        .slice(0, 8)
        .map((x) => `${labels[x.i].slice(3)}(${(x.s * 100).toFixed(0)}%)`)
        .join(", ");
    }

    console.log(`\n[${sketch.label}] (${dt} ms scan of ${catalog.totalIcons.toLocaleString()} icons)`);
    console.log(`  Global: ${topGlobal}`);
    console.log(`  Lucide: ${topLu}`);
  }
}

main();

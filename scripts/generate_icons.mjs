#!/usr/bin/env node
// Generates all 31 Blood icon pack sub-packages from the latest upstream sources
// corresponding to react-icons (https://github.com/react-icons/react-icons).
//
// Usage:
//   node scripts/generate_icons.mjs [--packs lu,tb] [--keep-sources] [--skip-fetch]

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const SOURCES_DIR = path.join(REPO_ROOT, ".sources");
const PKG_DIR = path.join(REPO_ROOT, "pkg");
const SHARD_SIZE = 400;

const args = process.argv.slice(2);
const keepSources = args.includes("--keep-sources");
const skipFetch = args.includes("--skip-fetch");
const packsArgIdx = args.indexOf("--packs");
const onlyPacks =
  packsArgIdx >= 0 && args[packsArgIdx + 1]
    ? new Set(args[packsArgIdx + 1].split(",").map((s) => s.trim()))
    : null;

const BLOOD_KEYWORDS = new Set([
  "fn", "pub", "priv", "let", "mut", "move", "view", "copy", "linear",
  "struct", "enum", "trait", "impl", "type", "const", "static", "namespace",
  "import", "use", "mod", "extern", "service", "layer", "provide", "needs",
  "fails", "fail", "try", "catch", "match", "if", "else", "while", "for",
  "in", "loop", "break", "continue", "return", "defer", "errdefer", "test",
  "assert", "true", "false", "as", "is", "where", "self", "Self", "super",
  "async", "await", "yield", "comptime", "unsafe", "box", "str", "bool",
  "char", "void", "never", "u8", "u16", "u32", "u64", "u128", "i8", "i16",
  "i32", "i64", "i128", "f16", "f32", "f64",
  // Common prelude names that can clash inside expressions or test scopes
  "option", "result", "vec", "map", "set", "some", "none", "ok", "err",
  "ref", "new", "drop", "size", "print", "to_svg", "to_svg_custom", "icon",
]);

function toSnakeCase(raw) {
  let s = raw
    .replace(/&/g, "And")
    .replace(/\+/g, "Plus")
    .replace(/\./g, "_")
    .replace(/-/g, "_")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");

  if (!s) s = "unnamed";
  if (/^[0-9]/.test(s)) s = `icon_${s}`;
  if (BLOOD_KEYWORDS.has(s)) s = `${s}_icon`;
  return s;
}

function escapeBloodStr(s) {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\$/g, "\\$")
    .replace(/\r/g, "")
    .replace(/\n/g, " ")
    .replace(/\t/g, " ");
}

function walkFiles(dir, predicate, out = []) {
  if (!fs.existsSync(dir)) return out;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      walkFiles(full, predicate, out);
    } else if (e.isFile() && predicate(full, e.name)) {
      out.push(full);
    }
  }
  return out;
}

function run(cmd, argv, cwd = REPO_ROOT) {
  return execFileSync(cmd, argv, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  }).trim();
}

function fetchNpmLatest(localName, pkgSpec) {
  const targetDir = path.join(SOURCES_DIR, localName);
  if (skipFetch && fs.existsSync(targetDir)) {
    const pkgJson = findPackageJson(targetDir);
    return pkgJson ? pkgJson.version : "cached";
  }
  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(targetDir, { recursive: true });
  const tgzName = run("npm", ["pack", pkgSpec, "--pack-destination", targetDir]);
  const lines = tgzName.split(/\r?\n/).filter(Boolean);
  const tgzFile = path.join(targetDir, lines[lines.length - 1]);
  run("tar", ["-xzf", tgzFile, "-C", targetDir]);
  fs.unlinkSync(tgzFile);
  const pkgJson = findPackageJson(targetDir);
  return pkgJson ? pkgJson.version : "unknown";
}

function findPackageJson(dir) {
  const p = path.join(dir, "package", "package.json");
  if (fs.existsSync(p)) {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  }
  return null;
}

function fetchGitSparse(localName, url, branch, sparseDirs) {
  const targetDir = path.join(SOURCES_DIR, localName);
  if (skipFetch && fs.existsSync(targetDir)) {
    try {
      return run("git", ["rev-parse", "--short=12", "HEAD"], targetDir);
    } catch {
      return "cached";
    }
  }
  fs.rmSync(targetDir, { recursive: true, force: true });
  const cloneArgs = [
    "clone",
    "--depth", "1",
    "--filter=blob:none",
    "--sparse",
  ];
  if (branch) {
    cloneArgs.push("--branch", branch);
  }
  cloneArgs.push(url, targetDir);
  run("git", cloneArgs);
  run("git", ["sparse-checkout", "set", "--no-cone", ...sparseDirs], targetDir);
  return run("git", ["rev-parse", "--short=12", "HEAD"], targetDir);
}

function parseSvgContent(rawSvg, pack) {
  // Strip XML declarations, doctypes, comments, <title>, <desc>, <metadata>
  let svg = rawSvg
    .replace(/<\?xml[\s\S]*?\?>/gi, "")
    .replace(/<!DOCTYPE[\s\S]*?>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<title[\s\S]*?<\/title>/gi, "")
    .replace(/<desc[\s\S]*?<\/desc>/gi, "")
    .replace(/<metadata[\s\S]*?<\/metadata>/gi, "")
    .trim();

  const openMatch = svg.match(/<svg\b([^>]*)>/i);
  const closeIdx = svg.lastIndexOf("</svg>");
  if (!openMatch || closeIdx < 0) return null;

  const openAttrs = openMatch[1];
  const innerStart = openMatch.index + openMatch[0].length;
  let body = svg.slice(innerStart, closeIdx);

  // Extract viewBox
  let viewBox = pack.defaultViewBox || "0 0 24 24";
  const vbMatch = openAttrs.match(/\bviewBox\s*=\s*["']([^"']+)["']/i);
  if (vbMatch) {
    viewBox = vbMatch[1].trim().replace(/\s+/g, " ");
  } else {
    const wMatch = openAttrs.match(/\bwidth\s*=\s*["']([0-9.]+)(?:px)?["']/i);
    const hMatch = openAttrs.match(/\bheight\s*=\s*["']([0-9.]+)(?:px)?["']/i);
    if (wMatch && hMatch) {
      viewBox = `0 0 ${wMatch[1]} ${hMatch[1]}`;
    }
  }

  // Detect stroke vs fill from pack rules or root <svg> attributes
  let isStroke = Boolean(pack.defaultStroke);
  let strokeWidth = pack.defaultStrokeWidth ?? 2.0;
  if (pack.detectStroke) {
    const rootFill = (openAttrs.match(/\bfill\s*=\s*["']([^"']+)["']/i) || [])[1];
    const rootStroke = (openAttrs.match(/\bstroke\s*=\s*["']([^"']+)["']/i) || [])[1];
    if (rootFill === "none" && rootStroke && rootStroke !== "none") {
      isStroke = true;
    } else if (rootStroke === "none" || (rootFill && rootFill !== "none")) {
      isStroke = false;
    }
    const swMatch = openAttrs.match(/\bstroke-width\s*=\s*["']([0-9.]+)["']/i);
    if (swMatch) {
      const parsed = Number.parseFloat(swMatch[1]);
      if (Number.isFinite(parsed) && parsed > 0) strokeWidth = parsed;
    }
  }

  // Minify whitespace inside SVG body safely
  body = body
    .replace(/\r?\n/g, " ")
    .replace(/\s{2,}/g, " ")
    .replace(/>\s+</g, "><")
    .trim();

  // Normalize single-color fills/strokes where requested by pack config
  if (pack.stripFillBlack) {
    body = body.replace(/\bfill\s*=\s*["'](?:#000000|#000|black)["']/gi, 'fill="currentColor"');
  }

  if (!body) return null;

  return {
    viewBox,
    body,
    isStroke,
    strokeWidth,
    multiColor: Boolean(pack.multiColor),
  };
}

function defaultBaseName(filePath) {
  return path.basename(filePath, path.extname(filePath));
}

function makePackDefs() {
  return [
    {
      id: "lu",
      name: "Lucide",
      projectUrl: "https://lucide.dev/",
      license: "ISC",
      licenseUrl: "https://github.com/lucide-icons/lucide/blob/main/LICENSE",
      defaultStroke: true,
      defaultStrokeWidth: 2.0,
      source: { type: "npm", localName: "lucide-static", pkg: "lucide-static@latest" },
      collect(root) {
        return walkFiles(path.join(root, "package/icons"), (_, n) => n.endsWith(".svg")).map((f) => ({
          file: f,
          rawName: defaultBaseName(f),
        }));
      },
    },
    {
      id: "fi",
      name: "Feather",
      projectUrl: "https://feathericons.com/",
      license: "MIT",
      licenseUrl: "https://github.com/feathericons/feather/blob/master/LICENSE",
      defaultStroke: true,
      defaultStrokeWidth: 2.0,
      source: { type: "npm", localName: "feather-icons", pkg: "feather-icons@latest" },
      collect(root) {
        return walkFiles(path.join(root, "package/dist/icons"), (_, n) => n.endsWith(".svg")).map((f) => ({
          file: f,
          rawName: defaultBaseName(f),
        }));
      },
    },
    {
      id: "go",
      name: "GitHub Octicons",
      projectUrl: "https://octicons.github.com/",
      license: "MIT",
      licenseUrl: "https://github.com/primer/octicons/blob/main/LICENSE",
      source: { type: "npm", localName: "octicons", pkg: "@primer/octicons@latest" },
      collect(root) {
        const files = walkFiles(path.join(root, "package/build/svg"), (_, n) => n.endsWith("-24.svg"));
        return files.map((f) => ({
          file: f,
          rawName: defaultBaseName(f).replace(/-24$/, ""),
        }));
      },
    },
    {
      id: "io",
      name: "Ionicons 4",
      projectUrl: "https://ionicons.com/",
      license: "MIT",
      licenseUrl: "https://github.com/ionic-team/ionicons/blob/main/LICENSE",
      source: { type: "npm", localName: "ionicons-4", pkg: "ionicons@4.6.3" },
      collect(root) {
        return walkFiles(
          path.join(root, "package/dist/collection/icon/svg"),
          (_, n) => n.endsWith(".svg"),
        ).map((f) => ({ file: f, rawName: defaultBaseName(f) }));
      },
    },
    {
      id: "io5",
      name: "Ionicons 5+",
      projectUrl: "https://ionicons.com/",
      license: "MIT",
      licenseUrl: "https://github.com/ionic-team/ionicons/blob/main/LICENSE",
      detectStroke: true,
      source: { type: "npm", localName: "ionicons-latest", pkg: "ionicons@latest" },
      collect(root) {
        return walkFiles(path.join(root, "package/dist/svg"), (_, n) => n.endsWith(".svg")).map((f) => ({
          file: f,
          rawName: defaultBaseName(f),
        }));
      },
    },
    {
      id: "ci",
      name: "Circum Icons",
      projectUrl: "https://circumicons.com/",
      license: "MPL-2.0",
      licenseUrl: "https://github.com/Klarr-Agency/Circum-Icons/blob/main/LICENSE",
      source: {
        type: "git",
        localName: "Circum-Icons",
        url: "https://github.com/Klarr-Agency/Circum-Icons.git",
        sparse: ["/svg/"],
      },
      collect(root) {
        return walkFiles(path.join(root, "svg"), (_, n) => n.endsWith(".svg")).map((f) => ({
          file: f,
          rawName: defaultBaseName(f),
        }));
      },
    },
    {
      id: "fa",
      name: "Font Awesome 5",
      projectUrl: "https://fontawesome.com/",
      license: "CC BY 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
      source: {
        type: "git",
        localName: "fontawesome-5",
        url: "https://github.com/FortAwesome/Font-Awesome.git",
        branch: "5.x",
        sparse: ["/svgs/brands/", "/svgs/solid/", "/svgs/regular/"],
      },
      collect(root) {
        const out = [];
        for (const sub of ["brands", "solid"]) {
          for (const f of walkFiles(path.join(root, "svgs", sub), (_, n) => n.endsWith(".svg"))) {
            out.push({ file: f, rawName: defaultBaseName(f) });
          }
        }
        for (const f of walkFiles(path.join(root, "svgs", "regular"), (_, n) => n.endsWith(".svg"))) {
          out.push({ file: f, rawName: `reg_${defaultBaseName(f)}` });
        }
        return out;
      },
    },
    {
      id: "fa6",
      name: "Font Awesome 6",
      projectUrl: "https://fontawesome.com/",
      license: "CC BY 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
      source: {
        type: "git",
        localName: "fontawesome-6",
        url: "https://github.com/FortAwesome/Font-Awesome.git",
        branch: "6.x",
        sparse: ["/svgs/brands/", "/svgs/solid/", "/svgs/regular/"],
      },
      collect(root) {
        const out = [];
        for (const sub of ["brands", "solid"]) {
          for (const f of walkFiles(path.join(root, "svgs", sub), (_, n) => n.endsWith(".svg"))) {
            out.push({ file: f, rawName: defaultBaseName(f) });
          }
        }
        for (const f of walkFiles(path.join(root, "svgs", "regular"), (_, n) => n.endsWith(".svg"))) {
          out.push({ file: f, rawName: `reg_${defaultBaseName(f)}` });
        }
        return out;
      },
    },
    {
      id: "md",
      name: "Material Design Icons",
      projectUrl: "https://github.com/google/material-design-icons",
      license: "Apache-2.0",
      licenseUrl: "https://github.com/google/material-design-icons/blob/master/LICENSE",
      source: {
        type: "git",
        localName: "material-design-icons",
        url: "https://github.com/google/material-design-icons.git",
        sparse: ["/src/*/*/materialicons/24px.svg", "/src/*/*/materialiconstwotone/24px.svg", "/src/*/*/materialiconsoutlined/24px.svg"],
      },
      collect(root) {
        const out = [];
        const seenNormal = new Set();
        const normals = walkFiles(
          path.join(root, "src"),
          (f, n) => n === "24px.svg" && f.includes(`${path.sep}materialicons${path.sep}`),
        );
        for (const f of normals) {
          const m = f.match(/[/\\]([^/\\]+)[/\\]materialicons[/\\]24px\.svg$/i);
          if (m) {
            seenNormal.add(m[1]);
            out.push({ file: f, rawName: m[1] });
          }
        }
        const twotones = walkFiles(
          path.join(root, "src"),
          (f, n) => n === "24px.svg" && f.includes(`${path.sep}materialiconstwotone${path.sep}`),
        );
        for (const f of twotones) {
          const m = f.match(/[/\\]([^/\\]+)[/\\]materialiconstwotone[/\\]24px\.svg$/i);
          if (m && !seenNormal.has(m[1])) {
            out.push({ file: f, rawName: m[1] });
          }
        }
        const outlined = walkFiles(
          path.join(root, "src"),
          (f, n) => n === "24px.svg" && f.includes(`${path.sep}materialiconsoutlined${path.sep}`),
        );
        for (const f of outlined) {
          const m = f.match(/[/\\]([^/\\]+)[/\\]materialiconsoutlined[/\\]24px\.svg$/i);
          if (m) {
            out.push({ file: f, rawName: `outline_${m[1]}` });
          }
        }
        return out;
      },
    },
    {
      id: "ti",
      name: "Typicons",
      projectUrl: "https://www.s-ings.com/typicons/",
      license: "CC BY-SA 3.0",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/",
      source: {
        type: "git",
        localName: "typicons",
        url: "https://github.com/stephenhutchings/typicons.font.git",
        sparse: ["/src/svg/"],
      },
      collect(root) {
        return walkFiles(path.join(root, "src/svg"), (_, n) => n.endsWith(".svg")).map((f) => ({
          file: f,
          rawName: defaultBaseName(f),
        }));
      },
    },
    {
      id: "gi",
      name: "Game Icons",
      projectUrl: "https://game-icons.net/",
      license: "CC BY 3.0",
      licenseUrl: "https://creativecommons.org/licenses/by/3.0/",
      source: {
        type: "git",
        localName: "game-icons-inverted",
        url: "https://github.com/delacannon/game-icons-inverted.git",
        sparse: ["/all-icons/"],
      },
      collect(root) {
        return walkFiles(path.join(root, "all-icons"), (_, n) => n.endsWith(".svg")).map((f) => ({
          file: f,
          rawName: defaultBaseName(f),
        }));
      },
    },
    {
      id: "wi",
      name: "Weather Icons",
      projectUrl: "https://erikflowers.github.io/weather-icons/",
      license: "SIL OFL 1.1",
      licenseUrl: "https://scripts.sil.org/OFL",
      source: {
        type: "git",
        localName: "weather-icons",
        url: "https://github.com/erikflowers/weather-icons.git",
        sparse: ["/svg/"],
      },
      collect(root) {
        return walkFiles(path.join(root, "svg"), (_, n) => n.endsWith(".svg")).map((f) => ({
          file: f,
          rawName: defaultBaseName(f).replace(/^wi-/, ""),
        }));
      },
    },
    {
      id: "di",
      name: "Devicons",
      projectUrl: "https://vorillaz.github.io/devicons/",
      license: "MIT",
      licenseUrl: "https://opensource.org/licenses/MIT",
      multiColor: true,
      source: {
        type: "git",
        localName: "devicons",
        url: "https://github.com/vorillaz/devicons.git",
        sparse: ["/packages/core/export-files/icons/"],
      },
      collect(root) {
        return walkFiles(path.join(root, "packages/core/export-files/icons"), (_, n) => n.endsWith(".svg")).map((f) => ({
          file: f,
          rawName: defaultBaseName(f),
        }));
      },
    },
    {
      id: "ai",
      name: "Ant Design Icons",
      projectUrl: "https://github.com/ant-design/ant-design-icons",
      license: "MIT",
      licenseUrl: "https://opensource.org/licenses/MIT",
      source: {
        type: "git",
        localName: "ant-design-icons",
        url: "https://github.com/ant-design/ant-design-icons.git",
        sparse: ["/packages/icons-svg/svg/"],
      },
      collect(root) {
        const out = [];
        for (const [sub, prefix, mc] of [
          ["filled", "fill_", false],
          ["outlined", "outline_", false],
          ["twotone", "twotone_", true],
        ]) {
          for (const f of walkFiles(path.join(root, "packages/icons-svg/svg", sub), (_, n) => n.endsWith(".svg"))) {
            out.push({ file: f, rawName: `${prefix}${defaultBaseName(f)}`, multiColor: mc });
          }
        }
        return out;
      },
    },
    {
      id: "bs",
      name: "Bootstrap Icons",
      projectUrl: "https://github.com/twbs/icons",
      license: "MIT",
      licenseUrl: "https://opensource.org/licenses/MIT",
      source: {
        type: "git",
        localName: "bootstrap-icons",
        url: "https://github.com/twbs/icons.git",
        sparse: ["/icons/"],
      },
      collect(root) {
        return walkFiles(path.join(root, "icons"), (_, n) => n.endsWith(".svg")).map((f) => ({
          file: f,
          rawName: defaultBaseName(f),
        }));
      },
    },
    {
      id: "ri",
      name: "Remix Icon",
      projectUrl: "https://github.com/Remix-Design/RemixIcon",
      license: "Apache-2.0",
      licenseUrl: "https://www.apache.org/licenses/LICENSE-2.0",
      source: {
        type: "git",
        localName: "RemixIcon",
        url: "https://github.com/Remix-Design/RemixIcon.git",
        sparse: ["/icons/"],
      },
      collect(root) {
        return walkFiles(path.join(root, "icons"), (_, n) => n.endsWith(".svg")).map((f) => ({
          file: f,
          rawName: defaultBaseName(f),
        }));
      },
    },
    {
      id: "fc",
      name: "Flat Color Icons",
      projectUrl: "https://github.com/icons8/flat-color-icons",
      license: "MIT",
      licenseUrl: "https://opensource.org/licenses/MIT",
      multiColor: true,
      source: {
        type: "git",
        localName: "flat-color-icons",
        url: "https://github.com/icons8/flat-color-icons.git",
        sparse: ["/svg/"],
      },
      collect(root) {
        return walkFiles(path.join(root, "svg"), (_, n) => n.endsWith(".svg")).map((f) => ({
          file: f,
          rawName: defaultBaseName(f),
        }));
      },
    },
    {
      id: "gr",
      name: "Grommet Icons",
      projectUrl: "https://github.com/grommet/grommet-icons",
      license: "Apache-2.0",
      licenseUrl: "https://www.apache.org/licenses/LICENSE-2.0",
      detectStroke: true,
      source: {
        type: "git",
        localName: "grommet-icons",
        url: "https://github.com/grommet/grommet-icons.git",
        sparse: ["/public/img/"],
      },
      collect(root) {
        return walkFiles(path.join(root, "public/img"), (_, n) => n.endsWith(".svg")).map((f) => ({
          file: f,
          rawName: defaultBaseName(f),
        }));
      },
    },
    {
      id: "hi",
      name: "Heroicons v1",
      projectUrl: "https://github.com/tailwindlabs/heroicons",
      license: "MIT",
      licenseUrl: "https://opensource.org/licenses/MIT",
      detectStroke: true,
      source: {
        type: "git",
        localName: "heroicons-v1",
        url: "https://github.com/tailwindlabs/heroicons.git",
        branch: "v1",
        sparse: ["/optimized/solid/", "/optimized/outline/"],
      },
      collect(root) {
        const out = [];
        for (const f of walkFiles(path.join(root, "optimized/solid"), (_, n) => n.endsWith(".svg"))) {
          out.push({ file: f, rawName: defaultBaseName(f), isStroke: false });
        }
        for (const f of walkFiles(path.join(root, "optimized/outline"), (_, n) => n.endsWith(".svg"))) {
          out.push({ file: f, rawName: `outline_${defaultBaseName(f)}`, isStroke: true, strokeWidth: 2.0 });
        }
        return out;
      },
    },
    {
      id: "hi2",
      name: "Heroicons 2",
      projectUrl: "https://github.com/tailwindlabs/heroicons",
      license: "MIT",
      licenseUrl: "https://opensource.org/licenses/MIT",
      source: {
        type: "git",
        localName: "heroicons-2",
        url: "https://github.com/tailwindlabs/heroicons.git",
        sparse: ["/optimized/24/solid/", "/optimized/24/outline/", "/optimized/20/solid/"],
      },
      collect(root) {
        const out = [];
        for (const f of walkFiles(path.join(root, "optimized/24/solid"), (_, n) => n.endsWith(".svg"))) {
          out.push({ file: f, rawName: defaultBaseName(f), isStroke: false });
        }
        for (const f of walkFiles(path.join(root, "optimized/24/outline"), (_, n) => n.endsWith(".svg"))) {
          out.push({ file: f, rawName: `outline_${defaultBaseName(f)}`, isStroke: true, strokeWidth: 1.5 });
        }
        for (const f of walkFiles(path.join(root, "optimized/20/solid"), (_, n) => n.endsWith(".svg"))) {
          out.push({ file: f, rawName: `mini_${defaultBaseName(f)}`, isStroke: false });
        }
        return out;
      },
    },
    {
      id: "si",
      name: "Simple Icons",
      projectUrl: "https://simpleicons.org/",
      license: "CC0-1.0",
      licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
      source: {
        type: "git",
        localName: "simple-icons",
        url: "https://github.com/simple-icons/simple-icons.git",
        sparse: ["/icons/"],
      },
      collect(root) {
        return walkFiles(path.join(root, "icons"), (_, n) => n.endsWith(".svg")).map((f) => ({
          file: f,
          rawName: defaultBaseName(f),
        }));
      },
    },
    {
      id: "sl",
      name: "Simple Line Icons",
      projectUrl: "https://thesabbir.github.io/simple-line-icons/",
      license: "MIT",
      licenseUrl: "https://opensource.org/licenses/MIT",
      source: {
        type: "git",
        localName: "simple-line-icons",
        url: "https://github.com/thesabbir/simple-line-icons.git",
        sparse: ["/src/svgs/"],
      },
      collect(root) {
        return walkFiles(path.join(root, "src/svgs"), (_, n) => n.endsWith(".svg")).map((f) => ({
          file: f,
          rawName: defaultBaseName(f),
        }));
      },
    },
    {
      id: "im",
      name: "IcoMoon Free",
      projectUrl: "https://github.com/Keyamoon/IcoMoon-Free",
      license: "CC BY 4.0",
      licenseUrl: "https://github.com/Keyamoon/IcoMoon-Free/blob/master/License.txt",
      source: {
        type: "git",
        localName: "icomoon-free",
        url: "https://github.com/Keyamoon/IcoMoon-Free.git",
        sparse: ["/SVG/"],
      },
      collect(root) {
        return walkFiles(path.join(root, "SVG"), (_, n) => n.endsWith(".svg")).map((f) => ({
          file: f,
          rawName: defaultBaseName(f).replace(/^\d+-/, ""),
        }));
      },
    },
    {
      id: "bi",
      name: "BoxIcons",
      projectUrl: "https://github.com/atisawd/boxicons",
      license: "MIT",
      licenseUrl: "https://github.com/atisawd/boxicons/blob/main/LICENSE",
      source: { type: "npm", localName: "boxicons-core", pkg: "@boxicons/core@latest" },
      collect(root) {
        const out = [];
        for (const f of walkFiles(path.join(root, "package/svg/basic"), (_, n) => n.endsWith(".svg"))) {
          out.push({ file: f, rawName: defaultBaseName(f).replace(/^bx-/, "") });
        }
        for (const f of walkFiles(path.join(root, "package/svg/filled"), (_, n) => n.endsWith(".svg"))) {
          out.push({ file: f, rawName: `solid_${defaultBaseName(f).replace(/^bx-/, "")}` });
        }
        for (const f of walkFiles(path.join(root, "package/svg/brands"), (_, n) => n.endsWith(".svg"))) {
          out.push({ file: f, rawName: `logo_${defaultBaseName(f).replace(/^bx-/, "")}` });
        }
        return out;
      },
    },
    {
      id: "cg",
      name: "css.gg",
      projectUrl: "https://github.com/astrit/css.gg",
      license: "MIT",
      licenseUrl: "https://opensource.org/licenses/MIT",
      detectStroke: true,
      source: {
        type: "git",
        localName: "css.gg",
        url: "https://github.com/astrit/css.gg.git",
        sparse: ["/icons/svg/"],
      },
      collect(root) {
        return walkFiles(path.join(root, "icons/svg"), (_, n) => n.endsWith(".svg")).map((f) => ({
          file: f,
          rawName: defaultBaseName(f),
        }));
      },
    },
    {
      id: "vsc",
      name: "VS Code Codicons",
      projectUrl: "https://github.com/microsoft/vscode-codicons",
      license: "CC BY 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
      source: {
        type: "git",
        localName: "vscode-codicons",
        url: "https://github.com/microsoft/vscode-codicons.git",
        sparse: ["/src/icons/"],
      },
      collect(root) {
        return walkFiles(path.join(root, "src/icons"), (_, n) => n.endsWith(".svg")).map((f) => ({
          file: f,
          rawName: defaultBaseName(f),
        }));
      },
    },
    {
      id: "tb",
      name: "Tabler Icons",
      projectUrl: "https://github.com/tabler/tabler-icons",
      license: "MIT",
      licenseUrl: "https://opensource.org/licenses/MIT",
      source: {
        type: "git",
        localName: "tabler-icons",
        url: "https://github.com/tabler/tabler-icons.git",
        sparse: ["/icons/outline/", "/icons/filled/"],
      },
      collect(root) {
        const out = [];
        for (const f of walkFiles(path.join(root, "icons/outline"), (_, n) => n.endsWith(".svg"))) {
          out.push({ file: f, rawName: defaultBaseName(f), isStroke: true, strokeWidth: 2.0 });
        }
        for (const f of walkFiles(path.join(root, "icons/filled"), (_, n) => n.endsWith(".svg"))) {
          out.push({ file: f, rawName: `${defaultBaseName(f)}_filled`, isStroke: false });
        }
        return out;
      },
    },
    {
      id: "tfi",
      name: "Themify Icons",
      projectUrl: "https://github.com/lykmapipo/themify-icons",
      license: "MIT",
      licenseUrl: "https://github.com/thecreation/standard-icons/blob/master/modules/themify-icons/LICENSE",
      source: {
        type: "git",
        localName: "themify-icons",
        url: "https://github.com/lykmapipo/themify-icons.git",
        sparse: ["/SVG/"],
      },
      collect(root) {
        return walkFiles(path.join(root, "SVG"), (_, n) => n.endsWith(".svg")).map((f) => ({
          file: f,
          rawName: defaultBaseName(f),
        }));
      },
    },
    {
      id: "rx",
      name: "Radix Icons",
      projectUrl: "https://icons.radix-ui.com/",
      license: "MIT",
      licenseUrl: "https://github.com/radix-ui/icons/blob/master/LICENSE",
      defaultViewBox: "0 0 15 15",
      source: {
        type: "git",
        localName: "radix-icons",
        url: "https://github.com/radix-ui/icons.git",
        sparse: ["/packages/radix-icons/icons/"],
      },
      collect(root) {
        return walkFiles(path.join(root, "packages/radix-icons/icons"), (_, n) => n.endsWith(".svg")).map((f) => ({
          file: f,
          rawName: defaultBaseName(f),
        }));
      },
    },
    {
      id: "pi",
      name: "Phosphor Icons",
      projectUrl: "https://github.com/phosphor-icons/core",
      license: "MIT",
      licenseUrl: "https://github.com/phosphor-icons/core/blob/main/LICENSE",
      source: {
        type: "git",
        localName: "phosphor-icons",
        url: "https://github.com/phosphor-icons/core.git",
        sparse: ["/assets/"],
      },
      collect(root) {
        return walkFiles(path.join(root, "assets"), (_, n) => n.endsWith(".svg")).map((f) => ({
          file: f,
          rawName: defaultBaseName(f),
        }));
      },
    },
    {
      id: "lia",
      name: "Icons8 Line Awesome",
      projectUrl: "https://icons8.com/line-awesome",
      license: "MIT",
      licenseUrl: "https://github.com/icons8/line-awesome/blob/master/LICENSE.md",
      source: {
        type: "git",
        localName: "line-awesome",
        url: "https://github.com/icons8/line-awesome.git",
        sparse: ["/svg/"],
      },
      collect(root) {
        return walkFiles(path.join(root, "svg"), (_, n) => n.endsWith(".svg")).map((f) => ({
          file: f,
          rawName: defaultBaseName(f),
        }));
      },
    },
  ];
}

function generatePack(pack) {
  let version = "unknown";
  if (pack.source.type === "npm") {
    version = fetchNpmLatest(pack.source.localName, pack.source.pkg);
  } else {
    version = fetchGitSparse(
      pack.source.localName,
      pack.source.url,
      pack.source.branch,
      pack.source.sparse,
    );
  }

  const srcRoot = path.join(SOURCES_DIR, pack.source.localName);
  const collected = pack.collect(srcRoot);
  if (collected.length === 0) {
    throw new Error(`No SVG files collected for pack ${pack.id} from ${srcRoot}`);
  }

  // Deduplicate deterministic snake_case identifiers within the pack.
  const usedNames = new Set();
  const icons = [];
  for (const item of collected) {
    const rawSvg = fs.readFileSync(item.file, "utf8");
    const parsed = parseSvgContent(rawSvg, pack);
    if (!parsed) continue;
    if (item.isStroke !== undefined) parsed.isStroke = item.isStroke;
    if (item.strokeWidth !== undefined) parsed.strokeWidth = item.strokeWidth;
    if (item.multiColor !== undefined) parsed.multiColor = item.multiColor;

    const base = toSnakeCase(item.rawName);
    let fnName = base;
    let suffix = 2;
    while (usedNames.has(fnName)) {
      fnName = `${base}_${suffix}`;
      suffix += 1;
    }
    usedNames.add(fnName);

    icons.push({
      fnName,
      ...parsed,
    });
  }

  icons.sort((a, b) => (a.fnName < b.fnName ? -1 : a.fnName > b.fnName ? 1 : 0));

  const outPkgDir = path.join(PKG_DIR, pack.id);
  const outSrcDir = path.join(outPkgDir, "src");
  fs.rmSync(outPkgDir, { recursive: true, force: true });
  fs.mkdirSync(outSrcDir, { recursive: true });

  const pkgBlood = `Package {
    name: "blood_icons.${pack.id}"
    version: "0.1.0"
    caps: []
    test_caps: []
    deps: [
        Dep { name: "blood_icons" }
    ]
}
`;
  fs.writeFileSync(path.join(outPkgDir, "package.blood"), pkgBlood);

  const shardCount = Math.ceil(icons.length / SHARD_SIZE);
  const padWidth = Math.max(2, String(shardCount).length);
  for (let s = 0; s < shardCount; s++) {
    const chunk = icons.slice(s * SHARD_SIZE, (s + 1) * SHARD_SIZE);
    const lines = [
      `/// Generated ${pack.name} icons for Blood (\`blood_icons.${pack.id}\`).`,
      `/// Source: ${pack.projectUrl} (${version}) — License: ${pack.license}`,
      `namespace blood_icons.${pack.id}`,
      "",
    ];
    for (const ic of chunk) {
      const swLit = Number.isInteger(ic.strokeWidth) ? `${ic.strokeWidth}.0` : `${ic.strokeWidth}`;
      lines.push(
        `pub fn ${ic.fnName}() -> blood_icons.Icon { blood_icons.Icon { pack: "${escapeBloodStr(pack.id)}", name: "${escapeBloodStr(ic.fnName)}", view_box: "${escapeBloodStr(ic.viewBox)}", body: "${escapeBloodStr(ic.body)}", is_stroke: ${ic.isStroke}, stroke_width: ${swLit}, multi_color: ${ic.multiColor} } }`,
      );
    }
    lines.push("");
    const fileName = `icons_${String(s).padStart(padWidth, "0")}.blood`;
    fs.writeFileSync(path.join(outSrcDir, fileName), lines.join("\n"));
  }

  const first = icons[0];
  const last = icons[icons.length - 1];
  const testBlood = `namespace blood_icons.${pack.id}.tests

test "${pack.id} pack exports valid icons" {
    let a = blood_icons.${pack.id}.${first.fnName}()
    assert a.pack == "${pack.id}"
    assert !a.body.is_empty()
    let svg = blood_icons.to_svg(a, 24u32, "#1E232E")
    assert svg.starts_with("<svg ")
    let b = blood_icons.${pack.id}.${last.fnName}()
    assert b.pack == "${pack.id}"
    assert !b.body.is_empty()
}
`;
  fs.writeFileSync(path.join(outSrcDir, `${pack.id}_tests.blood`), testBlood);

  console.log(`[ok] ${pack.id.padEnd(4)} ${pack.name.padEnd(24)} ${String(icons.length).padStart(5)} icons  (${version})`);
  return {
    id: pack.id,
    name: pack.name,
    namespace: `blood_icons.${pack.id}`,
    path: `pkg/${pack.id}`,
    count: icons.length,
    version,
    projectUrl: pack.projectUrl,
    license: pack.license,
    licenseUrl: pack.licenseUrl,
  };
}

function main() {
  fs.mkdirSync(SOURCES_DIR, { recursive: true });
  fs.mkdirSync(PKG_DIR, { recursive: true });

  const defs = makePackDefs().filter((p) => !onlyPacks || onlyPacks.has(p.id));
  const summary = [];
  for (const pack of defs) {
    try {
      summary.push(generatePack(pack));
    } catch (err) {
      console.error(`[err] ${pack.id}: ${err.message}`);
      process.exitCode = 1;
    }
  }

  const manifestPath = path.join(REPO_ROOT, "icons_manifest.json");
  let merged = summary;
  if (onlyPacks && fs.existsSync(manifestPath)) {
    const prev = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    const byId = new Map();
    for (const p of prev.packs || []) byId.set(p.id, p);
    for (const p of summary) byId.set(p.id, p);
    merged = Array.from(byId.values()).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  } else {
    merged = [...summary].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
  const totalIcons = merged.reduce((acc, s) => acc + s.count, 0);
  fs.writeFileSync(
    manifestPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        packCount: merged.length,
        totalIcons,
        packs: merged,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`\nTotal: ${merged.length} packs, ${totalIcons} icons -> ${manifestPath}`);

  if (!keepSources) {
    fs.rmSync(SOURCES_DIR, { recursive: true, force: true });
  }
}

main();

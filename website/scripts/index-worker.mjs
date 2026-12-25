import { parentPort, workerData } from "node:worker_threads";
import { Resvg } from "@resvg/resvg-js";
import {
  PACKED_BYTES,
  computeDescriptorFromRgba,
  packDescriptor4Bit,
} from "../src/lib/shape-descriptor.mjs";

const RENDER_SIZE = 96;

function buildIndexSvg(item) {
  const vb = item.viewBox || "0 0 24 24";
  const body = (item.body || "").replaceAll("currentColor", "#000000");
  const xlinkAttr = body.includes("xlink:") ? ' xmlns:xlink="http://www.w3.org/1999/xlink"' : "";

  if (item.multiColor) {
    return `<svg xmlns="http://www.w3.org/2000/svg"${xlinkAttr} width="${RENDER_SIZE}" height="${RENDER_SIZE}" viewBox="${vb}" color="#000000">${body}</svg>`;
  }
  if (item.isStroke) {
    const sw = item.strokeWidth > 0 ? item.strokeWidth : 2;
    return `<svg xmlns="http://www.w3.org/2000/svg"${xlinkAttr} width="${RENDER_SIZE}" height="${RENDER_SIZE}" viewBox="${vb}" fill="none" stroke="#000000" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" color="#000000">${body}</svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg"${xlinkAttr} width="${RENDER_SIZE}" height="${RENDER_SIZE}" viewBox="${vb}" fill="#000000" color="#000000">${body}</svg>`;
}

const { items, startOffset } = workerData;
const out = new Uint8Array(items.length * PACKED_BYTES);
let failed = 0;
let blank = 0;

for (let i = 0; i < items.length; i++) {
  try {
    const svg = buildIndexSvg(items[i]);
    const resvg = new Resvg(svg, {
      fitTo: { mode: "width", value: RENDER_SIZE },
      font: { loadSystemFonts: false },
    });
    const rendered = resvg.render();
    const pixels = rendered.pixels;
    const desc = computeDescriptorFromRgba(pixels, rendered.width, rendered.height);
    if (desc) {
      packDescriptor4Bit(desc, out, i * PACKED_BYTES);
    } else {
      blank++;
    }
  } catch {
    failed++;
  }
}

parentPort.postMessage(
  {
    startOffset,
    count: items.length,
    failed,
    blank,
    buffer: out.buffer,
  },
  [out.buffer],
);

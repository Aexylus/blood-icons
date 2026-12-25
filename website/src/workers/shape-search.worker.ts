import {
  computeDescriptorFromRgba,
  extractQueryFromUnpacked,
  scoreIcon,
  unpackAllDescriptors,
} from "../lib/shape-descriptor.mjs";

type InitMessage = {
  type: "init";
  shapesUrl: string;
  totalIcons: number;
  packRanges: Array<{ id: string; startIndex: number; count: number }>;
};

type SearchSketchMessage = {
  type: "search-sketch";
  requestId: number;
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  packRange?: [number, number] | null;
  limit?: number;
  threshold?: number;
};

type SearchSimilarMessage = {
  type: "search-similar";
  requestId: number;
  iconGlobalIndex: number;
  packRange?: [number, number] | null;
  limit?: number;
  threshold?: number;
};

export type WorkerRequest = InitMessage | SearchSketchMessage | SearchSimilarMessage;

export type WorkerResponse =
  | { type: "ready"; totalIcons: number; loadMs: number }
  | { type: "error"; message: string; requestId?: number }
  | {
      type: "results";
      requestId: number;
      mode: "sketch" | "similar";
      indices: Int32Array;
      scores: Float32Array;
      packCounts: Record<string, number>;
      elapsedMs: number;
      blank?: boolean;
      targetIconIndex?: number;
    };

let unpacked: Uint8Array | null = null;
let hogNorm: Float32Array | null = null;
let occNorm: Float32Array | null = null;
let totalIcons = 0;
let packRanges: Array<{ id: string; startIndex: number; count: number }> = [];

async function maybeGunzip(rawBuffer: ArrayBuffer): Promise<Uint8Array> {
  const bytes = new Uint8Array(rawBuffer);
  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  if (!isGzip) return bytes;

  if (typeof DecompressionStream !== "function") {
    throw new Error("Browser does not support DecompressionStream('gzip').");
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  const out = await new Response(stream).arrayBuffer();
  return new Uint8Array(out);
}

function rankAgainstQuery(
  queryVec: Float32Array,
  requestId: number,
  mode: "sketch" | "similar",
  threshold: number,
  limit: number,
  packRange?: [number, number] | null,
  targetIconIndex?: number,
): void {
  if (!unpacked || !hogNorm || !occNorm) {
    self.postMessage({
      type: "error",
      requestId,
      message: "Shape index is still loading.",
    } satisfies WorkerResponse);
    return;
  }

  const t0 = performance.now();
  const scoresAll = new Float32Array(totalIcons);
  const packCounts: Record<string, number> = {};

  for (let p = 0; p < packRanges.length; p++) {
    const pack = packRanges[p];
    const start = pack.startIndex;
    const end = start + pack.count;
    let count = 0;
    for (let i = start; i < end; i++) {
      const s = scoreIcon(queryVec, unpacked, hogNorm, occNorm, i);
      scoresAll[i] = s;
      if (s >= threshold) count++;
    }
    packCounts[pack.id] = count;
  }

  const rangeStart = packRange ? Math.max(0, packRange[0]) : 0;
  const rangeEnd = packRange ? Math.min(totalIcons, packRange[0] + packRange[1]) : totalIcons;

  const candidateIndices: number[] = [];
  for (let i = rangeStart; i < rangeEnd; i++) {
    if (scoresAll[i] >= threshold) {
      candidateIndices.push(i);
    }
  }

  // Always return a ranked list even when a sketch has few high-threshold matches
  let workIndices = candidateIndices;
  if (workIndices.length < Math.min(packRange ? 150 : 240, limit)) {
    workIndices = new Array<number>(Math.max(0, rangeEnd - rangeStart));
    for (let i = rangeStart; i < rangeEnd; i++) {
      workIndices[i - rangeStart] = i;
    }
  }

  workIndices.sort((a, b) => scoresAll[b] - scoresAll[a]);
  const outLen = Math.min(limit, workIndices.length);
  const indices = new Int32Array(outLen);
  const scores = new Float32Array(outLen);
  for (let k = 0; k < outLen; k++) {
    const idx = workIndices[k];
    indices[k] = idx;
    scores[k] = scoresAll[idx];
  }

  const elapsedMs = performance.now() - t0;
  const response: WorkerResponse = {
    type: "results",
    requestId,
    mode,
    indices,
    scores,
    packCounts,
    elapsedMs,
    targetIconIndex,
  };
  self.postMessage(response, { transfer: [indices.buffer, scores.buffer] });
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === "init") {
      const t0 = performance.now();
      const res = await fetch(msg.shapesUrl);
      if (!res.ok) {
        throw new Error(`Failed to fetch shape index (${res.status})`);
      }
      const raw = await res.arrayBuffer();
      const packed = await maybeGunzip(raw);
      const unpackedData = unpackAllDescriptors(packed, msg.totalIcons);
      unpacked = unpackedData.unpacked;
      hogNorm = unpackedData.hogNorm;
      occNorm = unpackedData.occNorm;
      totalIcons = msg.totalIcons;
      packRanges = msg.packRanges;

      const loadMs = performance.now() - t0;
      self.postMessage({
        type: "ready",
        totalIcons,
        loadMs,
      } satisfies WorkerResponse);
      return;
    }

    if (msg.type === "search-sketch") {
      const query = computeDescriptorFromRgba(msg.rgba, msg.width, msg.height);
      if (!query) {
        self.postMessage({
          type: "results",
          requestId: msg.requestId,
          mode: "sketch",
          indices: new Int32Array(0),
          scores: new Float32Array(0),
          packCounts: {},
          elapsedMs: 0,
          blank: true,
        } satisfies WorkerResponse);
        return;
      }
      rankAgainstQuery(
        query,
        msg.requestId,
        "sketch",
        msg.threshold ?? 0.56,
        msg.limit ?? 1500,
        msg.packRange,
      );
      return;
    }

    if (msg.type === "search-similar") {
      if (!unpacked || !hogNorm || !occNorm) {
        throw new Error("Shape index is not ready yet.");
      }
      const query = extractQueryFromUnpacked(unpacked, hogNorm, occNorm, msg.iconGlobalIndex);
      rankAgainstQuery(
        query,
        msg.requestId,
        "similar",
        msg.threshold ?? 0.62,
        msg.limit ?? 800,
        msg.packRange,
        msg.iconGlobalIndex,
      );
    }
  } catch (err) {
    self.postMessage({
      type: "error",
      requestId: "requestId" in msg ? msg.requestId : undefined,
      message: err instanceof Error ? err.message : String(err),
    } satisfies WorkerResponse);
  }
};

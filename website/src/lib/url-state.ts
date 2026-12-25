import type { Stroke, StrokePoint } from "@/components/DrawPad";

export interface StudioSearch {
  q?: string;
  icon?: string;
  similar?: string;
  mode?: "stroke" | "fill" | "color";
  sort?: "alpha";
  draw?: string;
}

const VALID_MODES = new Set(["stroke", "fill", "color"]);
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const B64_LOOKUP = new Map<string, number>();
for (let i = 0; i < B64.length; i++) {
  B64_LOOKUP.set(B64[i], i);
}

const MAX_ENCODED_POINTS = 350;
const RDP_EPSILON = 0.01;

export function parseStudioSearch(raw: Record<string, unknown>): StudioSearch {
  const out: StudioSearch = {};

  if (typeof raw.q === "string") {
    const trimmed = raw.q.trim();
    if (trimmed) out.q = trimmed;
  }

  if (typeof raw.icon === "string") {
    const trimmed = raw.icon.trim();
    if (trimmed && trimmed.includes(".")) out.icon = trimmed;
  }

  if (typeof raw.similar === "string") {
    const trimmed = raw.similar.trim();
    if (trimmed && trimmed.includes(".")) out.similar = trimmed;
  }

  if (typeof raw.mode === "string" && VALID_MODES.has(raw.mode)) {
    out.mode = raw.mode as "stroke" | "fill" | "color";
  }

  if (raw.sort === "alpha") {
    out.sort = "alpha";
  }

  if (typeof raw.draw === "string") {
    const trimmed = raw.draw.trim();
    if (trimmed) out.draw = trimmed;
  }

  return out;
}

function pointToSegmentDist(p: StrokePoint, a: StrokePoint, b: StrokePoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-10) {
    return Math.hypot(p.x - a.x, p.y - a.y);
  }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function simplifyRdp(points: Stroke, epsilon: number): Stroke {
  if (points.length <= 2) return points;

  let maxDist = -1;
  let splitIdx = 0;
  const first = points[0];
  const last = points[points.length - 1];

  for (let i = 1; i < points.length - 1; i++) {
    const d = pointToSegmentDist(points[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      splitIdx = i;
    }
  }

  if (maxDist > epsilon) {
    const left = simplifyRdp(points.slice(0, splitIdx + 1), epsilon);
    const right = simplifyRdp(points.slice(splitIdx), epsilon);
    return left.slice(0, -1).concat(right);
  }

  return [first, last];
}

function quantizeCoord(v: number): number {
  return Math.max(0, Math.min(63, Math.round(v * 63)));
}

/**
 * Encodes strokes compactly into a URL-safe 6-bit Base64 string (`.` separates strokes,
 * 2 characters encode each quantized `(x, y)` point on a 64x64 grid).
 */
export function encodeStrokes(strokes: Stroke[]): string {
  if (strokes.length === 0) return "";

  const simplified: Array<Array<[number, number]>> = [];
  let totalPoints = 0;

  for (const stroke of strokes) {
    if (stroke.length === 0) continue;
    const reduced = simplifyRdp(stroke, RDP_EPSILON);
    const deduped: Array<[number, number]> = [];
    for (const pt of reduced) {
      const qx = quantizeCoord(pt.x);
      const qy = quantizeCoord(pt.y);
      const prev = deduped[deduped.length - 1];
      if (!prev || prev[0] !== qx || prev[1] !== qy) {
        deduped.push([qx, qy]);
      }
    }
    if (deduped.length > 0) {
      simplified.push(deduped);
      totalPoints += deduped.length;
    }
  }

  if (simplified.length === 0) return "";

  const stride = totalPoints > MAX_ENCODED_POINTS ? Math.ceil(totalPoints / MAX_ENCODED_POINTS) : 1;
  const segments: string[] = [];

  for (const pts of simplified) {
    let seg = "";
    for (let i = 0; i < pts.length; i += stride) {
      seg += B64[pts[i][0]] + B64[pts[i][1]];
    }
    if (stride > 1 && pts.length > 1 && (pts.length - 1) % stride !== 0) {
      const last = pts[pts.length - 1];
      seg += B64[last[0]] + B64[last[1]];
    }
    if (seg.length >= 2) segments.push(seg);
  }

  return segments.join(".");
}

/**
 * Decodes a compact URL-safe stroke string back into normalized `[0, 1]` strokes.
 */
export function decodeStrokes(encoded?: string): Stroke[] {
  if (!encoded) return [];
  const rawSegments = encoded.split(".");
  const strokes: Stroke[] = [];

  for (const seg of rawSegments) {
    if (seg.length < 2) continue;
    const pts: Stroke = [];
    for (let i = 0; i + 1 < seg.length; i += 2) {
      const qx = B64_LOOKUP.get(seg[i]);
      const qy = B64_LOOKUP.get(seg[i + 1]);
      if (qx === undefined || qy === undefined) {
        pts.length = 0;
        break;
      }
      pts.push({ x: qx / 63, y: qy / 63 });
    }
    if (pts.length > 0) {
      strokes.push(pts);
    }
  }

  return strokes;
}

/**
 * Shared pure-math shape descriptor extraction, quantization, and scoring helpers
 * used identically by the Node build-time indexer and the in-browser Web Worker.
 */

export const DESCRIPTOR_SCHEMA_VERSION = 1;
export const CANON_SIZE = 64;
export const INNER_SIZE = 52;
export const HOG_GRID = 4;
export const HOG_BINS = 8;
export const HOG_DIMS = HOG_GRID * HOG_GRID * HOG_BINS; // 128
export const OCC_GRID = 8;
export const OCC_DIMS = OCC_GRID * OCC_GRID; // 64
export const DESCRIPTOR_DIMS = HOG_DIMS + OCC_DIMS; // 192
export const PACKED_BYTES = DESCRIPTOR_DIMS / 2; // 96
export const QUANT_MAX_VAL = 0.3;
export const HOG_WEIGHT = 0.68;
export const OCC_WEIGHT = 0.32;

const GAUSS_KERNEL = [1, 2, 1, 2, 4, 2, 1, 2, 1];

/**
 * Extracts a normalized [0, 1] ink density map from RGBA8 pixel data.
 * Detects solid full-bleed square badge icons (e.g. devicons/simple-icons tiles)
 * and uses color contrast against the corner background instead of raw alpha.
 */
export function extractInkMapFromRgba(rgba, width, height) {
  const total = width * height;
  const ink = new Float32Array(total);
  if (total === 0) return ink;

  // Check border opacity to detect full-bleed square badges
  let borderCount = 0;
  let opaqueBorder = 0;
  for (let x = 0; x < width; x++) {
    borderCount++;
    if (rgba[x * 4 + 3] > 204) opaqueBorder++;
    if (height > 1) {
      borderCount++;
      if (rgba[((height - 1) * width + x) * 4 + 3] > 204) opaqueBorder++;
    }
  }
  for (let y = 1; y < height - 1; y++) {
    borderCount++;
    if (rgba[y * width * 4 + 3] > 204) opaqueBorder++;
    if (width > 1) {
      borderCount++;
      if (rgba[(y * width + (width - 1)) * 4 + 3] > 204) opaqueBorder++;
    }
  }

  const isFullBleed = borderCount > 0 && opaqueBorder / borderCount > 0.9;
  if (isFullBleed) {
    // Average the 4 corner pixels as background reference
    const corners = [
      0,
      Math.max(0, width - 1) * 4,
      Math.max(0, height - 1) * width * 4,
      Math.max(0, total - 1) * 4,
    ];
    let r0 = 0;
    let g0 = 0;
    let b0 = 0;
    for (let k = 0; k < 4; k++) {
      const o = corners[k];
      r0 += rgba[o];
      g0 += rgba[o + 1];
      b0 += rgba[o + 2];
    }
    r0 *= 0.25;
    g0 *= 0.25;
    b0 *= 0.25;

    for (let i = 0; i < total; i++) {
      const o = i * 4;
      const dr = Math.abs(rgba[o] - r0);
      const dg = Math.abs(rgba[o + 1] - g0);
      const db = Math.abs(rgba[o + 2] - b0);
      const diff = dr > dg ? (dr > db ? dr : db) : dg > db ? dg : db;
      const v = diff / 160;
      ink[i] = v > 1 ? 1 : v;
    }
  } else {
    for (let i = 0; i < total; i++) {
      ink[i] = rgba[i * 4 + 3] / 255;
    }
  }

  return ink;
}

/**
 * Crops tightly to the active ink bounding box and resamples into a centered
 * 64x64 canonical buffer with soft aspect-ratio damping (ar^0.75).
 * Returns null if the ink map is effectively empty.
 */
export function normalizeToCanonical64(ink, width, height) {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let active = 0;

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (ink[row + x] > 0.08) {
        active++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (active < 3 || maxX < minX || maxY < minY) {
    return null;
  }

  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const ar = bw / bh;
  const effAr = Math.pow(ar, 0.75);

  let dstW;
  let dstH;
  if (effAr >= 1) {
    dstW = INNER_SIZE;
    dstH = Math.max(6, Math.round(INNER_SIZE / effAr));
  } else {
    dstH = INNER_SIZE;
    dstW = Math.max(6, Math.round(INNER_SIZE * effAr));
  }

  const offX = Math.floor((CANON_SIZE - dstW) / 2);
  const offY = Math.floor((CANON_SIZE - dstH) / 2);
  const out = new Float32Array(CANON_SIZE * CANON_SIZE);

  const srcStepX = bw / dstW;
  const srcStepY = bh / dstH;
  const downsample = srcStepX > 1 || srcStepY > 1;
  let maxVal = 0;

  if (downsample) {
    // Exact fractional box/area averaging so thin strokes never drop out
    for (let dy = 0; dy < dstH; dy++) {
      const sy0 = minY + dy * srcStepY;
      const sy1 = sy0 + srcStepY;
      const iy0 = Math.floor(sy0);
      const iy1 = Math.min(height - 1, Math.floor(sy1 - 1e-6));
      const dstRow = (offY + dy) * CANON_SIZE + offX;

      for (let dx = 0; dx < dstW; dx++) {
        const sx0 = minX + dx * srcStepX;
        const sx1 = sx0 + srcStepX;
        const ix0 = Math.floor(sx0);
        const ix1 = Math.min(width - 1, Math.floor(sx1 - 1e-6));

        let sum = 0;
        let wsum = 0;
        for (let iy = iy0; iy <= iy1; iy++) {
          const wy = Math.min(sy1, iy + 1) - Math.max(sy0, iy);
          if (wy <= 0) continue;
          const srcRow = iy * width;
          for (let ix = ix0; ix <= ix1; ix++) {
            const wx = Math.min(sx1, ix + 1) - Math.max(sx0, ix);
            if (wx <= 0) continue;
            const w = wx * wy;
            sum += ink[srcRow + ix] * w;
            wsum += w;
          }
        }
        const v = wsum > 0 ? sum / wsum : 0;
        out[dstRow + dx] = v;
        if (v > maxVal) maxVal = v;
      }
    }
  } else {
    // Smooth bilinear upsampling
    for (let dy = 0; dy < dstH; dy++) {
      const sy = minY + (dy + 0.5) * srcStepY - 0.5;
      const iy0 = Math.max(0, Math.min(height - 1, Math.floor(sy)));
      const iy1 = Math.min(height - 1, iy0 + 1);
      const fy = Math.max(0, Math.min(1, sy - iy0));
      const dstRow = (offY + dy) * CANON_SIZE + offX;

      for (let dx = 0; dx < dstW; dx++) {
        const sx = minX + (dx + 0.5) * srcStepX - 0.5;
        const ix0 = Math.max(0, Math.min(width - 1, Math.floor(sx)));
        const ix1 = Math.min(width - 1, ix0 + 1);
        const fx = Math.max(0, Math.min(1, sx - ix0));

        const v00 = ink[iy0 * width + ix0];
        const v10 = ink[iy0 * width + ix1];
        const v01 = ink[iy1 * width + ix0];
        const v11 = ink[iy1 * width + ix1];
        const v = (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy;
        out[dstRow + dx] = v;
        if (v > maxVal) maxVal = v;
      }
    }
  }

  if (maxVal > 0.01 && maxVal < 0.999) {
    const inv = 1 / maxVal;
    for (let i = 0; i < out.length; i++) {
      out[i] *= inv;
    }
  }

  return out;
}

function l2HysNormalize(vec, clip) {
  let sq = 0;
  for (let i = 0; i < vec.length; i++) {
    sq += vec[i] * vec[i];
  }
  if (sq <= 1e-12) return;
  let inv = 1 / Math.sqrt(sq);
  sq = 0;
  for (let i = 0; i < vec.length; i++) {
    let v = vec[i] * inv;
    if (v > clip) v = clip;
    vec[i] = v;
    sq += v * v;
  }
  if (sq <= 1e-12) return;
  inv = 1 / Math.sqrt(sq);
  for (let i = 0; i < vec.length; i++) {
    vec[i] *= inv;
  }
}

/**
 * Computes the 192-dimensional descriptor from a canonical 64x64 ink map:
 * - [0..127]:  4x4 spatial cells x 8 unsigned edge orientation bins ([0, pi))
 * - [128..191]: 8x8 sqrt-compressed contour occupancy grid
 */
export function computeDescriptorFromCanonical64(norm64) {
  const N = CANON_SIZE;
  const smooth = new Float32Array(N * N);

  // 3x3 Gaussian smoothing
  for (let y = 0; y < N; y++) {
    const y0 = y > 0 ? y - 1 : 0;
    const y2 = y < N - 1 ? y + 1 : N - 1;
    const row = y * N;
    for (let x = 0; x < N; x++) {
      const x0 = x > 0 ? x - 1 : 0;
      const x2 = x < N - 1 ? x + 1 : N - 1;
      const v =
        norm64[y0 * N + x0] * GAUSS_KERNEL[0] +
        norm64[y0 * N + x] * GAUSS_KERNEL[1] +
        norm64[y0 * N + x2] * GAUSS_KERNEL[2] +
        norm64[row + x0] * GAUSS_KERNEL[3] +
        norm64[row + x] * GAUSS_KERNEL[4] +
        norm64[row + x2] * GAUSS_KERNEL[5] +
        norm64[y2 * N + x0] * GAUSS_KERNEL[6] +
        norm64[y2 * N + x] * GAUSS_KERNEL[7] +
        norm64[y2 * N + x2] * GAUSS_KERNEL[8];
      smooth[row + x] = v * 0.0625;
    }
  }

  const hog = new Float32Array(HOG_DIMS);
  const occ = new Float32Array(OCC_DIMS);
  const invPiBins = HOG_BINS / Math.PI;
  const hogScale = HOG_GRID / N;
  const occScale = OCC_GRID / N;

  for (let y = 1; y < N - 1; y++) {
    const r0 = (y - 1) * N;
    const r1 = y * N;
    const r2 = (y + 1) * N;
    const cy = (y + 0.5) * hogScale - 0.5;
    const oy = (y + 0.5) * occScale - 0.5;

    const cy0 = Math.max(0, Math.min(HOG_GRID - 1, Math.floor(cy)));
    const cy1 = Math.max(0, Math.min(HOG_GRID - 1, cy0 + 1));
    const fcy1 = Math.max(0, Math.min(1, cy - cy0));
    const fcy0 = 1 - fcy1;

    const oy0 = Math.max(0, Math.min(OCC_GRID - 1, Math.floor(oy)));
    const oy1 = Math.max(0, Math.min(OCC_GRID - 1, oy0 + 1));
    const foy1 = Math.max(0, Math.min(1, oy - oy0));
    const foy0 = 1 - foy1;

    for (let x = 1; x < N - 1; x++) {
      const s00 = smooth[r0 + x - 1];
      const s01 = smooth[r0 + x];
      const s02 = smooth[r0 + x + 1];
      const s10 = smooth[r1 + x - 1];
      const s12 = smooth[r1 + x + 1];
      const s20 = smooth[r2 + x - 1];
      const s21 = smooth[r2 + x];
      const s22 = smooth[r2 + x + 1];

      const gx = -s00 + s02 - 2 * s10 + 2 * s12 - s20 + s22;
      const gy = -s00 - 2 * s01 - s02 + s20 + 2 * s21 + s22;
      const mag = Math.hypot(gx, gy);
      if (mag <= 1e-4) continue;

      // Unsigned orientation [0, pi) so double-edged strokes match solid silhouettes
      let theta = Math.atan2(gy, gx);
      if (theta < 0) theta += Math.PI;
      if (theta >= Math.PI) theta -= Math.PI;

      const bf = theta * invPiBins;
      const b0 = Math.floor(bf) & (HOG_BINS - 1);
      const b1 = (b0 + 1) & (HOG_BINS - 1);
      const fb1 = bf - Math.floor(bf);
      const fb0 = 1 - fb1;

      const cx = (x + 0.5) * hogScale - 0.5;
      const cx0 = Math.max(0, Math.min(HOG_GRID - 1, Math.floor(cx)));
      const cx1 = Math.max(0, Math.min(HOG_GRID - 1, cx0 + 1));
      const fcx1 = Math.max(0, Math.min(1, cx - cx0));
      const fcx0 = 1 - fcx1;

      const w00 = mag * fcy0 * fcx0;
      const w10 = mag * fcy0 * fcx1;
      const w01 = mag * fcy1 * fcx0;
      const w11 = mag * fcy1 * fcx1;

      const i00 = (cy0 * HOG_GRID + cx0) * HOG_BINS;
      const i10 = (cy0 * HOG_GRID + cx1) * HOG_BINS;
      const i01 = (cy1 * HOG_GRID + cx0) * HOG_BINS;
      const i11 = (cy1 * HOG_GRID + cx1) * HOG_BINS;

      hog[i00 + b0] += w00 * fb0;
      hog[i00 + b1] += w00 * fb1;
      hog[i10 + b0] += w10 * fb0;
      hog[i10 + b1] += w10 * fb1;
      hog[i01 + b0] += w01 * fb0;
      hog[i01 + b1] += w01 * fb1;
      hog[i11 + b0] += w11 * fb0;
      hog[i11 + b1] += w11 * fb1;

      const ox = (x + 0.5) * occScale - 0.5;
      const ox0 = Math.max(0, Math.min(OCC_GRID - 1, Math.floor(ox)));
      const ox1 = Math.max(0, Math.min(OCC_GRID - 1, ox0 + 1));
      const fox1 = Math.max(0, Math.min(1, ox - ox0));
      const fox0 = 1 - fox1;

      occ[oy0 * OCC_GRID + ox0] += mag * foy0 * fox0;
      occ[oy0 * OCC_GRID + ox1] += mag * foy0 * fox1;
      occ[oy1 * OCC_GRID + ox0] += mag * foy1 * fox0;
      occ[oy1 * OCC_GRID + ox1] += mag * foy1 * fox1;
    }
  }

  l2HysNormalize(hog, 0.25);

  for (let i = 0; i < OCC_DIMS; i++) {
    occ[i] = Math.sqrt(occ[i]);
  }
  l2HysNormalize(occ, 0.3);

  const desc = new Float32Array(DESCRIPTOR_DIMS);
  desc.set(hog, 0);
  desc.set(occ, HOG_DIMS);
  return desc;
}

/**
 * Computes a 192-D shape descriptor directly from an RGBA buffer.
 * Returns null if the image is blank.
 */
export function computeDescriptorFromRgba(rgba, width, height) {
  const ink = extractInkMapFromRgba(rgba, width, height);
  const norm = normalizeToCanonical64(ink, width, height);
  if (!norm) return null;
  return computeDescriptorFromCanonical64(norm);
}

/**
 * Packs a 192-element float descriptor into 96 bytes (two 4-bit nibbles per byte).
 */
export function packDescriptor4Bit(vec192, out, byteOffset) {
  const scale = 15 / QUANT_MAX_VAL;
  for (let i = 0; i < DESCRIPTOR_DIMS; i += 2) {
    let q0 = Math.round(vec192[i] * scale);
    let q1 = Math.round(vec192[i + 1] * scale);
    if (q0 < 0) q0 = 0;
    else if (q0 > 15) q0 = 15;
    if (q1 < 0) q1 = 0;
    else if (q1 > 15) q1 = 15;
    out[byteOffset + (i >> 1)] = (q0 << 4) | q1;
  }
}

/**
 * Unpacks packed 4-bit shapes buffer into flat Uint8Array(totalIcons * 192)
 * and precomputes per-icon L2 norms for fast cosine similarity scans.
 */
export function unpackAllDescriptors(packedBytes, totalIcons) {
  const unpacked = new Uint8Array(totalIcons * DESCRIPTOR_DIMS);
  const hogNorm = new Float32Array(totalIcons);
  const occNorm = new Float32Array(totalIcons);

  for (let i = 0; i < totalIcons; i++) {
    const pOff = i * PACKED_BYTES;
    const uOff = i * DESCRIPTOR_DIMS;

    let hSq = 0;
    for (let j = 0; j < HOG_DIMS; j += 2) {
      const b = packedBytes[pOff + (j >> 1)];
      const q0 = b >> 4;
      const q1 = b & 0x0f;
      unpacked[uOff + j] = q0;
      unpacked[uOff + j + 1] = q1;
      hSq += q0 * q0 + q1 * q1;
    }
    hogNorm[i] = hSq > 0 ? Math.sqrt(hSq) : 0;

    let oSq = 0;
    for (let j = HOG_DIMS; j < DESCRIPTOR_DIMS; j += 2) {
      const b = packedBytes[pOff + (j >> 1)];
      const q0 = b >> 4;
      const q1 = b & 0x0f;
      unpacked[uOff + j] = q0;
      unpacked[uOff + j + 1] = q1;
      oSq += q0 * q0 + q1 * q1;
    }
    occNorm[i] = oSq > 0 ? Math.sqrt(oSq) : 0;
  }

  return { unpacked, hogNorm, occNorm };
}

/**
 * Scores one unpacked icon against a unit-normalized 192-D query descriptor.
 */
export function scoreIcon(queryVec192, unpacked, hogNorm, occNorm, iconIdx) {
  const uOff = iconIdx * DESCRIPTOR_DIMS;
  const hn = hogNorm[iconIdx];
  const on = occNorm[iconIdx];
  if (hn === 0 && on === 0) return 0;

  let hDot = 0;
  if (hn > 0) {
    for (let j = 0; j < HOG_DIMS; j++) {
      const v = unpacked[uOff + j];
      if (v !== 0) hDot += queryVec192[j] * v;
    }
  }

  let oDot = 0;
  if (on > 0) {
    for (let j = HOG_DIMS; j < DESCRIPTOR_DIMS; j++) {
      const v = unpacked[uOff + j];
      if (v !== 0) oDot += queryVec192[j] * v;
    }
  }

  return (hn > 0 ? HOG_WEIGHT * (hDot / hn) : 0) + (on > 0 ? OCC_WEIGHT * (oDot / on) : 0);
}

/**
 * Extracts a unit-normalized 192-D query descriptor directly from an already-indexed icon.
 */
export function extractQueryFromUnpacked(unpacked, hogNorm, occNorm, iconIdx) {
  const out = new Float32Array(DESCRIPTOR_DIMS);
  const uOff = iconIdx * DESCRIPTOR_DIMS;
  const hn = hogNorm[iconIdx];
  const on = occNorm[iconIdx];
  if (hn > 0) {
    const inv = 1 / hn;
    for (let j = 0; j < HOG_DIMS; j++) {
      out[j] = unpacked[uOff + j] * inv;
    }
  }
  if (on > 0) {
    const inv = 1 / on;
    for (let j = HOG_DIMS; j < DESCRIPTOR_DIMS; j++) {
      out[j] = unpacked[uOff + j] * inv;
    }
  }
  return out;
}

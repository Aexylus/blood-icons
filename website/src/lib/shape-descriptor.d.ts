export const DESCRIPTOR_SCHEMA_VERSION: number;
export const CANON_SIZE: number;
export const INNER_SIZE: number;
export const HOG_GRID: number;
export const HOG_BINS: number;
export const HOG_DIMS: number;
export const OCC_GRID: number;
export const OCC_DIMS: number;
export const DESCRIPTOR_DIMS: number;
export const PACKED_BYTES: number;
export const QUANT_MAX_VAL: number;
export const HOG_WEIGHT: number;
export const OCC_WEIGHT: number;

export function extractInkMapFromRgba(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
): Float32Array;

export function normalizeToCanonical64(
  ink: Float32Array,
  width: number,
  height: number,
): Float32Array | null;

export function computeDescriptorFromCanonical64(norm64: Float32Array): Float32Array;

export function computeDescriptorFromRgba(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
): Float32Array | null;

export function packDescriptor4Bit(vec192: Float32Array, out: Uint8Array, byteOffset: number): void;

export function unpackAllDescriptors(
  packedBytes: Uint8Array,
  totalIcons: number,
): {
  unpacked: Uint8Array;
  hogNorm: Float32Array;
  occNorm: Float32Array;
};

export function scoreIcon(
  queryVec192: Float32Array,
  unpacked: Uint8Array,
  hogNorm: Float32Array,
  occNorm: Float32Array,
  iconIdx: number,
): number;

export function extractQueryFromUnpacked(
  unpacked: Uint8Array,
  hogNorm: Float32Array,
  occNorm: Float32Array,
  iconIdx: number,
): Float32Array;

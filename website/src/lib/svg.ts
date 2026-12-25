export interface IconRenderSpec {
  viewBox: string;
  body: string;
  isStroke: boolean;
  strokeWidth: number;
  multiColor: boolean;
}

export function withBase(relativePath: string): string {
  const base = import.meta.env.BASE_URL || "/";
  const normalizedBase = base.endsWith("/") ? base : `${base}/`;
  const cleanPath = relativePath.replace(/^\/+/, "");
  return `${normalizedBase}${cleanPath}`;
}

export function formatStrokeWidth(v: number): string {
  const clamped = !Number.isFinite(v) || v <= 0 ? 2 : v;
  const rounded = Math.round(clamped * 100) / 100;
  return String(rounded);
}

/**
 * Generates a standalone SVG document matching `blood_icons.to_svg(...)`.
 */
export function buildIconSvg(
  spec: IconRenderSpec,
  sizePx: number,
  colorCss: string,
  strokeWidthOverride?: number,
): string {
  const sz = sizePx > 0 ? Math.round(sizePx) : 24;
  const vb = spec.viewBox || "0 0 24 24";
  const resolvedColor = colorCss.trim() || "currentColor";
  const body = spec.body.replaceAll("currentColor", resolvedColor);
  const xlinkAttr = body.includes("xlink:") ? ' xmlns:xlink="http://www.w3.org/1999/xlink"' : "";

  if (spec.multiColor) {
    return `<svg xmlns="http://www.w3.org/2000/svg"${xlinkAttr} width="${sz}" height="${sz}" viewBox="${vb}" color="${resolvedColor}">${body}</svg>`;
  }
  if (spec.isStroke) {
    const sw = formatStrokeWidth(strokeWidthOverride ?? spec.strokeWidth);
    return `<svg xmlns="http://www.w3.org/2000/svg"${xlinkAttr} width="${sz}" height="${sz}" viewBox="${vb}" fill="none" stroke="${resolvedColor}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" color="${resolvedColor}">${body}</svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg"${xlinkAttr} width="${sz}" height="${sz}" viewBox="${vb}" fill="${resolvedColor}" color="${resolvedColor}">${body}</svg>`;
}

export function colorToBloodHexLiteral(hex: string): string {
  const clean = hex.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return `0x${clean.toUpperCase()}u32`;
  }
  return "0xBE123Cu32";
}

export type RenderMode = "stroke" | "fill" | "color";

export function getRenderMode(flags: number): RenderMode {
  if ((flags & 2) !== 0) return "color";
  if ((flags & 1) !== 0) return "stroke";
  return "fill";
}

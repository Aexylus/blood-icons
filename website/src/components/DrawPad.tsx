import { useCallback, useEffect, useRef } from "react";
import { PenTool } from "lucide-react";
import { cn } from "@/lib/utils";

export interface StrokePoint {
  x: number;
  y: number;
}

export type Stroke = StrokePoint[];

interface DrawPadProps {
  strokes: Stroke[];
  onStrokesChange: (next: Stroke[]) => void;
  onImageChange: (image: { rgba: Uint8ClampedArray; width: number; height: number } | null) => void;
  className?: string;
}

const LOGICAL_WIDTH = 280;
const LOGICAL_HEIGHT = 200;
const EXPORT_WIDTH = 140;
const EXPORT_HEIGHT = 100;
const STROKE_COLOR = "#be123c";
const STROKE_WIDTH = 8.5;

function renderStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: Stroke[],
  width: number,
  height: number,
  strokeWidth: number,
) {
  ctx.clearRect(0, 0, width, height);
  ctx.strokeStyle = STROKE_COLOR;
  ctx.fillStyle = STROKE_COLOR;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = strokeWidth;

  for (const stroke of strokes) {
    if (stroke.length === 0) continue;
    if (stroke.length === 1) {
      ctx.beginPath();
      ctx.arc(stroke[0].x * width, stroke[0].y * height, strokeWidth * 0.5, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(stroke[0].x * width, stroke[0].y * height);
    for (let i = 1; i < stroke.length - 1; i++) {
      const mx = ((stroke[i].x + stroke[i + 1].x) * 0.5) * width;
      const my = ((stroke[i].y + stroke[i + 1].y) * 0.5) * height;
      ctx.quadraticCurveTo(stroke[i].x * width, stroke[i].y * height, mx, my);
    }
    const last = stroke[stroke.length - 1];
    ctx.lineTo(last.x * width, last.y * height);
    ctx.stroke();
  }
}

export function DrawPad({
  strokes,
  onStrokesChange,
  onImageChange,
  className,
}: DrawPadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);
  const activeStrokeRef = useRef<Stroke | null>(null);
  const strokesRef = useRef<Stroke[]>(strokes);
  const lastLiveEmitRef = useRef<number>(0);
  const liveTimerRef = useRef<number | null>(null);

  strokesRef.current = strokes;

  const paintVisible = useCallback((list: Stroke[]) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(LOGICAL_WIDTH * dpr);
    const targetH = Math.round(LOGICAL_HEIGHT * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderStrokes(ctx, list, LOGICAL_WIDTH, LOGICAL_HEIGHT, STROKE_WIDTH);
  }, []);

  const emitPixels = useCallback(
    (list: Stroke[]) => {
      if (list.length === 0) {
        onImageChange(null);
        return;
      }
      let off = offscreenRef.current;
      if (!off) {
        off = document.createElement("canvas");
        off.width = EXPORT_WIDTH;
        off.height = EXPORT_HEIGHT;
        offscreenRef.current = off;
      }
      const ctx = off.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      renderStrokes(ctx, list, EXPORT_WIDTH, EXPORT_HEIGHT, 4.5);
      const data = ctx.getImageData(0, 0, EXPORT_WIDTH, EXPORT_HEIGHT);
      onImageChange({
        rgba: new Uint8ClampedArray(data.data),
        width: EXPORT_WIDTH,
        height: EXPORT_HEIGHT,
      });
    },
    [onImageChange],
  );

  // Sync visible canvas and emit descriptor image when external undo/redo/clear changes `strokes`
  useEffect(() => {
    if (activeStrokeRef.current) return;
    paintVisible(strokes);
    emitPixels(strokes);
  }, [strokes, paintVisible, emitPixels]);

  useEffect(() => {
    return () => {
      if (liveTimerRef.current !== null) {
        window.clearTimeout(liveTimerRef.current);
      }
    };
  }, []);

  const getNormPoint = (e: React.PointerEvent<HTMLCanvasElement>): StrokePoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    return { x, y };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getNormPoint(e);
    activeStrokeRef.current = [pt];
    paintVisible([...strokesRef.current, activeStrokeRef.current]);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const active = activeStrokeRef.current;
    if (!active) return;
    const pt = getNormPoint(e);
    const prev = active[active.length - 1];
    if (Math.hypot(pt.x - prev.x, pt.y - prev.y) < 0.008) return;
    active.push(pt);
    const combined = [...strokesRef.current, active];
    paintVisible(combined);

    // Throttled live shape search while dragging (~90ms)
    const now = performance.now();
    if (now - lastLiveEmitRef.current >= 95) {
      lastLiveEmitRef.current = now;
      emitPixels(combined);
    } else if (liveTimerRef.current === null) {
      liveTimerRef.current = window.setTimeout(() => {
        liveTimerRef.current = null;
        if (activeStrokeRef.current) {
          lastLiveEmitRef.current = performance.now();
          emitPixels([...strokesRef.current, activeStrokeRef.current]);
        }
      }, 95);
    }
  };

  const finishStroke = () => {
    const active = activeStrokeRef.current;
    if (!active) return;
    activeStrokeRef.current = null;
    if (liveTimerRef.current !== null) {
      window.clearTimeout(liveTimerRef.current);
      liveTimerRef.current = null;
    }
    const next = [...strokesRef.current, active];
    onStrokesChange(next);
  };

  const isEmpty = strokes.length === 0 && !activeStrokeRef.current;

  return (
    <div
      className={cn(
        "relative w-full overflow-hidden rounded-xl border border-[#e5cbd1] draw-pad-grid shadow-[inset_0_1px_4px_rgba(136,19,55,0.06)] transition-colors focus-within:border-[#e11d48]",
        className,
      )}
    >
      {/* Subtle center crosshair guide */}
      <svg
        aria-hidden="true"
        viewBox="0 0 280 200"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-45"
      >
        <line
          x1="140"
          y1="20"
          x2="140"
          y2="180"
          stroke="#dfb7c0"
          strokeWidth="1"
          strokeDasharray="4 4"
        />
        <line
          x1="24"
          y1="100"
          x2="256"
          y2="100"
          stroke="#dfb7c0"
          strokeWidth="1"
          strokeDasharray="4 4"
        />
      </svg>

      {isEmpty && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 px-4 text-center">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#fce8ec] text-[#be123c]">
            <PenTool className="h-4 w-4" />
          </div>
          <p className="text-xs font-medium text-[#7d5b63]">
            Draw a shape to find matching icons
          </p>
          <p className="text-[10px] text-[#a5818a]">
            Try a heart, star, arrow, lock, or check
          </p>
        </div>
      )}

      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
        aria-label="Draw a shape to search icons"
        className="relative z-10 block h-[148px] md:h-[172px] w-full cursor-crosshair touch-none"
      />
    </div>
  );
}

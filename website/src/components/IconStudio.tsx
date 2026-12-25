import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useMatch } from "@tanstack/react-router";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ArrowDownAZ,
  Check,
  Copy,
  Download,
  ExternalLink,
  Github,
  Grid2x2,
  LayoutGrid,
  Menu,
  Minus,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Redo2,
  Search,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Slider } from "@/components/ui/slider";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { CopyButton } from "@/components/CopyButton";
import { DrawPad, type Stroke } from "@/components/DrawPad";
import { IconInspector } from "@/components/IconInspector";
import { InstallDialog } from "@/components/InstallDialog";
import { PixelBloodDrop } from "@/components/PixelBloodDrop";
import {
  getCachedPack,
  getLoadedIconDetail,
  loadCatalog,
  loadPackData,
  type CatalogIndex,
} from "@/lib/icon-store";
import {
  buildIconSvg,
  getRenderMode,
  withBase,
  type RenderMode,
} from "@/lib/svg";
import { cn } from "@/lib/utils";
import type { WorkerResponse } from "@/workers/shape-search.worker";

const PREVIEW_COLORS = [
  { hex: "#be123c", label: "Blood Crimson" },
  { hex: "#231216", label: "Ink Charcoal" },
  { hex: "#ef4444", label: "Bright Scarlet" },
  { hex: "#881337", label: "Deep Burgundy" },
] as const;

const POPULAR_PACK_IDS = ["lu", "tb", "pi", "fa6", "hi2", "ri"] as const;

const MODE_BADGE = {
  stroke: { label: "STROKE", dot: "bg-[#e11d48]" },
  fill: { label: "FILL", dot: "bg-[#9f1239]" },
  color: { label: "COLOR", dot: "bg-[#ea580c]" },
} as const;

type ViewLayout = "cards" | "compact";
type ModeFilter = "all" | RenderMode;
type SortMode = "relevance" | "alpha";

interface ShapeSearchResult {
  mode: "sketch" | "similar";
  indices: Int32Array;
  scores: Float32Array;
  packCounts: Record<string, number>;
  elapsedMs: number;
  targetIconIndex?: number;
}

export function IconStudio() {
  const packMatch = useMatch({ from: "/pack/$packId", shouldThrow: false });
  const activePackId = packMatch?.params.packId ?? null;

  const [catalogIndex, setCatalogIndex] = useState<CatalogIndex | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [packCacheVersion, setPackCacheVersion] = useState(0);

  // Sidebar controls state (persists seamlessly across pack route transitions)
  const [searchInput, setSearchInput] = useState("");
  const deferredSearch = useDeferredValue(searchInput.trim().toLowerCase());
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [redoStack, setRedoStack] = useState<Stroke[]>([]);
  const [sketchImage, setSketchImage] = useState<{
    rgba: Uint8ClampedArray;
    width: number;
    height: number;
  } | null>(null);

  // Worker / shape search state
  const workerRef = useRef<Worker | null>(null);
  const reqIdRef = useRef(0);
  const [workerReady, setWorkerReady] = useState(false);
  const [workerError, setWorkerError] = useState<string | null>(null);
  const [workerLoadMs, setWorkerLoadMs] = useState<number | null>(null);
  const [shapeResult, setShapeResult] = useState<ShapeSearchResult | null>(null);
  const [similarTargetIndex, setSimilarTargetIndex] = useState<number | null>(null);

  // Toolbar & Inspector state
  const [modeFilter, setModeFilter] = useState<ModeFilter>("all");
  const [sortMode, setSortMode] = useState<SortMode>("relevance");
  const [viewLayout, setViewLayout] = useState<ViewLayout>("cards");
  const [previewColor, setPreviewColor] = useState<string>("#be123c");
  const [iconSize, setIconSize] = useState<number>(28);
  const [selectedGlobalIndex, setSelectedGlobalIndex] = useState<number | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const [copiedIconIdx, setCopiedIconIdx] = useState<number | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const gridScrollRef = useRef<HTMLDivElement | null>(null);
  const [gridWidth, setGridWidth] = useState(720);

  // Load lightweight metadata catalog once
  useEffect(() => {
    let cancelled = false;
    loadCatalog()
      .then((idx) => {
        if (cancelled) return;
        setCatalogIndex(idx);
        const lu = idx.packById.get("lu");
        if (lu) {
          const cameraIdx = lu.names.indexOf("camera");
          const initial = cameraIdx >= 0 ? lu.startIndex + cameraIdx : lu.startIndex;
          setSelectedGlobalIndex((prev) => (prev === null ? initial : prev));
        } else if (idx.catalog.totalIcons > 0) {
          setSelectedGlobalIndex((prev) => (prev === null ? 0 : prev));
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setCatalogError(err instanceof Error ? err.message : String(err));
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Boot the pure-math Web Worker after catalog metadata loads
  useEffect(() => {
    if (!catalogIndex) return;
    const worker = new Worker(
      new URL("../workers/shape-search.worker.ts", import.meta.url),
      { type: "module" },
    );
    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      if (msg.type === "ready") {
        setWorkerReady(true);
        setWorkerLoadMs(msg.loadMs);
        setWorkerError(null);
        return;
      }
      if (msg.type === "error") {
        if (typeof msg.requestId !== "number" || msg.requestId === reqIdRef.current) {
          setWorkerError(msg.message);
        }
        return;
      }
      if (msg.type === "results") {
        if (msg.requestId !== reqIdRef.current) return;
        if (msg.blank) {
          setShapeResult(null);
          return;
        }
        setWorkerError(null);
        setShapeResult({
          mode: msg.mode,
          indices: msg.indices,
          scores: msg.scores,
          packCounts: msg.packCounts,
          elapsedMs: msg.elapsedMs,
          targetIconIndex: msg.targetIconIndex,
        });
      }
    };

    worker.postMessage({
      type: "init",
      shapesUrl: new URL(withBase("data/shapes.bin.gz"), window.location.origin).href,
      totalIcons: catalogIndex.catalog.totalIcons,
      packRanges: catalogIndex.catalog.packs.map((p) => ({
        id: p.id,
        startIndex: p.startIndex,
        count: p.count,
      })),
    });

    return () => {
      worker.terminate();
      workerRef.current = null;
      setWorkerReady(false);
    };
  }, [catalogIndex]);

  const activePack = useMemo(() => {
    if (!catalogIndex || !activePackId) return null;
    return catalogIndex.packById.get(activePackId) ?? null;
  }, [catalogIndex, activePackId]);

  // Execute sketch search whenever sketch, worker readiness, or active pack changes
  useEffect(() => {
    if (similarTargetIndex !== null) return;
    if (!sketchImage) {
      setShapeResult(null);
      return;
    }
    if (!workerReady || !workerRef.current) return;

    const reqId = ++reqIdRef.current;
    const copy = new Uint8ClampedArray(sketchImage.rgba);
    workerRef.current.postMessage(
      {
        type: "search-sketch",
        requestId: reqId,
        rgba: copy,
        width: sketchImage.width,
        height: sketchImage.height,
        packRange: activePack ? [activePack.startIndex, activePack.count] : null,
        limit: activePack ? activePack.count : 1500,
        threshold: 0.56,
      },
      [copy.buffer],
    );
  }, [sketchImage, workerReady, activePack, similarTargetIndex]);

  // Execute "Find Similar Shapes" search when active
  useEffect(() => {
    if (similarTargetIndex === null || !workerReady || !workerRef.current) return;
    const reqId = ++reqIdRef.current;
    workerRef.current.postMessage({
      type: "search-similar",
      requestId: reqId,
      iconGlobalIndex: similarTargetIndex,
      packRange: activePack ? [activePack.startIndex, activePack.count] : null,
      limit: activePack ? Math.min(activePack.count, 800) : 800,
      threshold: 0.62,
    });
  }, [similarTargetIndex, workerReady, activePack]);

  // Stroke management helpers (with full Undo/Redo)
  const handleStrokesChange = useCallback((next: Stroke[]) => {
    setSimilarTargetIndex(null);
    setStrokes(next);
    setRedoStack([]);
  }, []);

  const handleUndo = useCallback(() => {
    setStrokes((prev) => {
      if (prev.length === 0) return prev;
      const popped = prev[prev.length - 1];
      setRedoStack((r) => [...r, popped]);
      return prev.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const restored = prev[prev.length - 1];
      setStrokes((s) => [...s, restored]);
      return prev.slice(0, -1);
    });
  }, []);

  const handleClearCanvas = useCallback(() => {
    setStrokes([]);
    setRedoStack([]);
    setSketchImage(null);
    setSimilarTargetIndex(null);
    setShapeResult(null);
  }, []);

  const handleFindSimilar = useCallback((globalIndex: number) => {
    setSelectedGlobalIndex(globalIndex);
    setSimilarTargetIndex(globalIndex);
    setSortMode("relevance");
    setDetailsOpen(true);
  }, []);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (!isTyping && e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      if (!isTyping && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }

      if (!isTyping && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (e.key === "Escape") {
        setMobileSidebarOpen(false);
        if (similarTargetIndex !== null) {
          setSimilarTargetIndex(null);
          setShapeResult(null);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleUndo, handleRedo, similarTargetIndex]);

  // Precompute tokens for multi-term text search (e.g. "arrow left")
  const searchTokens = useMemo(() => {
    if (!deferredSearch) return [];
    return deferredSearch
      .replace(/[-_]+/g, " ")
      .split(/\s+/)
      .filter(Boolean);
  }, [deferredSearch]);

  const hasTextQuery = searchTokens.length > 0;
  const hasShapeQuery = similarTargetIndex !== null || strokes.length > 0;

  // Compute filtered icon indices + per-pack match counts
  const { displayIndices, scoreMap, packMatchCounts, totalGlobalMatches } = useMemo(() => {
    if (!catalogIndex) {
      return {
        displayIndices: [] as number[],
        scoreMap: null as Map<number, number> | null,
        packMatchCounts: null as Record<string, number> | null,
        totalGlobalMatches: 0,
      };
    }

    const { catalog, packByGlobalIndex, localIndexByGlobalIndex, globalLowerNames } =
      catalogIndex;

    const matchesText = (gIdx: number) => {
      if (!hasTextQuery) return true;
      const name = globalLowerNames[gIdx];
      for (let t = 0; t < searchTokens.length; t++) {
        if (!name.includes(searchTokens[t])) return false;
      }
      return true;
    };

    const matchesMode = (gIdx: number) => {
      if (modeFilter === "all") return true;
      const pIdx = packByGlobalIndex[gIdx];
      const lIdx = localIndexByGlobalIndex[gIdx];
      const mode = getRenderMode(catalog.packs[pIdx].flags[lIdx]);
      return mode === modeFilter;
    };

    // Case 1: Active shape or similarity query
    if (hasShapeQuery && shapeResult) {
      const scores = new Map<number, number>();
      const out: number[] = [];
      for (let k = 0; k < shapeResult.indices.length; k++) {
        const gIdx = shapeResult.indices[k];
        if (activePack) {
          if (gIdx < activePack.startIndex || gIdx >= activePack.startIndex + activePack.count) {
            continue;
          }
        }
        if (!matchesText(gIdx) || !matchesMode(gIdx)) continue;
        scores.set(gIdx, shapeResult.scores[k]);
        out.push(gIdx);
      }

      if (sortMode === "alpha") {
        out.sort((a, b) => globalLowerNames[a].localeCompare(globalLowerNames[b]));
      }

      let counts: Record<string, number> = shapeResult.packCounts;
      let total = 0;
      if (hasTextQuery || modeFilter !== "all") {
        counts = {};
        for (const p of catalog.packs) counts[p.id] = 0;
        for (let i = 0; i < out.length; i++) {
          const pId = catalog.packs[packByGlobalIndex[out[i]]].id;
          counts[pId] = (counts[pId] ?? 0) + 1;
        }
        total = out.length;
      } else {
        for (const p of catalog.packs) total += counts[p.id] ?? 0;
      }

      return {
        displayIndices: out,
        scoreMap: scores,
        packMatchCounts: counts,
        totalGlobalMatches: total,
      };
    }

    // Case 2: Text query and/or mode filter (no shape query)
    const counts: Record<string, number> = {};
    const out: number[] = [];
    let total = 0;

    if (hasTextQuery || modeFilter !== "all") {
      for (let pIdx = 0; pIdx < catalog.packs.length; pIdx++) {
        const pack = catalog.packs[pIdx];
        let pCount = 0;
        const isCurrent = !activePack || activePack.id === pack.id;
        for (let l = 0; l < pack.count; l++) {
          const gIdx = pack.startIndex + l;
          if (!matchesText(gIdx)) continue;
          if (modeFilter !== "all" && getRenderMode(pack.flags[l]) !== modeFilter) {
            continue;
          }
          pCount++;
          if (isCurrent) out.push(gIdx);
        }
        counts[pack.id] = pCount;
        total += pCount;
      }
      if (hasTextQuery && sortMode === "relevance") {
        const primary = searchTokens[0];
        out.sort((a, b) => {
          const na = globalLowerNames[a];
          const nb = globalLowerNames[b];
          const ea = na === primary ? 0 : na.startsWith(primary) ? 1 : 2;
          const eb = nb === primary ? 0 : nb.startsWith(primary) ? 1 : 2;
          if (ea !== eb) return ea - eb;
          if (na.length !== nb.length) return na.length - nb.length;
          return na < nb ? -1 : na > nb ? 1 : 0;
        });
      }
      return {
        displayIndices: out,
        scoreMap: null,
        packMatchCounts: counts,
        totalGlobalMatches: total,
      };
    }

    // Case 3: Pure browsing (all icons or single pack)
    if (activePack) {
      for (let l = 0; l < activePack.count; l++) {
        out.push(activePack.startIndex + l);
      }
    } else {
      for (let i = 0; i < catalog.totalIcons; i++) {
        out.push(i);
      }
    }
    return {
      displayIndices: out,
      scoreMap: null,
      packMatchCounts: null,
      totalGlobalMatches: catalog.totalIcons,
    };
  }, [
    catalogIndex,
    activePack,
    hasTextQuery,
    hasShapeQuery,
    searchTokens,
    modeFilter,
    sortMode,
    shapeResult,
  ]);

  // Measure grid scroll viewport width for responsive virtualized columns
  useEffect(() => {
    const el = gridScrollRef.current;
    if (!el) return;
    const update = () => setGridWidth(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [catalogIndex, detailsOpen]);

  const gap = 10;
  const paddingX = 24;
  const innerWidth = Math.max(180, gridWidth - paddingX);
  const minCardWidth = viewLayout === "cards" ? 194 : 104;
  const cols = Math.max(1, Math.floor((innerWidth + gap) / (minCardWidth + gap)));
  const rowCount = Math.ceil(displayIndices.length / cols);
  const rowHeight = viewLayout === "cards" ? 96 : Math.max(94, iconSize + 64);

  const rowVirtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => gridScrollRef.current,
    estimateSize: () => rowHeight + gap,
    overscan: 3,
  });

  // Reset scroll position when switching packs or running a new shape search
  useEffect(() => {
    if (gridScrollRef.current) {
      gridScrollRef.current.scrollTop = 0;
    }
  }, [activePackId, similarTargetIndex, modeFilter, viewLayout]);

  const virtualRows = rowVirtualizer.getVirtualItems();

  // Lazy-fetch pack JSON chunks for visible virtualized rows
  useEffect(() => {
    if (!catalogIndex) return;
    const needed = new Set<string>();
    for (const vRow of virtualRows) {
      const start = vRow.index * cols;
      const end = Math.min(displayIndices.length, start + cols);
      for (let i = start; i < end; i++) {
        const gIdx = displayIndices[i];
        const pIdx = catalogIndex.packByGlobalIndex[gIdx];
        const pId = catalogIndex.catalog.packs[pIdx].id;
        if (!getCachedPack(pId)) {
          needed.add(pId);
        }
      }
    }
    if (selectedGlobalIndex !== null && selectedGlobalIndex < catalogIndex.catalog.totalIcons) {
      const spId =
        catalogIndex.catalog.packs[catalogIndex.packByGlobalIndex[selectedGlobalIndex]].id;
      if (!getCachedPack(spId)) needed.add(spId);
    }

    if (needed.size === 0) return;
    let alive = true;
    for (const pId of needed) {
      loadPackData(pId)
        .then(() => {
          if (alive) setPackCacheVersion((v) => v + 1);
        })
        .catch(() => {
          // Ignore individual pack fetch error; shimmer remains
        });
    }
    return () => {
      alive = false;
    };
  }, [catalogIndex, virtualRows, cols, displayIndices, selectedGlobalIndex]);

  const selectedMeta = useMemo(() => {
    if (!catalogIndex || selectedGlobalIndex === null) return null;
    if (selectedGlobalIndex < 0 || selectedGlobalIndex >= catalogIndex.catalog.totalIcons) {
      return null;
    }
    const pIdx = catalogIndex.packByGlobalIndex[selectedGlobalIndex];
    const lIdx = catalogIndex.localIndexByGlobalIndex[selectedGlobalIndex];
    const pack = catalogIndex.catalog.packs[pIdx];
    const name = pack.names[lIdx];
    const flags = pack.flags[lIdx];
    const detail = getLoadedIconDetail(pack.id, lIdx);
    return {
      globalIndex: selectedGlobalIndex,
      pack,
      localIndex: lIdx,
      name,
      flags,
      detail,
      score: scoreMap?.get(selectedGlobalIndex),
    };
    // packCacheVersion invalidates detail lookup once pack JSON finishes loading
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogIndex, selectedGlobalIndex, packCacheVersion, scoreMap]);

  const similarTargetLabel = useMemo(() => {
    if (!catalogIndex || similarTargetIndex === null) return null;
    const p = catalogIndex.catalog.packs[catalogIndex.packByGlobalIndex[similarTargetIndex]];
    const l = catalogIndex.localIndexByGlobalIndex[similarTargetIndex];
    return `${p.id}.${p.names[l]}`;
  }, [catalogIndex, similarTargetIndex]);

  const handleQuickCopyIcon = useCallback(
    async (e: React.MouseEvent, gIdx: number) => {
      e.stopPropagation();
      if (!catalogIndex) return;
      const p = catalogIndex.catalog.packs[catalogIndex.packByGlobalIndex[gIdx]];
      const l = catalogIndex.localIndexByGlobalIndex[gIdx];
      const text = `${p.namespace}.${p.names[l]}()`;
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        // Fallback ignored for quick copy
      }
      setCopiedIconIdx(gIdx);
      window.setTimeout(() => {
        setCopiedIconIdx((curr) => (curr === gIdx ? null : curr));
      }, 1100);
    },
    [catalogIndex],
  );

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    searchInputRef.current?.focus();
  };

  const resetAllFilters = () => {
    setSearchInput("");
    setModeFilter("all");
    handleClearCanvas();
  };

  const headingTitle = similarTargetLabel
    ? `Similar to ${similarTargetLabel}`
    : hasShapeQuery && hasTextQuery
      ? "Sketch + Text Matches"
      : hasShapeQuery
        ? "Sketch Matches"
        : activePack
          ? activePack.name
          : hasTextQuery
            ? "Search Results"
            : "All Icons";

  const showBentoOverview = !activePack && !hasTextQuery && !hasShapeQuery;

  const sidebarContent = (
    <div className="flex h-full flex-col gap-3">
      {/* 1. Search Input + Button -> 2. Draw Pad -> 3. Undo / Redo / Clear */}
      <Card className="p-3 space-y-2.5 shrink-0">
        <form onSubmit={handleSearchSubmit} className="flex items-center gap-1.5">
          <div className="relative flex-1 min-w-0">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#a07d86]" />
            <Input
              ref={searchInputRef}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={
                catalogIndex
                  ? `Search ${catalogIndex.catalog.totalIcons.toLocaleString()} icons...`
                  : "Search icons..."
              }
              aria-label="Search icons by name"
              className="pl-8 pr-11 text-[13px]"
            />
            {searchInput ? (
              <button
                type="button"
                onClick={() => setSearchInput("")}
                aria-label="Clear search query"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#9a757e] hover:bg-[#fce8ec] hover:text-[#9f1239] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : (
              <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-[#ead6da] bg-[#fdf6f7] px-1.5 py-0.5 text-[10px] text-[#9b767f]">
                /
              </kbd>
            )}
          </div>
          <Button type="submit" size="sm" className="h-9 px-3 shrink-0">
            Search
          </Button>
        </form>

        {/* Draw input directly below search */}
        <DrawPad
          strokes={strokes}
          onStrokesChange={handleStrokesChange}
          onImageChange={setSketchImage}
        />

        {/* Undo / Redo / Clear directly below draw input */}
        <div className="grid grid-cols-3 gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleUndo}
            disabled={strokes.length === 0}
            title="Undo last stroke (Ctrl+Z)"
            className="h-8 text-xs"
          >
            <Undo2 className="h-3.5 w-3.5" />
            <span>Undo</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleRedo}
            disabled={redoStack.length === 0}
            title="Redo stroke (Ctrl+Shift+Z)"
            className="h-8 text-xs"
          >
            <Redo2 className="h-3.5 w-3.5" />
            <span>Redo</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleClearCanvas}
            disabled={strokes.length === 0 && redoStack.length === 0 && similarTargetIndex === null}
            title="Clear canvas"
            className="h-8 text-xs"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear</span>
          </Button>
        </div>

        {/* Compact pure-math shape engine readout */}
        <div className="flex items-center justify-between gap-2 rounded-lg bg-[#fdf5f7] px-2.5 py-1.5 text-[11px] text-[#7d5b63]">
          <span className="inline-flex items-center gap-1.5 truncate">
            <span
              className={cn(
                "h-1.5 w-1.5 shrink-0 rounded-full",
                workerError
                  ? "bg-[#991b1b]"
                  : workerReady
                    ? "bg-[#e11d48]"
                    : "bg-[#f43f5e] animate-pulse",
              )}
            />
            {workerError
              ? "Shape index error"
              : !workerReady
                ? "Loading shape index..."
                : shapeResult
                  ? `Matched in ${Math.max(1, Math.round(shapeResult.elapsedMs))} ms`
                  : "Local HOG shape search ready"}
          </span>
          {hasShapeQuery && (
            <button
              type="button"
              onClick={handleClearCanvas}
              className="shrink-0 font-medium text-[#be123c] hover:underline cursor-pointer"
            >
              Reset
            </button>
          )}
        </div>
      </Card>

      {/* 4. Scrollable Icon Packs list */}
      <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#efe0e3] px-3.5 py-2.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#7d5b63]">
            Icon Packs
          </span>
          <Badge variant="mono">
            {catalogIndex ? catalogIndex.catalog.packCount : 31} packs
          </Badge>
        </div>

        <ScrollArea className="flex-1 px-2 py-2">
          <nav className="space-y-0.5" aria-label="Icon packs">
            <Link
              to="/"
              onClick={() => setMobileSidebarOpen(false)}
              className={cn(
                "flex items-center justify-between rounded-xl px-2.5 py-1.5 text-[13px] transition-colors",
                !activePackId
                  ? "bg-[#fce8ec] font-semibold text-[#9f1239] shadow-[inset_0_0_0_1px_#f0c7d0]"
                  : "text-[#43232b] hover:bg-[#fdf2f4] hover:text-[#9f1239]",
              )}
            >
              <span className="truncate">All Icons</span>
              <span className="ml-2 font-mono text-[11px] tabular-nums opacity-80">
                {catalogIndex
                  ? (packMatchCounts
                      ? totalGlobalMatches
                      : catalogIndex.catalog.totalIcons
                    ).toLocaleString()
                  : "—"}
              </span>
            </Link>

            {catalogIndex?.catalog.packs.map((pack) => {
              const isActive = activePackId === pack.id;
              const count = packMatchCounts ? packMatchCounts[pack.id] ?? 0 : pack.count;
              const isDimmed = packMatchCounts !== null && count === 0 && !isActive;

              return (
                <Link
                  key={pack.id}
                  to="/pack/$packId"
                  params={{ packId: pack.id }}
                  onClick={() => setMobileSidebarOpen(false)}
                  className={cn(
                    "group flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-[13px] transition-colors",
                    isActive
                      ? "bg-[#fce8ec] font-semibold text-[#9f1239] shadow-[inset_0_0_0_1px_#f0c7d0]"
                      : "text-[#43232b] hover:bg-[#fdf2f4] hover:text-[#9f1239]",
                    isDimmed && "opacity-45",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className={cn(
                        "inline-flex w-8 shrink-0 items-center justify-center rounded-md px-1 py-0.5 font-mono text-[10px] font-medium uppercase",
                        isActive
                          ? "bg-[#be123c] text-white"
                          : "bg-[#f8eaee] text-[#881337] group-hover:bg-[#f5d5dd]",
                      )}
                    >
                      {pack.id}
                    </span>
                    <span className="truncate">{pack.name}</span>
                  </span>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums opacity-75">
                    {count.toLocaleString()}
                  </span>
                </Link>
              );
            })}
          </nav>
        </ScrollArea>
      </Card>
    </div>
  );

  return (
    <TooltipProvider delayDuration={250}>
      <div className="flex h-screen flex-col overflow-hidden p-2.5 md:p-3.5 gap-3">
        {/* Top App Bar (Atlas style in shades of red) */}
        <header className="bento-panel flex h-14 shrink-0 items-center justify-between gap-3 rounded-2xl px-3.5 md:px-4">
          <div className="flex min-w-0 items-center gap-2.5 md:gap-3">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="lg:hidden"
              onClick={() => setMobileSidebarOpen((o) => !o)}
              aria-label="Toggle sidebar"
            >
              <Menu className="h-4.5 w-4.5" />
            </Button>

            <Link to="/" className="flex items-center gap-2.5 shrink-0">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#f2c6d0] bg-[#fce8ec] shadow-[0_1px_3px_rgba(190,18,60,0.12)]">
                <PixelBloodDrop className="h-6 w-6" />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[17px] font-bold tracking-tight text-[#231216]">
                  blood-icons
                </span>
                <Badge variant="soft" className="hidden sm:inline-flex font-mono text-[10px]">
                  v0.1.0
                </Badge>
              </div>
            </Link>

            <div className="hidden md:flex items-center gap-1.5 pl-2 border-l border-[#efe0e3]">
              <Badge variant="secondary" className="tabular-nums">
                {catalogIndex ? catalogIndex.catalog.totalIcons.toLocaleString() : "56,621"} icons
              </Badge>
              <Badge variant="secondary" className="tabular-nums">
                {catalogIndex ? catalogIndex.catalog.packCount : "31"} packs
              </Badge>
              <Badge variant="outline" className="hidden xl:inline-flex">
                0 GPU tex slots
              </Badge>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Live preview tint selector */}
            <div className="hidden sm:flex items-center gap-1 rounded-xl border border-[#ead6da] bg-[#fdf7f8] px-2 py-1">
              <span className="mr-1 text-[10px] font-medium uppercase tracking-wider text-[#956e78]">
                Ink
              </span>
              {PREVIEW_COLORS.map((c) => (
                <Tooltip key={c.hex}>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => setPreviewColor(c.hex)}
                      aria-label={`Set preview color to ${c.label}`}
                      className={cn(
                        "h-4.5 w-4.5 rounded-full transition-transform cursor-pointer",
                        previewColor === c.hex
                          ? "scale-110 ring-2 ring-[#e11d48] ring-offset-2 ring-offset-[#fdf7f8]"
                          : "hover:scale-105 opacity-80",
                      )}
                      style={{ backgroundColor: c.hex }}
                    />
                  </TooltipTrigger>
                  <TooltipContent>{c.label}</TooltipContent>
                </Tooltip>
              ))}
            </div>

            <Button type="button" size="sm" onClick={() => setInstallOpen(true)}>
              <Download className="h-3.5 w-3.5" />
              <span>Install</span>
            </Button>

            <Button type="button" variant="outline" size="icon-sm" asChild>
              <a
                href="https://github.com/Aexylus/blood-icons"
                target="_blank"
                rel="noreferrer"
                aria-label="Open blood-icons on GitHub"
              >
                <Github className="h-4 w-4" />
              </a>
            </Button>
          </div>
        </header>

        {/* Main 3-column Atlas workspace */}
        <div className="relative flex min-h-0 flex-1 gap-3">
          {/* Desktop Left Sidebar */}
          <aside className="hidden lg:block w-[308px] shrink-0 h-full">
            {sidebarContent}
          </aside>

          {/* Mobile Sidebar Drawer */}
          {mobileSidebarOpen && (
            <div className="fixed inset-0 z-40 flex lg:hidden">
              <div
                className="absolute inset-0 bg-[#2b0f16]/35 backdrop-blur-[2px]"
                onClick={() => setMobileSidebarOpen(false)}
              />
              <aside className="relative z-10 h-full w-[316px] max-w-[88vw] p-2.5">
                {sidebarContent}
              </aside>
            </div>
          )}

          {/* Center Column (Bento Summary + Main Icon Grid Sheet) */}
          <main className="flex min-w-0 flex-1 flex-col gap-3">
            {showBentoOverview && catalogIndex && (
              <div className="hidden md:grid grid-cols-3 gap-3 shrink-0">
                {/* Summary Card 1: Big tabular counts (Atlas style) */}
                <Card className="flex items-center justify-around px-4 py-3">
                  <StatBlock
                    value={catalogIndex.catalog.totalIcons.toLocaleString()}
                    label="All icons"
                  />
                  <StatBlock
                    value={String(catalogIndex.catalog.packCount)}
                    label="Packs"
                  />
                  <StatBlock value="142K" label="1-icon .exe" />
                </Card>

                {/* Summary Card 2: Quick GPU vector snippet */}
                <Card className="flex flex-col justify-center gap-1.5 px-4 py-3 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#7d5b63]">
                      Zero-texture-slot GPU draw
                    </span>
                    <CopyButton
                      text='blood_icons.ui.draw(mut v, "ic", blood_icons.lu.camera(), 18.0, ui.Color.from_rgb(0xBE123Cu32, 1.0))'
                      size="xs"
                      variant="ghost"
                      className="h-6 px-1.5"
                    />
                  </div>
                  <code className="truncate rounded-lg bg-[#fdf4f6] px-2 py-1 text-[10.5px] text-[#881337] border border-[#f0dce0]">
                    blood_icons.ui.draw(mut v, &quot;ic&quot;, blood_icons.lu.camera(), ...)
                  </code>
                </Card>

                {/* Summary Card 3: Popular packs quick jump */}
                <Card className="flex flex-col justify-center gap-1.5 px-4 py-3 min-w-0">
                  <span className="text-[11px] font-semibold text-[#7d5b63]">
                    Popular packs
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {POPULAR_PACK_IDS.map((pid) => {
                      const p = catalogIndex.packById.get(pid);
                      if (!p) return null;
                      return (
                        <Link key={pid} to="/pack/$packId" params={{ packId: pid }}>
                          <Badge
                            variant="soft"
                            className="font-mono text-[10px] hover:bg-[#be123c] hover:text-white transition-colors"
                          >
                            {p.id}
                          </Badge>
                        </Link>
                      );
                    })}
                  </div>
                </Card>
              </div>
            )}

            {/* Main Grid Bento Sheet */}
            <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {/* Grid Header Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#efe0e3] px-4 py-3">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <h1 className="truncate text-lg font-bold tracking-tight text-[#231216]">
                    {headingTitle}
                  </h1>
                  {activePack && (
                    <div className="flex items-center gap-1.5">
                      <Badge variant="mono">{activePack.namespace}</Badge>
                      <Badge variant="outline" className="hidden sm:inline-flex font-mono text-[10px]">
                        {activePack.version}
                      </Badge>
                      <a href={activePack.licenseUrl} target="_blank" rel="noreferrer">
                        <Badge
                          variant="secondary"
                          className="gap-1 hover:bg-[#fce8ec] hover:text-[#9f1239]"
                        >
                          {activePack.license}
                        </Badge>
                      </a>
                      <a
                        href={activePack.projectUrl}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`${activePack.name} upstream site`}
                        className="text-[#956e78] hover:text-[#be123c]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Breadcrumb */}
                  <span className="hidden xl:inline text-xs text-[#9b767f]">
                    pkg &gt;{" "}
                    <span className="font-medium text-[#5f353f]">
                      {activePack ? activePack.id : "all"}
                    </span>
                  </span>

                  {/* Render mode filter chips */}
                  <div className="flex items-center rounded-xl border border-[#ead6da] bg-[#fdf6f7] p-0.5">
                    {(["all", "stroke", "fill", "color"] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setModeFilter(m)}
                        className={cn(
                          "rounded-lg px-2 py-1 text-[11px] font-medium capitalize transition-colors cursor-pointer",
                          modeFilter === m
                            ? "bg-white text-[#9f1239] shadow-[0_1px_3px_rgba(136,19,55,0.12)]"
                            : "text-[#8a656e] hover:text-[#9f1239]",
                        )}
                      >
                        {m}
                      </button>
                    ))}
                  </div>

                  {/* Sort toggle when searching / drawing */}
                  {(hasTextQuery || hasShapeQuery) && (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() =>
                        setSortMode((s) => (s === "relevance" ? "alpha" : "relevance"))
                      }
                      title="Toggle sort order"
                    >
                      {sortMode === "relevance" ? (
                        <>
                          <Sparkles className="h-3 w-3 text-[#be123c]" />
                          Best Match
                        </>
                      ) : (
                        <>
                          <ArrowDownAZ className="h-3 w-3 text-[#be123c]" />
                          A–Z
                        </>
                      )}
                    </Button>
                  )}

                  {/* Layout toggle: Cards vs Compact */}
                  <div className="flex items-center rounded-xl border border-[#ead6da] bg-[#fdf6f7] p-0.5">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => setViewLayout("cards")}
                          aria-label="Card grid view"
                          className={cn(
                            "rounded-lg p-1.5 transition-colors cursor-pointer",
                            viewLayout === "cards"
                              ? "bg-white text-[#be123c] shadow-xs"
                              : "text-[#956e78] hover:text-[#9f1239]",
                          )}
                        >
                          <LayoutGrid className="h-3.5 w-3.5" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>Cards view</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => setViewLayout("compact")}
                          aria-label="Compact tile view"
                          className={cn(
                            "rounded-lg p-1.5 transition-colors cursor-pointer",
                            viewLayout === "compact"
                              ? "bg-white text-[#be123c] shadow-xs"
                              : "text-[#956e78] hover:text-[#9f1239]",
                          )}
                        >
                          <Grid2x2 className="h-3.5 w-3.5" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>Compact tiles</TooltipContent>
                    </Tooltip>
                  </div>

                  {/* Toggle right inspector */}
                  <Button
                    type="button"
                    variant={detailsOpen ? "subtle" : "outline"}
                    size="icon-sm"
                    onClick={() => setDetailsOpen((d) => !d)}
                    aria-label={detailsOpen ? "Hide details panel" : "Show details panel"}
                  >
                    {detailsOpen ? (
                      <PanelRightClose className="h-4 w-4" />
                    ) : (
                      <PanelRightOpen className="h-4 w-4" />
                    )}
                  </Button>
                </div>
              </div>

              {/* Active "Similar to" notice bar */}
              {similarTargetLabel && (
                <div className="flex items-center justify-between gap-2 border-b border-[#f3cfd7] bg-[#fdf2f4] px-4 py-2 text-xs text-[#881337]">
                  <span className="inline-flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-[#be123c]" />
                    Showing icons visually similar to{" "}
                    <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] font-semibold">
                      {similarTargetLabel}
                    </code>
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => {
                      setSimilarTargetIndex(null);
                      setShapeResult(null);
                    }}
                  >
                    <X className="h-3 w-3" />
                    Clear
                  </Button>
                </div>
              )}

              {/* Virtualized Icon Grid */}
              <div ref={gridScrollRef} className="min-h-0 flex-1 overflow-auto px-3 py-3">
                {catalogError ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2 text-center p-8">
                    <p className="text-sm font-semibold text-[#991b1b]">
                      Could not load icon catalog
                    </p>
                    <p className="text-xs text-[#7d5b63]">{catalogError}</p>
                  </div>
                ) : !catalogIndex ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                    {Array.from({ length: 16 }, (_, i) => (
                      <div key={i} className="h-24 rounded-xl skeleton-rose" />
                    ))}
                  </div>
                ) : displayIndices.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#fce8ec] text-[#be123c]">
                      <PixelBloodDrop className="h-7 w-7 opacity-80" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-[#231216]">
                        No matching icons found
                      </p>
                      <p className="text-xs text-[#7d5b63]">
                        Try simplifying your sketch, clearing a filter, or switching to All Icons.
                      </p>
                    </div>
                    <Button type="button" variant="outline" size="sm" onClick={resetAllFilters}>
                      Reset filters
                    </Button>
                  </div>
                ) : (
                  <div
                    className="relative w-full"
                    style={{ height: `${rowVirtualizer.getTotalSize()}px` }}
                  >
                    {virtualRows.map((vRow) => {
                      const start = vRow.index * cols;
                      const end = Math.min(displayIndices.length, start + cols);

                      return (
                        <div
                          key={vRow.key}
                          className="absolute left-0 top-0 grid w-full"
                          style={{
                            transform: `translateY(${vRow.start}px)`,
                            gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                            gap: `${gap}px`,
                          }}
                        >
                          {displayIndices.slice(start, end).map((gIdx) => {
                            const pIdx = catalogIndex.packByGlobalIndex[gIdx];
                            const lIdx = catalogIndex.localIndexByGlobalIndex[gIdx];
                            const pack = catalogIndex.catalog.packs[pIdx];
                            const name = pack.names[lIdx];
                            const flags = pack.flags[lIdx];
                            const mode = getRenderMode(flags);
                            const modeInfo = MODE_BADGE[mode];
                            const detail = getLoadedIconDetail(pack.id, lIdx);
                            const isSelected = selectedGlobalIndex === gIdx;
                            const score = scoreMap?.get(gIdx);
                            const svgHtml = detail
                              ? buildIconSvg(
                                  {
                                    viewBox: detail.viewBox,
                                    body: detail.body,
                                    isStroke: mode === "stroke",
                                    strokeWidth: detail.strokeWidth,
                                    multiColor: mode === "color",
                                  },
                                  iconSize,
                                  previewColor,
                                )
                              : null;

                            if (viewLayout === "compact") {
                              return (
                                <button
                                  key={gIdx}
                                  type="button"
                                  onClick={() => {
                                    setSelectedGlobalIndex(gIdx);
                                    setDetailsOpen(true);
                                  }}
                                  className={cn(
                                    "group relative flex flex-col items-center justify-center gap-1.5 rounded-xl border px-2 py-2.5 transition-all cursor-pointer",
                                    isSelected
                                      ? "border-[#d6455b] bg-[#fce8ec] shadow-[0_0_0_1px_rgba(214,69,91,0.2)]"
                                      : "border-[#eedbe0] bg-white hover:border-[#dfb2bd] hover:bg-[#fff6f8]",
                                  )}
                                  style={{ height: `${rowHeight}px` }}
                                  title={`${pack.namespace}.${name}()`}
                                >
                                  <div
                                    className="flex items-center justify-center"
                                    style={{ width: iconSize, height: iconSize }}
                                  >
                                    {svgHtml ? (
                                      <div
                                        className="h-full w-full [&>svg]:h-full [&>svg]:w-full"
                                        dangerouslySetInnerHTML={{ __html: svgHtml }}
                                      />
                                    ) : (
                                      <div className="h-7 w-7 rounded-md skeleton-rose" />
                                    )}
                                  </div>
                                  <span className="w-full truncate text-center font-mono text-[10px] text-[#4c242e]">
                                    {name}
                                  </span>
                                  {typeof score === "number" && (
                                    <span className="absolute right-1.5 top-1.5 rounded bg-[#fce8ec] px-1 text-[9px] font-mono font-semibold text-[#be123c]">
                                      {Math.round(score * 100)}%
                                    </span>
                                  )}
                                </button>
                              );
                            }

                            return (
                              <div
                                key={gIdx}
                                role="button"
                                tabIndex={0}
                                onClick={() => {
                                  setSelectedGlobalIndex(gIdx);
                                  setDetailsOpen(true);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    setSelectedGlobalIndex(gIdx);
                                    setDetailsOpen(true);
                                  }
                                }}
                                className={cn(
                                  "group relative flex items-center gap-3 rounded-xl border p-2.5 text-left transition-all cursor-pointer",
                                  isSelected
                                    ? "border-[#d6455b] bg-[#fce8ec] shadow-[0_0_0_1px_rgba(214,69,91,0.18)]"
                                    : "border-[#eedbe0] bg-white hover:border-[#dfb2bd] hover:bg-[#fff7f9] hover:shadow-[0_4px_14px_rgba(136,19,55,0.06)]",
                                )}
                                style={{ height: `${rowHeight}px` }}
                              >
                                {/* Left soft icon thumbnail frame (Atlas card style) */}
                                <div
                                  className={cn(
                                    "flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border transition-colors",
                                    isSelected
                                      ? "border-[#f0bcc7] bg-white"
                                      : "border-[#f2e2e6] bg-[#fdf6f7] group-hover:bg-white",
                                  )}
                                >
                                  {svgHtml ? (
                                    <div
                                      className="flex items-center justify-center [&>svg]:h-full [&>svg]:w-full"
                                      style={{ width: iconSize, height: iconSize }}
                                      dangerouslySetInnerHTML={{ __html: svgHtml }}
                                    />
                                  ) : (
                                    <div className="h-8 w-8 rounded-lg skeleton-rose" />
                                  )}
                                </div>

                                {/* Right card metadata (Atlas card style) */}
                                <div className="flex min-w-0 flex-1 flex-col justify-between self-stretch py-0.5">
                                  <div className="flex items-start justify-between gap-1.5">
                                    <span
                                      className="truncate font-mono text-[12px] font-semibold text-[#231216]"
                                      title={name}
                                    >
                                      {name}
                                    </span>
                                    <span
                                      className={cn(
                                        "mt-1 h-2 w-2 shrink-0 rounded-full",
                                        modeInfo.dot,
                                      )}
                                      title={modeInfo.label}
                                    />
                                  </div>

                                  <div className="flex items-center justify-between gap-1">
                                    <span className="truncate font-mono text-[10px] font-medium text-[#881337]/80">
                                      {pack.id}
                                    </span>
                                    {typeof score === "number" ? (
                                      <span className="rounded-md bg-[#be123c]/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#be123c]">
                                        {Math.round(score * 100)}%
                                      </span>
                                    ) : (
                                      <span className="text-[9.5px] font-semibold tracking-wider text-[#9d7882]">
                                        {modeInfo.label}
                                      </span>
                                    )}
                                  </div>
                                </div>

                                {/* Quick copy icon button on hover */}
                                <button
                                  type="button"
                                  onClick={(e) => handleQuickCopyIcon(e, gIdx)}
                                  aria-label={`Copy ${pack.namespace}.${name}()`}
                                  className={cn(
                                    "absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-md border border-[#ead6da] bg-white/95 text-[#7d5b63] opacity-0 shadow-xs transition-all hover:text-[#be123c] group-hover:opacity-100 cursor-pointer",
                                    copiedIconIdx === gIdx && "opacity-100 text-[#be123c] border-[#f0c7d0] bg-[#fce8ec]",
                                  )}
                                >
                                  {copiedIconIdx === gIdx ? (
                                    <Check className="h-3 w-3" />
                                  ) : (
                                    <Copy className="h-3 w-3" />
                                  )}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Bottom Status & Zoom Slider Bar (Atlas style) */}
              <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-t border-[#efe0e3] bg-[#fffbfc] px-4 text-xs text-[#7d5b63]">
                <div className="flex min-w-0 items-center gap-2 truncate tabular-nums">
                  <span className="font-medium text-[#3b1c24]">
                    {displayIndices.length.toLocaleString()} icons
                  </span>
                  {selectedMeta && (
                    <>
                      <span className="text-[#d6bac1]">·</span>
                      <span className="hidden sm:inline truncate font-mono text-[11px] text-[#881337]">
                        {selectedMeta.pack.namespace}.{selectedMeta.name}()
                      </span>
                    </>
                  )}
                  {shapeResult && (
                    <>
                      <span className="hidden md:inline text-[#d6bac1]">·</span>
                      <span className="hidden md:inline text-[#be123c] font-medium">
                        {Math.max(1, Math.round(shapeResult.elapsedMs))} ms match
                      </span>
                    </>
                  )}
                  {!shapeResult && workerReady && workerLoadMs !== null && (
                    <>
                      <span className="hidden xl:inline text-[#d6bac1]">·</span>
                      <span className="hidden xl:inline text-[#9a757e]">
                        index ready ({Math.round(workerLoadMs)} ms)
                      </span>
                    </>
                  )}
                </div>

                {/* Preview size slider */}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIconSize((s) => Math.max(16, s - 4))}
                    aria-label="Decrease icon size"
                    className="text-[#8a656e] hover:text-[#be123c] cursor-pointer"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <Slider
                    value={[iconSize]}
                    min={16}
                    max={48}
                    step={2}
                    onValueChange={(vals) => setIconSize(vals[0] ?? 28)}
                    className="w-24 sm:w-28"
                    aria-label="Icon preview size"
                  />
                  <button
                    type="button"
                    onClick={() => setIconSize((s) => Math.min(48, s + 4))}
                    aria-label="Increase icon size"
                    className="text-[#8a656e] hover:text-[#be123c] cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                  <span className="hidden sm:inline w-8 text-right font-mono text-[10.5px] tabular-nums text-[#8a656e]">
                    {iconSize}px
                  </span>
                </div>
              </div>
            </Card>
          </main>

          {/* Desktop Right Details Inspector (Atlas style) */}
          {detailsOpen && selectedMeta && (
            <aside className="hidden xl:block w-[320px] shrink-0 h-full">
              <IconInspector
                globalIndex={selectedMeta.globalIndex}
                pack={selectedMeta.pack}
                name={selectedMeta.name}
                flags={selectedMeta.flags}
                detail={selectedMeta.detail}
                previewColor={previewColor}
                score={selectedMeta.score}
                workerReady={workerReady}
                onFindSimilar={handleFindSimilar}
                onClose={() => setDetailsOpen(false)}
              />
            </aside>
          )}

          {/* Compact-screen Right Inspector Overlay */}
          {detailsOpen && selectedMeta && (
            <div className="fixed inset-y-3 right-3 z-30 w-[320px] max-w-[90vw] xl:hidden shadow-2xl rounded-2xl">
              <IconInspector
                globalIndex={selectedMeta.globalIndex}
                pack={selectedMeta.pack}
                name={selectedMeta.name}
                flags={selectedMeta.flags}
                detail={selectedMeta.detail}
                previewColor={previewColor}
                score={selectedMeta.score}
                workerReady={workerReady}
                onFindSimilar={handleFindSimilar}
                onClose={() => setDetailsOpen(false)}
              />
            </div>
          )}
        </div>

        <InstallDialog
          open={installOpen}
          onOpenChange={setInstallOpen}
          activePack={activePack}
        />
      </div>
    </TooltipProvider>
  );
}

function StatBlock({ value, label }: { value: string; label: string }) {
  return (
    <div className="text-center">
      <div className="text-[22px] font-bold leading-tight tracking-tight text-[#881337] tabular-nums">
        {value}
      </div>
      <div className="text-[11px] font-medium text-[#7d5b63]">{label}</div>
    </div>
  );
}

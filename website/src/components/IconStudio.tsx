import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useMatch, useNavigate, useSearch } from "@tanstack/react-router";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ArrowDownAZ,
  Check,
  Copy,
  Download,
  ExternalLink,
  Github,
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
import {
  decodeStrokes,
  encodeStrokes,
  parseStudioSearch,
  type StudioSearch,
} from "@/lib/url-state";
import { cn } from "@/lib/utils";
import type { WorkerResponse } from "@/workers/shape-search.worker";

const ICON_COLOR = "#be123c";

const MODE_BADGE = {
  stroke: { label: "Stroke", dot: "bg-[#e11d48]" },
  fill: { label: "Fill", dot: "bg-[#9f1239]" },
  color: { label: "Multi-color", dot: "bg-[#ea580c]" },
} as const;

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

function resolveIconKey(idx: CatalogIndex, key?: string): number | null {
  if (!key) return null;
  const dot = key.indexOf(".");
  if (dot <= 0 || dot >= key.length - 1) return null;
  const packId = key.slice(0, dot);
  const iconName = key.slice(dot + 1);
  const pack = idx.packById.get(packId);
  if (!pack) return null;
  const localIdx = pack.names.indexOf(iconName);
  if (localIdx < 0) return null;
  return pack.startIndex + localIdx;
}

function formatIconKey(idx: CatalogIndex, gIdx: number): string {
  const p = idx.catalog.packs[idx.packByGlobalIndex[gIdx]];
  const l = idx.localIndexByGlobalIndex[gIdx];
  return `${p.id}.${p.names[l]}`;
}

export function IconStudio() {
  const packMatch = useMatch({ from: "/pack/$packId", shouldThrow: false });
  const activePackId = packMatch?.params.packId ?? null;
  const urlSearch = useSearch({ from: "__root__" }) as StudioSearch;
  const navigate = useNavigate();

  const [catalogIndex, setCatalogIndex] = useState<CatalogIndex | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [packCacheVersion, setPackCacheVersion] = useState(0);

  // Sidebar controls state (persists seamlessly across pack route transitions)
  const [searchInput, setSearchInput] = useState(urlSearch.q ?? "");
  const deferredSearch = useDeferredValue(searchInput.trim().toLowerCase());
  const [packFilterQuery, setPackFilterQuery] = useState("");
  const [strokes, setStrokes] = useState<Stroke[]>(() => decodeStrokes(urlSearch.draw));
  const [redoStack, setRedoStack] = useState<Stroke[]>([]);
  const [sketchImage, setSketchImage] = useState<{
    rgba: Uint8ClampedArray;
    width: number;
    height: number;
  } | null>(null);

  // Refs for pure callbacks & preventing URL-sync feedback loops
  const strokesRef = useRef<Stroke[]>(strokes);
  const redoStackRef = useRef<Stroke[]>(redoStack);
  const lastSyncedQRef = useRef<string>(urlSearch.q ?? "");
  const lastEncodedDrawRef = useRef<string>(urlSearch.draw ?? "");
  const hydratedRef = useRef(false);

  strokesRef.current = strokes;
  redoStackRef.current = redoStack;

  // Worker / shape search state
  const workerRef = useRef<Worker | null>(null);
  const reqIdRef = useRef(0);
  const [workerReady, setWorkerReady] = useState(false);
  const [workerError, setWorkerError] = useState<string | null>(null);
  const [workerLoadMs, setWorkerLoadMs] = useState<number | null>(null);
  const [shapeResult, setShapeResult] = useState<ShapeSearchResult | null>(null);
  const [similarTargetIndex, setSimilarTargetIndex] = useState<number | null>(null);

  // Toolbar & Inspector state
  const [modeFilter, setModeFilter] = useState<ModeFilter>(urlSearch.mode ?? "all");
  const [sortMode, setSortMode] = useState<SortMode>(urlSearch.sort ?? "relevance");
  const [iconSize, setIconSize] = useState<number>(32);
  const [selectedGlobalIndex, setSelectedGlobalIndex] = useState<number | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const [copiedIconIdx, setCopiedIconIdx] = useState<number | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const packFilterInputRef = useRef<HTMLInputElement | null>(null);
  const gridScrollRef = useRef<HTMLDivElement | null>(null);
  const [gridWidth, setGridWidth] = useState(720);

  const updateUrlSearch = useCallback(
    (patch: Partial<StudioSearch>) => {
      navigate({
        to: ".",
        replace: true,
        search: (prev) =>
          parseStudioSearch({
            ...(prev as Record<string, unknown>),
            ...patch,
          }),
      });
    },
    [navigate],
  );

  // Load lightweight metadata catalog once and hydrate URL icon/similar state
  useEffect(() => {
    let cancelled = false;
    loadCatalog()
      .then((idx) => {
        if (cancelled) return;
        setCatalogIndex(idx);

        const urlIconIdx = resolveIconKey(idx, urlSearch.icon);
        if (urlIconIdx !== null) {
          setSelectedGlobalIndex(urlIconIdx);
          setDetailsOpen(true);
        } else {
          const lu = idx.packById.get("lu");
          if (lu) {
            const cameraIdx = lu.names.indexOf("camera");
            const initial = cameraIdx >= 0 ? lu.startIndex + cameraIdx : lu.startIndex;
            setSelectedGlobalIndex(initial);
          } else if (idx.catalog.totalIcons > 0) {
            setSelectedGlobalIndex(0);
          }
          setDetailsOpen(window.innerWidth >= 1280);
        }

        const urlSimilarIdx = resolveIconKey(idx, urlSearch.similar);
        if (urlSimilarIdx !== null) {
          setSimilarTargetIndex(urlSimilarIdx);
        }
        hydratedRef.current = true;
      })
      .catch((err) => {
        if (!cancelled) {
          setCatalogError(err instanceof Error ? err.message : String(err));
        }
      });
    return () => {
      cancelled = true;
    };
    // Initial hydration runs once after catalog loads
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync external URL navigation (e.g. browser back/forward) -> local UI state
  useEffect(() => {
    const incomingQ = urlSearch.q ?? "";
    if (incomingQ !== lastSyncedQRef.current) {
      lastSyncedQRef.current = incomingQ;
      setSearchInput(incomingQ);
    }

    const incomingMode: ModeFilter = urlSearch.mode ?? "all";
    setModeFilter((prev) => (prev === incomingMode ? prev : incomingMode));

    const incomingSort: SortMode = urlSearch.sort ?? "relevance";
    setSortMode((prev) => (prev === incomingSort ? prev : incomingSort));

    const incomingDraw = urlSearch.draw ?? "";
    if (incomingDraw !== lastEncodedDrawRef.current) {
      lastEncodedDrawRef.current = incomingDraw;
      setStrokes(decodeStrokes(incomingDraw));
      setRedoStack([]);
    }

    if (!catalogIndex || !hydratedRef.current) return;

    const incomingSimilarIdx = resolveIconKey(catalogIndex, urlSearch.similar);
    setSimilarTargetIndex((prev) => (prev === incomingSimilarIdx ? prev : incomingSimilarIdx));

    const incomingIconIdx = resolveIconKey(catalogIndex, urlSearch.icon);
    if (incomingIconIdx !== null) {
      setSelectedGlobalIndex((prev) => (prev === incomingIconIdx ? prev : incomingIconIdx));
      setDetailsOpen(true);
    }
  }, [urlSearch.q, urlSearch.mode, urlSearch.sort, urlSearch.draw, urlSearch.similar, urlSearch.icon, catalogIndex]);

  // Debounce local search input -> URL `?q=`
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === lastSyncedQRef.current) return;
    const id = window.setTimeout(() => {
      lastSyncedQRef.current = trimmed;
      updateUrlSearch({ q: trimmed || undefined });
    }, 180);
    return () => window.clearTimeout(id);
  }, [searchInput, updateUrlSearch]);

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

  const commitStrokesToUrl = useCallback(
    (next: Stroke[], clearSimilar = false) => {
      const encoded = encodeStrokes(next);
      lastEncodedDrawRef.current = encoded;
      updateUrlSearch({
        draw: encoded || undefined,
        ...(clearSimilar ? { similar: undefined } : {}),
      });
    },
    [updateUrlSearch],
  );

  // Stroke management helpers (with full Undo/Redo + URL sync)
  const handleStrokesChange = useCallback(
    (next: Stroke[]) => {
      setSimilarTargetIndex(null);
      setStrokes(next);
      setRedoStack([]);
      commitStrokesToUrl(next, true);
    },
    [commitStrokesToUrl],
  );

  const handleUndo = useCallback(() => {
    const prev = strokesRef.current;
    if (prev.length === 0) return;
    const popped = prev[prev.length - 1];
    const next = prev.slice(0, -1);
    setStrokes(next);
    setRedoStack((r) => [...r, popped]);
    commitStrokesToUrl(next);
  }, [commitStrokesToUrl]);

  const handleRedo = useCallback(() => {
    const redo = redoStackRef.current;
    if (redo.length === 0) return;
    const restored = redo[redo.length - 1];
    const next = [...strokesRef.current, restored];
    setRedoStack(redo.slice(0, -1));
    setStrokes(next);
    commitStrokesToUrl(next);
  }, [commitStrokesToUrl]);

  const handleClearCanvas = useCallback(() => {
    setStrokes([]);
    setRedoStack([]);
    setSketchImage(null);
    setSimilarTargetIndex(null);
    setShapeResult(null);
    lastEncodedDrawRef.current = "";
    updateUrlSearch({ draw: undefined, similar: undefined });
  }, [updateUrlSearch]);

  const handleSelectIcon = useCallback(
    (gIdx: number) => {
      setSelectedGlobalIndex(gIdx);
      setDetailsOpen(true);
      if (catalogIndex) {
        updateUrlSearch({ icon: formatIconKey(catalogIndex, gIdx) });
      }
    },
    [catalogIndex, updateUrlSearch],
  );

  const handleCloseDetails = useCallback(() => {
    setDetailsOpen(false);
    updateUrlSearch({ icon: undefined });
  }, [updateUrlSearch]);

  const handleFindSimilar = useCallback(
    (globalIndex: number) => {
      setSelectedGlobalIndex(globalIndex);
      setSimilarTargetIndex(globalIndex);
      setStrokes([]);
      setRedoStack([]);
      setSketchImage(null);
      lastEncodedDrawRef.current = "";
      setSortMode("relevance");
      setDetailsOpen(true);
      if (catalogIndex) {
        const key = formatIconKey(catalogIndex, globalIndex);
        updateUrlSearch({
          icon: key,
          similar: key,
          draw: undefined,
          sort: undefined,
        });
      }
    },
    [catalogIndex, updateUrlSearch],
  );

  const handleModeFilterChange = useCallback(
    (nextMode: ModeFilter) => {
      setModeFilter(nextMode);
      updateUrlSearch({ mode: nextMode === "all" ? undefined : nextMode });
    },
    [updateUrlSearch],
  );

  const handleSortToggle = useCallback(() => {
    const next: SortMode = sortMode === "relevance" ? "alpha" : "relevance";
    setSortMode(next);
    updateUrlSearch({ sort: next === "alpha" ? "alpha" : undefined });
  }, [sortMode, updateUrlSearch]);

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
        if (similarTargetIndex !== null) {
          setSimilarTargetIndex(null);
          setShapeResult(null);
          updateUrlSearch({ similar: undefined });
        } else if (detailsOpen && window.innerWidth < 1280) {
          handleCloseDetails();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleUndo, handleRedo, similarTargetIndex, detailsOpen, handleCloseDetails, updateUrlSearch]);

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
      return getRenderMode(catalog.packs[pIdx].flags[lIdx]) === modeFilter;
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

  // Filtered Icon Packs list for quick filter input
  const filteredPacks = useMemo(() => {
    if (!catalogIndex) return [];
    const q = packFilterQuery.trim().toLowerCase();
    if (!q) return catalogIndex.catalog.packs;
    return catalogIndex.catalog.packs.filter(
      (p) => p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q),
    );
  }, [catalogIndex, packFilterQuery]);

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
  const innerWidth = Math.max(120, gridWidth - paddingX);
  const minTileWidth = Math.max(114, Math.round(iconSize * 1.85 + 62));
  const cols = Math.max(1, Math.floor((innerWidth + gap) / (minTileWidth + gap)));
  const rowCount = Math.ceil(displayIndices.length / cols);
  const rowHeight = Math.max(108, iconSize + 76);
  const rowPitch = rowHeight + gap;

  const rowVirtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => gridScrollRef.current,
    estimateSize: () => rowPitch,
    overscan: 3,
  });

  // Explicitly re-measure virtualizer rows whenever icon size, columns, or result count change
  useEffect(() => {
    rowVirtualizer.measure();
  }, [rowVirtualizer, rowPitch, cols, displayIndices.length]);

  // Reset scroll position when switching packs or running a new shape search
  useEffect(() => {
    if (gridScrollRef.current) {
      gridScrollRef.current.scrollTop = 0;
    }
  }, [activePackId, similarTargetIndex, modeFilter]);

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
    const trimmed = searchInput.trim();
    lastSyncedQRef.current = trimmed;
    updateUrlSearch({ q: trimmed || undefined });
    searchInputRef.current?.focus();
  };

  const handleClearTextSearch = () => {
    setSearchInput("");
    lastSyncedQRef.current = "";
    updateUrlSearch({ q: undefined });
  };

  const resetAllFilters = () => {
    setSearchInput("");
    lastSyncedQRef.current = "";
    setModeFilter("all");
    setSortMode("relevance");
    setStrokes([]);
    setRedoStack([]);
    setSketchImage(null);
    setSimilarTargetIndex(null);
    setShapeResult(null);
    lastEncodedDrawRef.current = "";
    updateUrlSearch({
      q: undefined,
      mode: undefined,
      sort: undefined,
      draw: undefined,
      similar: undefined,
    });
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

  return (
    <TooltipProvider delayDuration={250}>
      <div className="flex h-dvh flex-col overflow-hidden p-2 sm:p-2.5 md:p-3.5 gap-2.5 md:gap-3">
        {/* Top App Bar (Atlas style in shades of red) */}
        <header className="bento-panel flex h-13 sm:h-14 shrink-0 items-center justify-between gap-2.5 rounded-2xl px-3 md:px-4">
          <div className="flex min-w-0 items-center gap-2 md:gap-3">
            <Link
              to="/"
              search={(prev) => prev}
              className="flex items-center gap-2 shrink-0"
            >
              <div className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-xl border border-[#f2c6d0] bg-[#fce8ec] shadow-[0_1px_3px_rgba(190,18,60,0.12)]">
                <PixelBloodDrop className="h-5.5 w-5.5 sm:h-6 sm:w-6" />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[15px] sm:text-[17px] font-bold tracking-tight text-[#231216]">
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
              <Badge variant="outline" className="hidden lg:inline-flex">
                0 GPU tex slots
              </Badge>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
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

        {/* Main Workspace: always-present Left Sidebar + Icons Grid + Details panel/sheet */}
        <div className="relative flex min-h-0 flex-1 flex-col min-[560px]:flex-row gap-2.5 md:gap-3 overflow-y-auto min-[560px]:overflow-hidden">
          {/* Always-visible Left Sidebar */}
          <aside className="w-full min-[560px]:w-[228px] sm:w-[248px] md:w-[272px] lg:w-[296px] shrink-0 min-[560px]:h-full min-h-0 flex flex-col gap-2.5 md:gap-3">
            {/* 1. Search Input + Button -> 2. Draw Pad -> 3. Undo / Redo / Clear */}
            <Card className="p-2.5 md:p-3 space-y-2 md:space-y-2.5 shrink-0">
              <form onSubmit={handleSearchSubmit} className="flex items-center gap-1.5">
                <div className="relative flex-1 min-w-0">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#a07d86]" />
                  <Input
                    ref={searchInputRef}
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder={
                      catalogIndex
                        ? `Search ${catalogIndex.catalog.totalIcons.toLocaleString()}...`
                        : "Search icons..."
                    }
                    aria-label="Search icons by name"
                    className="h-8.5 pl-8 pr-9 text-[12.5px]"
                  />
                  {searchInput ? (
                    <button
                      type="button"
                      onClick={handleClearTextSearch}
                      aria-label="Clear search query"
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#9a757e] hover:bg-[#fce8ec] hover:text-[#9f1239] cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <kbd className="pointer-events-none hidden sm:inline-block absolute right-2 top-1/2 -translate-y-1/2 rounded border border-[#ead6da] bg-[#fdf6f7] px-1.5 py-0.5 text-[10px] text-[#9b767f]">
                      /
                    </kbd>
                  )}
                </div>
                <Button type="submit" size="sm" className="h-8.5 px-2.5 shrink-0 text-xs">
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
                  className="h-8 px-1.5 text-[11.5px]"
                >
                  <Undo2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Undo</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleRedo}
                  disabled={redoStack.length === 0}
                  title="Redo stroke (Ctrl+Shift+Z)"
                  className="h-8 px-1.5 text-[11.5px]"
                >
                  <Redo2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Redo</span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={handleClearCanvas}
                  disabled={
                    strokes.length === 0 && redoStack.length === 0 && similarTargetIndex === null
                  }
                  title="Clear canvas"
                  className="h-8 px-1.5 text-[11.5px]"
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Clear</span>
                </Button>
              </div>

              {/* Compact pure-math shape engine readout */}
              <div className="flex items-center justify-between gap-2 rounded-lg bg-[#fdf5f7] px-2.5 py-1 text-[10.5px] text-[#7d5b63]">
                <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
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
                  <span className="truncate">
                    {workerError
                      ? "Shape index error"
                      : !workerReady
                        ? "Loading shape index..."
                        : shapeResult
                          ? `Matched in ${Math.max(1, Math.round(shapeResult.elapsedMs))} ms`
                          : "Local HOG shape search ready"}
                  </span>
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

            {/* 4. Scrollable Icon Packs list with quick filter/search on top */}
            <Card className="flex max-h-56 min-[560px]:max-h-none min-h-0 flex-1 flex-col overflow-hidden">
              <div className="shrink-0 border-b border-[#efe0e3] p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#7d5b63]">
                    Icon Packs
                  </span>
                  <div className="flex items-center gap-1">
                    <Badge variant="mono">
                      {catalogIndex
                        ? packFilterQuery.trim()
                          ? `${filteredPacks.length}/${catalogIndex.catalog.packCount}`
                          : `${catalogIndex.catalog.packCount} packs`
                        : "31 packs"}
                    </Badge>
                    <button
                      type="button"
                      onClick={() => {
                        if (packFilterQuery) {
                          setPackFilterQuery("");
                        } else {
                          packFilterInputRef.current?.focus();
                        }
                      }}
                      aria-label={packFilterQuery ? "Clear pack filter" : "Filter icon packs"}
                      title={packFilterQuery ? "Clear pack filter" : "Quick filter packs"}
                      className="flex h-6 w-6 items-center justify-center rounded-md text-[#8a656e] hover:bg-[#fce8ec] hover:text-[#9f1239] cursor-pointer"
                    >
                      {packFilterQuery ? (
                        <X className="h-3.5 w-3.5" />
                      ) : (
                        <Search className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="relative">
                  <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-[#a07d86]" />
                  <Input
                    ref={packFilterInputRef}
                    value={packFilterQuery}
                    onChange={(e) => setPackFilterQuery(e.target.value)}
                    placeholder="Filter packs..."
                    aria-label="Filter icon packs by name or ID"
                    className="h-7 rounded-lg pl-7 pr-7 text-[11.5px]"
                  />
                  {packFilterQuery && (
                    <button
                      type="button"
                      onClick={() => setPackFilterQuery("")}
                      aria-label="Clear pack filter"
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#9a757e] hover:bg-[#fce8ec] hover:text-[#9f1239] cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>

              <ScrollArea className="min-h-0 flex-1 w-full">
                <nav className="space-y-0.5 px-2 py-2" aria-label="Icon packs">
                  <Link
                    to="/"
                    search={(prev) => prev}
                    className={cn(
                      "flex items-center justify-between rounded-xl px-2.5 py-1.5 text-[12.5px] transition-colors",
                      !activePackId
                        ? "bg-[#fce8ec] font-semibold text-[#9f1239] shadow-[inset_0_0_0_1px_#f0c7d0]"
                        : "text-[#43232b] hover:bg-[#fdf2f4] hover:text-[#9f1239]",
                    )}
                  >
                    <span className="truncate">All Icons</span>
                    <span className="ml-2 font-mono text-[10.5px] tabular-nums opacity-80">
                      {catalogIndex
                        ? (packMatchCounts
                            ? totalGlobalMatches
                            : catalogIndex.catalog.totalIcons
                          ).toLocaleString()
                        : "—"}
                    </span>
                  </Link>

                  {filteredPacks.map((pack) => {
                    const isActive = activePackId === pack.id;
                    const count = packMatchCounts ? packMatchCounts[pack.id] ?? 0 : pack.count;
                    const isDimmed = packMatchCounts !== null && count === 0 && !isActive;

                    return (
                      <Link
                        key={pack.id}
                        to="/pack/$packId"
                        params={{ packId: pack.id }}
                        search={(prev) => prev}
                        className={cn(
                          "group flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-[12.5px] transition-colors",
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
                        <span className="shrink-0 font-mono text-[10.5px] tabular-nums opacity-75">
                          {count.toLocaleString()}
                        </span>
                      </Link>
                    );
                  })}

                  {catalogIndex && filteredPacks.length === 0 && (
                    <div className="px-3 py-4 text-center text-[11.5px] text-[#8a656e]">
                      No packs match &ldquo;{packFilterQuery.trim()}&rdquo;
                    </div>
                  )}
                </nav>
              </ScrollArea>
            </Card>
          </aside>

          {/* Center Main Icon Grid Sheet */}
          <main className="flex min-h-[62dvh] min-[560px]:min-h-0 min-w-0 flex-1 flex-col">
            <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {/* Grid Header Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#efe0e3] px-3.5 md:px-4 py-2.5 md:py-3">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <h1 className="truncate text-base md:text-lg font-bold tracking-tight text-[#231216]">
                    {headingTitle}
                  </h1>
                  {activePack && (
                    <div className="flex flex-wrap items-center gap-1.5">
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

                <div className="flex flex-wrap items-center gap-1.5 md:gap-2">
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
                        onClick={() => handleModeFilterChange(m)}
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
                      onClick={handleSortToggle}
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

                  {/* Toggle right inspector */}
                  <Button
                    type="button"
                    variant={detailsOpen ? "subtle" : "outline"}
                    size="icon-sm"
                    onClick={() => {
                      if (detailsOpen) {
                        handleCloseDetails();
                      } else if (selectedGlobalIndex !== null) {
                        handleSelectIcon(selectedGlobalIndex);
                      } else {
                        setDetailsOpen(true);
                      }
                    }}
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
                  <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#be123c]" />
                    <span className="truncate">
                      Showing icons visually similar to{" "}
                      <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] font-semibold">
                        {similarTargetLabel}
                      </code>
                    </span>
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="shrink-0"
                    onClick={() => {
                      setSimilarTargetIndex(null);
                      setShapeResult(null);
                      updateUrlSearch({ similar: undefined });
                    }}
                  >
                    <X className="h-3 w-3" />
                    Clear
                  </Button>
                </div>
              )}

              {/* Virtualized Unified Icon Grid */}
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
                      <div key={i} className="h-28 rounded-xl skeleton-rose" />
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
                          className="absolute left-0 top-0 grid w-full hover:z-30 focus-within:z-30"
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
                                  ICON_COLOR,
                                )
                              : null;

                            return (
                              <div
                                key={gIdx}
                                role="button"
                                tabIndex={0}
                                onClick={() => handleSelectIcon(gIdx)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    handleSelectIcon(gIdx);
                                  }
                                }}
                                title={`${name} — ${pack.name}`}
                                className={cn(
                                  "group relative flex flex-col items-center justify-between rounded-xl border px-2.5 py-2.5 text-center transition-all cursor-pointer",
                                  isSelected
                                    ? "border-[#d6455b] bg-[#fce8ec] shadow-[0_0_0_1px_rgba(214,69,91,0.18)]"
                                    : "border-[#eedbe0] bg-white hover:z-20 hover:border-[#dfb2bd] hover:bg-[#fff7f9] hover:shadow-[0_4px_14px_rgba(136,19,55,0.06)]",
                                )}
                                style={{ height: `${rowHeight}px` }}
                              >
                                {/* Top-left score badge or subtle render-mode dot */}
                                {typeof score === "number" ? (
                                  <span className="absolute left-1.5 top-1.5 rounded-md bg-[#be123c]/10 px-1 py-0.5 font-mono text-[9.5px] font-semibold leading-none text-[#be123c]">
                                    {Math.round(score * 100)}%
                                  </span>
                                ) : (
                                  <span
                                    className={cn(
                                      "absolute left-2 top-2 h-1.5 w-1.5 rounded-full opacity-75",
                                      modeInfo.dot,
                                    )}
                                    title={modeInfo.label}
                                  />
                                )}

                                {/* Hover quick-copy button */}
                                <button
                                  type="button"
                                  onClick={(e) => handleQuickCopyIcon(e, gIdx)}
                                  aria-label={`Copy ${pack.namespace}.${name}()`}
                                  className={cn(
                                    "absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-md border border-[#ead6da] bg-white/95 text-[#7d5b63] opacity-0 shadow-xs transition-all hover:text-[#be123c] group-hover:opacity-100 cursor-pointer",
                                    copiedIconIdx === gIdx &&
                                      "opacity-100 text-[#be123c] border-[#f0c7d0] bg-[#fce8ec]",
                                  )}
                                >
                                  {copiedIconIdx === gIdx ? (
                                    <Check className="h-3 w-3" />
                                  ) : (
                                    <Copy className="h-3 w-3" />
                                  )}
                                </button>

                                {/* Prominent centered icon */}
                                <div className="flex flex-1 items-center justify-center pt-1">
                                  <div
                                    className="flex shrink-0 items-center justify-center"
                                    style={{ width: iconSize, height: iconSize }}
                                  >
                                    {svgHtml ? (
                                      <div
                                        className="h-full w-full [&>svg]:h-full [&>svg]:w-full"
                                        dangerouslySetInnerHTML={{ __html: svgHtml }}
                                      />
                                    ) : (
                                      <div
                                        className="rounded-lg skeleton-rose"
                                        style={{ width: iconSize, height: iconSize }}
                                      />
                                    )}
                                  </div>
                                </div>

                                {/* Name (reveals full name on hover) + Icon set name */}
                                <div className="w-full min-w-0 space-y-0.5 pt-1.5">
                                  <div className="relative w-full">
                                    <div className="truncate font-mono text-[11.5px] font-semibold text-[#231216]">
                                      {name}
                                    </div>
                                    <div className="pointer-events-none hidden group-hover:block absolute left-1/2 -top-0.5 z-40 w-max min-w-full max-w-[220px] -translate-x-1/2 rounded-md border border-[#dfb2bd] bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-[#231216] shadow-md whitespace-normal break-all">
                                      {name}
                                    </div>
                                  </div>
                                  <div className="truncate text-[10px] font-medium text-[#8d6770]">
                                    {pack.name}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Bottom Status & Icon Size Slider Bar */}
              <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-t border-[#efe0e3] bg-[#fffbfc] px-3.5 md:px-4 text-xs text-[#7d5b63]">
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
                    max={64}
                    step={2}
                    onValueChange={(vals) => setIconSize(vals[0] ?? 32)}
                    className="w-20 sm:w-28"
                    aria-label="Icon preview size"
                  />
                  <button
                    type="button"
                    onClick={() => setIconSize((s) => Math.min(64, s + 4))}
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

          {/* Desktop Right Details Inspector (docked on xl+) */}
          {detailsOpen && selectedMeta && (
            <aside className="hidden xl:block w-[336px] shrink-0 min-w-0 h-full">
              <IconInspector
                globalIndex={selectedMeta.globalIndex}
                pack={selectedMeta.pack}
                name={selectedMeta.name}
                flags={selectedMeta.flags}
                detail={selectedMeta.detail}
                score={selectedMeta.score}
                workerReady={workerReady}
                onFindSimilar={handleFindSimilar}
                onClose={handleCloseDetails}
              />
            </aside>
          )}

          {/* Smaller-screen Details Overlay Sheet / Dialog */}
          {detailsOpen && selectedMeta && (
            <div
              className="fixed inset-0 z-40 flex justify-end bg-[#2b0f16]/25 backdrop-blur-[1.5px] p-2 sm:p-3 xl:hidden"
              onClick={handleCloseDetails}
            >
              <div
                className="h-full w-[min(348px,calc(100vw-1rem))] min-w-0 shadow-2xl rounded-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <IconInspector
                  globalIndex={selectedMeta.globalIndex}
                  pack={selectedMeta.pack}
                  name={selectedMeta.name}
                  flags={selectedMeta.flags}
                  detail={selectedMeta.detail}
                  score={selectedMeta.score}
                  workerReady={workerReady}
                  onFindSimilar={handleFindSimilar}
                  onClose={handleCloseDetails}
                />
              </div>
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

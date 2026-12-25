import { withBase } from "./svg";

export interface CatalogPack {
  id: string;
  name: string;
  namespace: string;
  path: string;
  count: number;
  startIndex: number;
  version: string;
  projectUrl: string;
  license: string;
  licenseUrl: string;
  names: string[];
  flags: number[];
}

export interface CatalogData {
  generatedAt: string;
  packCount: number;
  totalIcons: number;
  schemaVersion: number;
  packs: CatalogPack[];
}

/**
 * Compact per-icon payload stored in `public/data/packs/<id>.json`:
 * `[viewBox, body]` or `[viewBox, body, strokeWidth]` when strokeWidth !== 2.
 */
export type PackIconTuple = [viewBox: string, body: string, strokeWidth?: number];

export interface LoadedIconDetail {
  viewBox: string;
  body: string;
  strokeWidth: number;
}

export interface CatalogIndex {
  catalog: CatalogData;
  packById: Map<string, CatalogPack>;
  packByGlobalIndex: Int16Array;
  localIndexByGlobalIndex: Int32Array;
  globalLowerNames: string[];
}

let catalogPromise: Promise<CatalogIndex> | null = null;
const packDataCache = new Map<string, PackIconTuple[]>();
const packInFlight = new Map<string, Promise<PackIconTuple[]>>();

export function loadCatalog(): Promise<CatalogIndex> {
  if (catalogPromise) return catalogPromise;
  catalogPromise = (async () => {
    const res = await fetch(withBase("data/catalog.json"));
    if (!res.ok) {
      throw new Error(`Failed to load icon catalog (${res.status})`);
    }
    const catalog = (await res.json()) as CatalogData;
    const packById = new Map<string, CatalogPack>();
    const packByGlobalIndex = new Int16Array(catalog.totalIcons);
    const localIndexByGlobalIndex = new Int32Array(catalog.totalIcons);
    const globalLowerNames = new Array<string>(catalog.totalIcons);

    for (let pIdx = 0; pIdx < catalog.packs.length; pIdx++) {
      const pack = catalog.packs[pIdx];
      packById.set(pack.id, pack);
      for (let i = 0; i < pack.count; i++) {
        const g = pack.startIndex + i;
        packByGlobalIndex[g] = pIdx;
        localIndexByGlobalIndex[g] = i;
        globalLowerNames[g] = pack.names[i].toLowerCase();
      }
    }

    return {
      catalog,
      packById,
      packByGlobalIndex,
      localIndexByGlobalIndex,
      globalLowerNames,
    };
  })().catch((err) => {
    catalogPromise = null;
    throw err;
  });
  return catalogPromise;
}

export function getCachedPack(packId: string): PackIconTuple[] | undefined {
  return packDataCache.get(packId);
}

export function getLoadedIconDetail(
  packId: string,
  localIndex: number,
): LoadedIconDetail | null {
  const arr = packDataCache.get(packId);
  if (!arr) return null;
  const tuple = arr[localIndex];
  if (!tuple) return null;
  return {
    viewBox: tuple[0],
    body: tuple[1],
    strokeWidth: tuple[2] ?? 2,
  };
}

export function loadPackData(packId: string): Promise<PackIconTuple[]> {
  const cached = packDataCache.get(packId);
  if (cached) return Promise.resolve(cached);

  const pending = packInFlight.get(packId);
  if (pending) return pending;

  const p = fetch(withBase(`data/packs/${packId}.json`))
    .then((res) => {
      if (!res.ok) {
        throw new Error(`Failed to load pack "${packId}" (${res.status})`);
      }
      return res.json() as Promise<PackIconTuple[]>;
    })
    .then((data) => {
      packDataCache.set(packId, data);
      packInFlight.delete(packId);
      return data;
    })
    .catch((err) => {
      packInFlight.delete(packId);
      throw err;
    });

  packInFlight.set(packId, p);
  return p;
}

/**
 * Cache of what was fetched from Iconify, kept as json files in a directory of the disk picked by the user
 * (File System Access API). Used by icons.entry.tsx only when the page runs installed as an app (PWA, see
 * manifest.webmanifest) - there the app doesn't start until the directory is picked. In a regular browser tab
 * nothing here is used and every search goes to Iconify.
 *
 * Why: Iconify has rate limits (429 after a burst of requests), and a search of all collections is hundreds of
 * requests. The same phrase searched again, and every picture seen once, should cost nothing.
 *
 * Layout of the directory. The name of the file is derived from the key, so every lookup is one direct
 * getFileHandle() - the directory is never listed:
 *
 *   collections.json        { fetchedAt, data }                    list of collections of Iconify, valid TTL
 *   search/<phrase>.json    { phrase, fetchedAt, capped, ids }     result of the search of ONE phrase, valid TTL
 *   icons/<prefix>.json     { "<name>": "<svg>", ... }             pictures of one collection, valid forever
 *   sets/<prefix>.json      { fetchedAt, ids }                     all symbols of one collection, valid TTL
 *
 *   - search is stored per phrase, not per query: "trash, delete" reuses the result of "trash".
 *     Only complete results are stored (see icons.entry.tsx: no failed request, search not interrupted)
 *   - pictures are sharded per collection (about 200 files at most): the same unit Iconify serves them in.
 *     A shard is read once, on first need of that collection, and then served from memory:
 *     Map<prefix, Record<name, svg>>
 *   - writes of a shard are grouped (WRITE_DELAY) and done as read - merge - write under a Web Lock,
 *     so two windows of the app don't overwrite each other
 *
 * The handle of the directory is remembered in IndexedDB (database "icons_dir_cache"), the permission to it has
 * to be confirmed by the user again when the browser asks for it (permission()).
 *
 * To drop the cache of searches before TTL: delete directory search/ (or one file of it).
 */

export const TTL = 7 * 24 * 60 * 60 * 1000; // how long collections.json and search/*.json are valid
const WRITE_DELAY = 1000; // new pictures of a collection are written to its shard once per this time

// File System Access API is not in the DOM types of the project
type DirHandle = any;

export type SearchEntry = {
  phrase: string;
  fetchedAt: number;
  /** collections where only the first 128 icons could be fetched (limit of Iconify) */
  capped: string[];
  ids: string[];
};

export type DirCache = {
  /** name of the directory, to show in the ui */
  name: string;
  getCollections: () => Promise<any | null>;
  setCollections: (data: any) => Promise<void>;
  /** null: not cached or older than TTL */
  getSearch: (phrase: string) => Promise<SearchEntry | null>;
  setSearch: (phrase: string, ids: string[], capped: string[]) => Promise<void>;
  /** all symbols of one collection. null: not cached or older than TTL */
  getSet: (prefix: string) => Promise<string[] | null>;
  setSet: (prefix: string, ids: string[]) => Promise<void>;
  /** cached pictures of the collection: { "<name>": "<svg>" } (names without the prefix) */
  getIcons: (prefix: string) => Promise<Record<string, string>>;
  /** found: { "<prefix>:<name>": "<svg>" } as returned by loadSvgs() of iconify.ts */
  addIcons: (prefix: string, found: Record<string, string>) => void;
};

/**
 * Display mode of the window as the browser reports it: "browser" = regular tab, anything else = app window.
 * Shown in the ui (tab "Install" / "Cache") to see why the page does or doesn't behave as the installed app.
 */
export function displayMode(): string {
  const modes = ["standalone", "minimal-ui", "window-controls-overlay", "fullscreen", "tabbed", "borderless"];
  return modes.find((mode) => window.matchMedia(`(display-mode: ${mode})`).matches) ?? "browser";
}

/**
 * Installed app (own window) and not a tab of the browser.
 * Two signals, one is enough:
 *   - display mode of the window is not "browser"
 *   - ?pwa in the url: start_url of manifest.webmanifest has it, so the installed app is recognised even when the
 *     browser reports its window as "browser". Typed by hand in a regular tab it switches the same behaviour on
 */
export function isPwa(): boolean {
  return displayMode() !== "browser" || new URLSearchParams(location.search).has("pwa");
}

export const isSupported = () => typeof (window as any).showDirectoryPicker === "function";

// ---- handle of the directory remembered in IndexedDB

const DB = "icons_dir_cache";
const STORE = "handles";
const KEY = "directory";

function idb<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const request = run(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => {
        resolve(request.result as T);
        db.close();
      };
      request.onerror = () => {
        reject(request.error);
        db.close();
      };
    };
  });
}

/**
 * Directory picked last time, null when there was none
 */
export async function restoreDirectory(): Promise<DirHandle | null> {
  const handle = await idb<DirHandle | undefined>("readonly", (store) => store.get(KEY));
  return handle ?? null;
}

/**
 * Opens the directory picker of the browser (needs a click of the user) and remembers the picked directory.
 * Rejects with AbortError when the user closed the picker.
 */
export async function pickDirectory(): Promise<DirHandle> {
  const handle = await (window as any).showDirectoryPicker({ id: "icons-cache", mode: "readwrite" });
  await idb("readwrite", (store) => store.put(handle, KEY));
  return handle;
}

/**
 * true: the directory can be read and written.
 * ask = true shows the prompt of the browser when needed (needs a click of the user).
 */
export async function permission(handle: DirHandle, ask: boolean): Promise<boolean> {
  const options = { mode: "readwrite" };
  const state = await handle.queryPermission(options);
  if (state === "granted") {
    return true;
  }
  if (ask) {
    const asked = await handle.requestPermission(options);
    return asked === "granted";
  }
  return false;
}

// ---- files

async function readJson(dir: DirHandle, name: string): Promise<any | null> {
  try {
    const handle = await dir.getFileHandle(name);
    const file = await handle.getFile();
    const text = await file.text();
    return JSON.parse(text);
  } catch (error) {
    // no such file, or damaged json: the same as not cached
    return null;
  }
}

async function writeJson(dir: DirHandle, name: string, data: any): Promise<void> {
  const handle = await dir.getFileHandle(name, { create: true });
  const writable = await handle.createWritable(); // written to a temporary file, swapped on close()
  await writable.write(JSON.stringify(data));
  await writable.close();
}

const isFresh = (entry: any) => typeof entry?.fetchedAt === "number" && Date.now() - entry.fetchedAt < TTL;

// name of a file from a phrase. Different phrases can give the same name ("a b", "a_b"):
// the phrase is stored in the file and compared on read
const phraseFile = (phrase: string) => `${phrase.replace(/[^a-z0-9-]+/g, "_").slice(0, 100)}.json`;

export function createDirCache(root: DirHandle): DirCache {
  const sub = (name: string): Promise<DirHandle> => root.getDirectoryHandle(name, { create: true });

  // pictures: prefix -> shard, as a promise, so parallel calls read the file once
  const shards = new Map<string, Promise<Record<string, string>>>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  function shard(prefix: string): Promise<Record<string, string>> {
    if (shards.has(prefix) === false) {
      shards.set(
        prefix,
        (async () => {
          const dir = await sub("icons");
          const data = await readJson(dir, `${prefix}.json`);
          return data ?? {};
        })()
      );
    }
    return shards.get(prefix) as Promise<Record<string, string>>;
  }

  async function flush(prefix: string) {
    timers.delete(prefix);
    try {
      await navigator.locks.request(`icons_dir_cache:${prefix}`, async () => {
        const memory = await shard(prefix);
        const dir = await sub("icons");
        // another window could add pictures in the meantime
        const disk = await readJson(dir, `${prefix}.json`);
        Object.assign(memory, { ...disk, ...memory });
        await writeJson(dir, `${prefix}.json`, memory);
      });
    } catch (error) {
      console.error(`icons cache: can't write pictures of ${prefix}`, error);
    }
  }

  return {
    name: root.name,
    async getCollections() {
      const entry = await readJson(root, "collections.json");
      return isFresh(entry) ? entry.data : null;
    },
    async setCollections(data) {
      await writeJson(root, "collections.json", { fetchedAt: Date.now(), data });
    },
    async getSearch(phrase) {
      const dir = await sub("search");
      const entry = await readJson(dir, phraseFile(phrase));
      return isFresh(entry) && entry.phrase === phrase && Array.isArray(entry.ids) ? entry : null;
    },
    async setSearch(phrase, ids, capped) {
      const dir = await sub("search");
      const entry: SearchEntry = { phrase, fetchedAt: Date.now(), capped, ids };
      await writeJson(dir, phraseFile(phrase), entry);
    },
    async getSet(prefix) {
      const dir = await sub("sets");
      const entry = await readJson(dir, phraseFile(prefix));
      return isFresh(entry) && Array.isArray(entry.ids) ? entry.ids : null;
    },
    async setSet(prefix, ids) {
      const dir = await sub("sets");
      await writeJson(dir, phraseFile(prefix), { fetchedAt: Date.now(), ids });
    },
    getIcons: shard,
    addIcons(prefix, found) {
      (async () => {
        const memory = await shard(prefix);
        for (const [id, svg] of Object.entries(found)) {
          memory[id.slice(prefix.length + 1)] = svg;
        }
        if (timers.has(prefix) === false) {
          timers.set(
            prefix,
            setTimeout(() => flush(prefix), WRITE_DELAY)
          );
        }
      })();
    },
  };
}

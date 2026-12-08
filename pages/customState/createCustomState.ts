/**
 * All logic of THE INTERFACE (CustomState<S> from pages/customState/interface.ts) written once,
 * on top of 5 raw primitives of a storage (CustomStateDriver).
 *
 * Purpose: firebase in the browser, firebase-admin in node and any future storage differ only in those
 * 5 primitives (and in the way of authentication, which is not handled here at all). Everything else - paths,
 * validation, cursors of list(), count, fetchMultiple, search - is here and behaves the same everywhere.
 *
 * Plain typescript on purpose: no react, no firebase, no window / localStorage / process, only erasable syntax
 * (node executes it directly with native type stripping, esbuild bundles it for the browser).
 *
 * Example:
 *
 *   import createCustomState from "./customState/createCustomState.ts";
 *   import createMemoryDriver from "./customState/memoryDriver.ts";
 *
 *   const state = createCustomState<MyState>({
 *     driver: createMemoryDriver(),
 *     root: "users/john,doe@gmail,com/my_namespace",   // absolute path of the section
 *   });
 *
 *   const id = await state.push({ key: "todos", data: { text: "Buy bread", done: false } });
 *   await state.get(["todos", id]);                       -> { text: "Buy bread", done: false }
 *   await state.list("todos", { limit: 20 });             -> { items: [{ key: id, value: {...} }] }
 *   await state.searchObjects("todos", "text", "%bread%");   -> [`todos/${id}`]
 *
 * root can be also a function - it is called on every operation. Use it when the root is not known yet
 * at the time of creation (user not authenticated yet): throw from it, the operation will be rejected with that error.
 *
 *   createCustomState({ driver, root: () => `users/${getUserOrThrow()}/my_namespace` });
 */
import type {
  CustomState,
  CustomStateDriver,
  StateKey,
  StateMutationOptions,
  SearchOptions,
  ListOptions,
  ListItem,
  ListResult,
} from "./interface.ts";

import { keyToPath, searchTreeByKey, searchTreeByValue, searchTreeObjects } from "./search.ts";

const th = (msg: string) => new Error(`createCustomState error: ${msg}`);

export interface CreateCustomStateOptions {
  driver: CustomStateDriver;
  // absolute path of the section in the storage, e.g. "users/john,doe@gmail,com/my_section" (or function returning it)
  root: string | (() => string);
}

export default function createCustomState<S = any>({ driver, root }: CreateCustomStateOptions): CustomState<S> {
  if (!driver) {
    throw th(`driver is not specified`);
  }

  if (typeof root !== "string" && typeof root !== "function") {
    throw th(`root is not a string nor a function`);
  }

  // absolute path in the storage of the key relative to the section
  function resolve(key?: StateKey): string {
    const base = typeof root === "function" ? root() : root;

    if (typeof base !== "string" || !base.trim()) {
      throw th(`root is not specified`);
    }

    return [base, ...keyToPath(key)].join("/");
  }

  /**
   * get/set/push are deliberately loosely typed (any) here - precise types by key (generic S)
   * are provided by CustomState<S>, the storage doesn't care about the shape.
   */
  async function get(key?: StateKey): Promise<any> {
    return driver.read(resolve(key));
  }

  async function set(opt?: StateMutationOptions): Promise<void> {
    const { data = {}, key } = { ...opt };

    await driver.write(resolve(key), data);
  }

  async function del(key?: StateKey): Promise<void> {
    await driver.remove(resolve(key));
  }

  /**
   * Returns only generated key of the new child (not the absolute path) - absolute path is storage specific
   * and must not leak through the universal interface.
   */
  async function push(opt?: StateMutationOptions): Promise<string> {
    const { data = {}, key } = { ...opt };

    const path = resolve(key);

    const newKey = await driver.newKey(path);

    await driver.write(`${path}/${newKey}`, data);

    return newKey;
  }

  /**
   * Many keys in one call: one read per key, all in parallel.
   * Values come back in the same order as keys, null where nothing is there.
   */
  async function fetchMultiple(keys: readonly StateKey[]): Promise<any> {
    if (!Array.isArray(keys)) {
      throw th(`fetchMultiple: keys is not an array`);
    }

    return Promise.all(keys.map((key) => get(key)));
  }

  /**
   * Search methods of the contract: the whole subtree is downloaded with get() and filtered here by helpers
   * from pages/customState/search.ts (most of tree storages can't search by substring nor case insensitive natively).
   * Returned paths are relative to the section - never the absolute path of the storage.
   */
  async function searchByKey(key: StateKey | undefined, pattern: string, opt?: SearchOptions): Promise<string[]> {
    return searchTreeByKey(await get(key), pattern, opt, keyToPath(key));
  }

  async function searchByValue(key: StateKey | undefined, pattern: string, opt?: SearchOptions): Promise<string[]> {
    return searchTreeByValue(await get(key), pattern, opt, keyToPath(key));
  }

  async function searchObjects(
    key: StateKey | undefined,
    field: string,
    pattern: string,
    opt?: SearchOptions
  ): Promise<string[]> {
    return searchTreeObjects(await get(key), field, pattern, opt, keyToPath(key));
  }

  /**
   * Cursor pagination over direct children of the key (contract: list() in pages/customState/interface.ts).
   *
   * Only the page is requested from the driver:
   *
   *   direction of travel ("ascending" below) = reverse === Boolean(before)
   *     ascending:  children after the cursor, lowest first, limit + 1
   *     descending: children before the cursor, highest first, limit + 1
   *
   * One extra item is fetched to know whether there is more in the direction of travel.
   * In the opposite direction there is more when we came with a cursor (we came from there).
   * Items going back (before) are fetched moving away from the cursor and flipped to the order of the list.
   *
   * Edge: cursor pointing behind the last existing child (children removed meanwhile) -> { items: [] }, no cursors.
   */
  async function list(key?: StateKey, opt?: ListOptions): Promise<ListResult> {
    const { limit, after, before, reverse = false } = { ...opt };

    // mistakes of the caller - thrown before the storage is touched
    if (after !== undefined && before !== undefined) {
      throw th(`list: "after" and "before" can't be used together`);
    }

    if (limit !== undefined && !(Number.isInteger(limit) && limit > 0)) {
      throw th(`list: limit has to be a positive integer, given: ${limit}`);
    }

    const cursor = after ?? before;

    const ascending = reverse === Boolean(before);

    // order of travel: moving away from the cursor
    const travel = await driver.children(resolve(key), {
      ascending,
      cursor,
      limit: limit === undefined ? undefined : limit + 1,
    });

    const hasMore = limit !== undefined && travel.length > limit;

    const page = hasMore ? travel.slice(0, limit) : travel;

    const first = (items: ListItem[]) => items[0]?.key;

    const last = (items: ListItem[]) => items[items.length - 1]?.key;

    if (before === undefined) {
      // forward: travel order is the order of the list
      return {
        items: page,
        next: hasMore ? last(page) : undefined,
        prev: cursor === undefined ? undefined : first(page),
      };
    }

    // backward: fetched moving away from the cursor, flip to the order of the list
    const items = [...page].reverse();

    return {
      items,
      next: last(items),
      prev: hasMore ? first(items) : undefined,
    };
  }

  /**
   * No "count" primitive in the driver, so the node is downloaded with get() and its children counted here.
   * Collections with numeric keys can come back as arrays with null holes (firebase) - those holes are not children.
   * Primitive / nothing under the key -> 0.
   * If it ever gets slow for big nodes: add optional count() to CustomStateDriver and use it here when present.
   */
  async function count(key?: StateKey): Promise<number> {
    const data = await get(key);

    if (typeof data === "object" && data !== null) {
      return Object.values(data).filter((value) => value !== null && value !== undefined).length;
    }

    return 0;
  }

  // only what is defined in CustomState (pages/customState/interface.ts)
  return {
    set,
    get,
    del,
    push,
    fetchMultiple,
    searchByKey,
    searchByValue,
    searchObjects,
    list,
    count,
  } as CustomState<S>;
}

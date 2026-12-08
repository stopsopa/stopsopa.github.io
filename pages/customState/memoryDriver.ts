/**
 * In-memory implementation of CustomStateDriver (pages/customState/interface.ts).
 *
 * Purpose:
 * 1. unit tests of pages/customState/createCustomState.ts without any real storage
 *    (tests/customState/createCustomState.test.ts)
 * 2. the smallest reference of "how to write a driver" for a new storage
 *
 * Not an emulator of firebase: no arrays with holes for numeric keys, empty objects are not pruned.
 * Data lives only as long as the returned object.
 *
 * Example:
 *
 *   const driver = createMemoryDriver({ users: { john: { app: { todos: { a: { text: "x" } } } } } });
 *
 *   const state = createCustomState({ driver, root: "users/john/app" });
 *
 *   await state.get("todos/a");   -> { text: "x" }
 *   driver.dump();                -> the whole tree (copy), to assert what was really written
 */
import type { CustomStateDriver, DriverChildrenQuery, ListItem } from "./interface.ts";

export interface MemoryDriver extends CustomStateDriver {
  // copy of the whole tree
  dump: () => any;
}

const clone = (value: any) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

const isObject = (value: any): boolean => typeof value === "object" && value !== null;

const segments = (path: string): string[] => path.split("/").filter(Boolean);

// the way firebase recognizes "integer" keys: no leading zeros, 32 bit range
const isIntegerKey = (key: string): boolean =>
  /^(0|-?[1-9]\d*)$/.test(key) && Math.abs(Number(key)) <= 2147483647;

/**
 * Order required by the contract: keys looking like integers first (numerically), then the rest (as text).
 */
export function compareKeys(a: string, b: string): number {
  const ai = isIntegerKey(a);

  const bi = isIntegerKey(b);

  if (ai && bi) {
    return Number(a) - Number(b);
  }

  if (ai !== bi) {
    return ai ? -1 : 1;
  }

  return a < b ? -1 : a > b ? 1 : 0;
}

export default function createMemoryDriver(initial: any = {}): MemoryDriver {
  let tree: any = clone(initial) ?? {};

  let counter = 0;

  // node under the path, undefined when there is nothing
  function find(path: string): any {
    let node = tree;

    for (const segment of segments(path)) {
      if (isObject(node) && Object.hasOwn(node, segment)) {
        node = node[segment];
      } else {
        return undefined;
      }
    }

    return node;
  }

  async function read(path: string): Promise<any> {
    return clone(find(path)) ?? null;
  }

  async function remove(path: string): Promise<void> {
    const list = segments(path);

    const last = list.pop();

    if (last === undefined) {
      tree = {};

      return;
    }

    const parent = find(list.join("/"));

    if (isObject(parent)) {
      delete parent[last];
    }
  }

  async function write(path: string, data: any): Promise<void> {
    // like in firebase: writing "nothing" removes the node
    if (data === null || data === undefined) {
      return remove(path);
    }

    const list = segments(path);

    const last = list.pop();

    if (last === undefined) {
      tree = clone(data);

      return;
    }

    let node = tree;

    // parents are created on the way, a primitive on the way is replaced by an object
    for (const segment of list) {
      if (!isObject(node[segment])) {
        node[segment] = {};
      }

      node = node[segment];
    }

    node[last] = clone(data);
  }

  // "k" + time + counter: unique, sortable by time of creation, never looks like an integer
  function newKey(): string {
    counter += 1;

    return `k${String(Date.now()).padStart(15, "0")}${String(counter).padStart(8, "0")}`;
  }

  async function children(path: string, { ascending, cursor, limit }: DriverChildrenQuery): Promise<ListItem[]> {
    const node = find(path);

    if (!isObject(node)) {
      return [];
    }

    let keys = Object.keys(node)
      .filter((key) => node[key] !== null && node[key] !== undefined)
      .sort(compareKeys);

    if (!ascending) {
      keys.reverse();
    }

    if (cursor !== undefined) {
      // exclusive: only keys behind the cursor in the direction of travel
      keys = keys.filter((key) => (ascending ? compareKeys(key, cursor) > 0 : compareKeys(key, cursor) < 0));
    }

    if (limit !== undefined) {
      keys = keys.slice(0, limit);
    }

    return keys.map((key) => ({ key, value: clone(node[key]) }));
  }

  return {
    read,
    write,
    remove,
    newKey,
    children,
    dump: () => clone(tree),
  };
}

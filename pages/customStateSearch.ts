/**
 * Storage agnostic search over a tree (plain object, any depth) - building blocks for the search methods
 * of the contract in pages/useCustomState.ts (searchByKey, searchByValue, searchObjects).
 *
 * Why separate file: storages like firebase realtime database can't search by substring nor case insensitive
 * on the server side, so an implementation (pages/databases/firebase/useFirebase.ts) downloads the subtree with get()
 * and filters it here, in the browser. Every next implementation which can't search natively can reuse it the same way.
 * Nothing here knows about any particular storage. Components should not import this file - use useCustomState().
 *
 * Pattern is SQL LIKE style, "%" means "anything (also nothing)", case insensitive by default:
 *
 *   "%abc%"  -> "abc" anywhere
 *   "abc%"   -> starts with "abc"
 *   "%abc"   -> ends with "abc"
 *   "abc"    -> exactly "abc"
 *   "a%c"    -> starts with "a" and ends with "c"
 *
 * Example:
 *
 *   const tree = {
 *     strings: { happy_turing: "bold_tesla" },
 *     obj: { a1: { name: "John", age: 30 } },
 *   };
 *
 *   searchTreeByKey(tree, "%turing%")              -> ["strings/happy_turing"]
 *   searchTreeByValue(tree, "%TESLA")              -> ["strings/happy_turing"]
 *   searchTreeByValue(tree, "30")                  -> ["obj/a1/age"]
 *   searchTreeObjects(tree, "name", "jo%")         -> ["obj/a1"]
 *   searchTreeObjects(tree, "name", "jo%", { caseSensitive: true })   -> []
 *   searchTreeByKey(tree.obj, "a%", {}, ["obj"])   -> ["obj/a1", "obj/a1/age"] (prefix = where the tree was taken from)
 */
import type { StateKey, SearchOptions } from "./useCustomState.ts";

/**
 * Translates LIKE style pattern to RegExp matching the whole string.
 * "%" -> anything, every other character is taken literally.
 */
export function likeToRegExp(pattern: string, opt?: SearchOptions): RegExp {
  if (typeof pattern !== "string") {
    throw new Error(`customStateSearch error: pattern is not a string`);
  }

  const source = pattern
    .split("%")
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");

  // s: "%" has to match also new lines in multiline values
  return new RegExp(`^${source}$`, opt?.caseSensitive ? "s" : "is");
}

/**
 * Normalises key of the contract ("a/b", ["a", "b"], undefined) to list of segments: ["a", "b"]
 */
export function keyToPath(key?: StateKey): string[] {
  if (key === undefined || key === null) {
    return [];
  }

  if (typeof key !== "string" && !Array.isArray(key)) {
    throw new Error(`customStateSearch error: key is not a string nor an array`);
  }

  const str = typeof key === "string" ? key : key.join("/");

  return str.split("/").filter(Boolean);
}

const isObject = (value: any): boolean => typeof value === "object" && value !== null;

// string, number and boolean are searchable as text
const isPrimitive = (value: any): boolean => ["string", "number", "boolean"].includes(typeof value);

/**
 * Visits every node below the given one (the given node itself is not visited), any depth.
 */
function walk(node: any, path: string[], visit: (key: string, value: any, path: string[]) => void): void {
  if (isObject(node)) {
    for (const [key, value] of Object.entries(node)) {
      const childPath = [...path, key];

      visit(key, value, childPath);

      walk(value, childPath, visit);
    }
  }
}

/**
 * Paths of all nodes (any depth) whose key name matches the pattern.
 * prefix - path the tree was taken from, prepended to every returned path.
 */
export function searchTreeByKey(tree: any, pattern: string, opt?: SearchOptions, prefix: string[] = []): string[] {
  const reg = likeToRegExp(pattern, opt);

  const found: string[] = [];

  walk(tree, prefix, (key, _value, path) => {
    if (reg.test(key)) {
      found.push(path.join("/"));
    }
  });

  return found;
}

/**
 * Paths of all primitive values (string, number, boolean - compared as text, any depth) matching the pattern.
 * Returned path points to the value itself, not to its parent.
 */
export function searchTreeByValue(tree: any, pattern: string, opt?: SearchOptions, prefix: string[] = []): string[] {
  const reg = likeToRegExp(pattern, opt);

  const found: string[] = [];

  walk(tree, prefix, (_key, value, path) => {
    if (isPrimitive(value) && reg.test(String(value))) {
      found.push(path.join("/"));
    }
  });

  return found;
}

/**
 * Paths of all objects (any depth, the tree itself included) having direct primitive field `field`
 * with value matching the pattern. Returned path points to the object owning the field.
 */
export function searchTreeObjects(
  tree: any,
  field: string,
  pattern: string,
  opt?: SearchOptions,
  prefix: string[] = []
): string[] {
  if (typeof field !== "string" || !field) {
    throw new Error(`customStateSearch error: field is not a non empty string`);
  }

  const reg = likeToRegExp(pattern, opt);

  const found: string[] = [];

  const check = (node: any, path: string[]) => {
    if (isObject(node) && Object.hasOwn(node, field) && isPrimitive(node[field]) && reg.test(String(node[field]))) {
      found.push(path.join("/"));
    }
  };

  check(tree, prefix);

  walk(tree, prefix, (_key, value, path) => check(value, path));

  return found;
}

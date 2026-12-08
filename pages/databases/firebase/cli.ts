/**
~/Workspace/SPECIAL_web/SPECIAL_web szdz √ NODE_OPTIONS= node --env-file .env pages/databases/firebase/cli.ts
{
  current: 'eagereuler@gmail,com',
  models: [ 'Gemini 3.8 Flash', 'Claude Sonnet 4.6 (Thinking)' ],
  renewalHours: 168
}
~/Workspace/SPECIAL_web/SPECIAL_web szdz √
 */

/**
 * Command line access to the "custom state" - all methods of THE INTERFACE (pages/customState/interface.ts):
 * get, set, push, del, fetchMultiple, searchByKey, searchByValue, searchObjects, list, count
 * + getroot (firebase only extra: prints the absolute path in the database).
 *
 * Thin dispatcher over pages/cliCustomState.ts (node port of the interface) - no storage logic here.
 * Full documentation with examples: cli.md next to this file.
 *
 *   node cli.ts [method] [key]        method defaults to "get", no key = root of the section
 *
 * Everything else comes as json on stdin: { section, key, data, keys, field, pattern, opt }
 * Section: FB_SECTION env var or "section" in stdin json (stdin wins).
 *
 *   FB_SECTION=my_section node --env-file .env cli.ts get todos
 *   echo '{ "text": "Buy bread" }' | FB_SECTION=my_section node --env-file .env cli.ts push todos
 *   echo '{ "opt": { "limit": 2, "reverse": true } }' | FB_SECTION=my_section node --env-file .env cli.ts list todos
 *   echo '{ "field": "text", "pattern": "%bread%" }' | FB_SECTION=my_section node --env-file .env cli.ts searchObjects todos
 *   echo '{ "keys": ["todos/a", "todos/b"] }' | FB_SECTION=my_section node --env-file .env cli.ts fetchMultiple
 *
 * Output: get / fetchMultiple / search* / list / count print json of the result,
 * set / del / getroot print the absolute path, push prints the absolute path of the new child.
 */

import cliCustomState from "../../cliCustomState.ts";

import { keyToPath } from "../../customState/search.ts";

import { sectionRoot } from "./path.ts";

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) {
    return "";
  }
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString("utf8").trim();
}

function parseJsonSafe(str: string): any {
  try {
    return JSON.parse(str);
  } catch (err: any) {
    throw new Error(`Invalid JSON on stdin: ${err.message}`);
  }
}

const args = process.argv.slice(2);
const stdinRaw = await readStdin();
const stdinJson = stdinRaw ? parseJsonSafe(stdinRaw) : undefined;

let method = args[0]?.toLowerCase() || "get";
let key: string | string[] | undefined = args[1];
let section: string | undefined = process.env.FB_SECTION?.trim() || undefined;
let data: any;

// arguments of methods other than set/push (keys, field, pattern, opt) - only from stdin json object
let params: { keys?: any; field?: any; pattern?: any; opt?: any } = {};

// Extract section, key, and data from stdin JSON if present
if (stdinJson !== undefined) {
  if (typeof stdinJson === "object" && stdinJson !== null && !Array.isArray(stdinJson)) {
    params = stdinJson;

    if (stdinJson.section !== undefined) {
      section = String(stdinJson.section).trim() || undefined;
    }
    if (stdinJson.key !== undefined && key === undefined) {
      key = stdinJson.key;
    }
    if (stdinJson.data !== undefined) {
      data = stdinJson.data;
    } else {
      const { section: _s, key: _k, ...rest } = stdinJson;
      if (Object.keys(rest).length > 0 || (stdinJson.section === undefined && stdinJson.key === undefined)) {
        data = stdinJson.section !== undefined || stdinJson.key !== undefined ? rest : stdinJson;
      }
    }
  } else {
    data = stdinJson;
  }
}

// Demand section if not specified via env var or stdin JSON
if (!section) {
  throw new Error('Section is not specified: provide it via FB_SECTION env var or in stdin JSON { "section": "..." }');
}

// Demand data for set and push
if ((method === "set" || method === "push") && data === undefined) {
  throw new Error(`Method "${method}" requires JSON data on stdin`);
}

// Demand pattern for search methods
if (method.startsWith("search") && typeof params.pattern !== "string") {
  throw new Error(`Method "${method}" requires stdin JSON { "pattern": "..." }`);
}

const sectionName: string = section;

const state = await cliCustomState({ section: sectionName });

/**
 * absolute path in firebase - what set / push / del / getroot print.
 * Dots in the key are replaced with commas the same way driverAdmin.ts does it when it talks to firebase.
 */
const absolute = (...rest: string[]) =>
  [sectionRoot(state.userId, sectionName), ...keyToPath(key).map((segment) => segment.replace(/\./g, ",")), ...rest].join(
    "/"
  );

const print = (result: unknown) => console.log(JSON.stringify(result));

try {
  switch (method) {
    case "get": {
      print(await state.get(key));
      break;
    }
    case "set": {
      await state.set({ key, data });
      console.log(absolute());
      break;
    }
    case "push": {
      const newKey = await state.push({ key, data });
      console.log(absolute(newKey));
      break;
    }
    case "del":
    case "delete": {
      await state.del(key);
      console.log(absolute());
      break;
    }
    case "fetchmultiple": {
      print(await state.fetchMultiple(params.keys));
      break;
    }
    case "searchbykey": {
      print(await state.searchByKey(key, params.pattern, params.opt));
      break;
    }
    case "searchbyvalue": {
      print(await state.searchByValue(key, params.pattern, params.opt));
      break;
    }
    case "searchobjects": {
      print(await state.searchObjects(key, params.field, params.pattern, params.opt));
      break;
    }
    case "list": {
      print(await state.list(key, params.opt));
      break;
    }
    case "count": {
      print(await state.count(key));
      break;
    }
    case "getroot":
    case "root": {
      console.log(absolute());
      break;
    }
    default: {
      console.error(
        `Unknown method "${method}". Available methods: get, set, push, del, fetchMultiple, searchByKey, searchByValue, searchObjects, list, count, getroot`
      );
      process.exitCode = 1;
    }
  }
} finally {
  await state.close();
}

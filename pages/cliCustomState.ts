/**
 * Universal "custom state" interface: storage of tree like structure, scoped per user and per section.
 *
 * This file is the PORT of THE INTERFACE for node (cli tools, scripts): plain esm library
 * + one line choosing the implementation (plugin). Twin for react: pages/useCustomState.ts
 * The contract itself (CustomState<S> and all types) lives in pages/customState/interface.ts and is re-exported here.
 *
 * No build needed - executed by node directly (native type stripping), so only erasable typescript here
 * and in everything it imports.
 *
 * Current implementation: pages/databases/firebase/cliFirebase.ts
 * (needs env vars: FB_EMAIL, FB_CLIENT_EMAIL, FB_PRIVATE_KEY, FB_PRIVATE_KEY_ID, FB_PROJECT_ID - see lib.ts there)
 *
 * To change the underlying storage:
 * 1. write function with signature CustomStateCliPlugin
 * 2. assign it to `implementation` below
 *
 * Differences from the react port: no ready / error / signIn / signOut (no interactive session - what is returned
 * is ready to use), instead: userId and close().
 *
 * Example (my-script.ts, run: NODE_OPTIONS= node --env-file .env my-script.ts):
 *
 *   import cliCustomState from "./pages/cliCustomState.ts";
 *
 *   interface MyState {
 *     todos?: Record<string, { text: string; done: boolean }>;
 *   }
 *
 *   const state = await cliCustomState<MyState>({ section: "my_namespace" });
 *
 *   try {
 *     const id = await state.push({ key: "todos", data: { text: "Buy bread", done: false } });
 *
 *     await state.get(["todos", id]);                            // { text: "Buy bread", done: false }
 *     await state.list("todos", { limit: 20, reverse: true });   // { items: [{ key, value }, ...], next?, prev? }
 *     await state.searchObjects("todos", "text", "%bread%");     // [`todos/${id}`]
 *     await state.count("todos");
 *   } finally {
 *     // without it node process doesn't exit
 *     await state.close();
 *   }
 *
 *   // data of another user (service account can reach everything)
 *   await cliCustomState({ section: "my_namespace", user: "john.doe@gmail.com" });
 *
 * Ready command line tool built on this file: pages/databases/firebase/cli.ts (docs: cli.md next to it)
 * Docs: pages/CUSTOM_STATE_CLI.md (usage), pages/CUSTOM_STATE_DESIGN.md (how it is built)
 */
import cliFirebase from "./databases/firebase/cliFirebase.ts";

import type { CliCustomState, CliCustomStateOptions, CustomStateCliPlugin } from "./customState/interface.ts";

// everything a script might need to type its code - one import from this file is enough
export type {
  CustomState,
  CliCustomState,
  CliCustomStateOptions,
  CustomStateCliPlugin,
  CustomStateDriver,
  StateKey,
  SearchOptions,
  ListOptions,
  ListItem,
  ListResult,
  StateMutationOptions,
  StateValue,
  StateItem,
  StateFieldName,
} from "./customState/interface.ts";

// the only place which decides what storage is used
const implementation: CustomStateCliPlugin = cliFirebase;

/**
 * S - type of the whole tree stored in the section, every script/service should define and pass its own
 */
export default async function cliCustomState<S = any>(opt: CliCustomStateOptions): Promise<CliCustomState<S>> {
  const { section } = { ...opt };

  if (typeof section !== "string" || !section.trim()) {
    throw new Error(`cliCustomState error: section is not specified`);
  }

  return implementation<S>({ ...opt, section: section.trim() });
}

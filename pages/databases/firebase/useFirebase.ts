/**
 * This script is not what end user should use.
 * The main interface is implemented in pages/useCustomState.ts in this project
 * Use rather pages/useCustomState.ts as instructed in pages/databases/firebase/USAGE.md
 *
 * This is firebase implementation of the contract defined in pages/useCustomState.ts (UseCustomStateReturn).
 * Everything firebase specific (popup with choice of google account, tokens in localStorage,
 * re-authentication on failure, database paths) has to stay inside this file.
 * Don't return from this hook anything what is not part of UseCustomStateReturn.
 */

import { useEffect, useState } from "react";

import type {
  UseCustomStateOptions,
  UseCustomStateReturn,
  StateMutationOptions,
  StateKey,
  SearchOptions,
  ListOptions,
  ListItem,
  ListResult,
} from "../../useCustomState.ts";

import { keyToPath, searchTreeByKey, searchTreeByValue, searchTreeObjects } from "../../customStateSearch.ts";

// @ts-ignore
import log from "inspc";

// @ts-ignore
import se from "nlab/serializeError";

const th = (msg: string) => new Error(`useFirebase hook error: ${msg}`);

const fix = `
useEffect(() => {

  if (id) {

    // initialise everything here
    refreshList();
  }

}, [id]);            
`;

function decodeJwtPayload(token: string | null | undefined): any {
  if (typeof token === "string" && token.trim()) {
    const segments = token.split(".");

    // console.log("expirationData segments", segments);

    if (segments.length === 3) {
      let json: any;

      try {
        json = JSON.parse(atob(segments[1]));
      } catch (e) {
        console.log("expirationData expirationData decoding json error: ", e);
      }

      if (json) {
        json._exp = new Date(json.exp * 1000);

        json._minutes_left = parseInt(String((json.exp - new Date().getTime() / 1000) / 60), 10);

        return json;
      }
    }
  }
}

function logCurrentToken(comment = "", token?: string | null) {
  if (!token) {
    token = localStorage.getItem("idToken");
  }

  console.log("localStorage jwt 'idToken' payload", comment, JSON.stringify(decodeJwtPayload(token), null, 4));
}

let autoTryToReAuthenticate = true;

declare global {
  interface Window {
    firebaseCoreEntry?: () => Promise<any>;
    __refresh?: () => Promise<void>;
    expirationData?: () => any;
  }
}

const getFirebaseCoreEntry = () => {
  if (typeof window.firebaseCoreEntry !== "function") {
    throw new ReferenceError("firebaseCoreEntry is not defined");
  }
  return window.firebaseCoreEntry();
};

/**
 * to see how to use this hook look for firebase.entry.jsx
 *
 * Read more about API: https://firebase.google.com/docs/reference/js
 */
export default function useFirebase<S = any>({ section }: UseCustomStateOptions): UseCustomStateReturn<S> {
  const [error, setError] = useState<any>(false);

  /**
   * email with dots replaced by commas (firebase keys can't have dots) - data is stored under users/<user>/<section>.
   * Defined only when authenticated, so it also drives the `ready` flag. Exposed as `userId`.
   */
  const [user, setUser] = useState<string | undefined>();

  // email of authenticated user as it is, exposed as `username`
  const [username, setUsername] = useState<string | undefined>();

  async function reCreateSession(): Promise<void> {
    try {
      const {
        auth: { getAuth, signInWithPopup, GoogleAuthProvider, signInWithCredential, signOut, getIdToken },
      } = await getFirebaseCoreEntry();

      const auth = getAuth();

      // auth.settings.appVerificationDisabledForTesting = true;
      // auth.settings.sessionDuration = 15; // 15 seconds

      const provider = new GoogleAuthProvider();

      // make security rules for database like this
      // {
      //   "rules": {
      //     "users": {
      //       "$email": {
      //         ".read": true,
      //         ".write": "$email === auth.token.email.replace('.', ',')",
      //       }
      //     }
      //   }
      // }

      // {
      //   "rules": {
      //     "users": {
      //       "$email": {
      //         ".read": "$email === auth.token.email.replace('.', ',')",
      //           ".write": "$email === auth.token.email.replace('.', ',')",
      //       }
      //     }
      //   }
      // }

      let idToken = localStorage.getItem("idToken");

      let accessToken = localStorage.getItem("accessToken");

      async function set() {
        try {
          setError(false);

          const processedUser = auth.currentUser.email.replace(/\./g, ",");

          console.log("current user", auth.currentUser, "processedUser: ", processedUser);

          setUsername(auth.currentUser.email);

          setUser(processedUser);

          if (idToken) {
            logCurrentToken("current");

            window.__refresh = async () => {
              // const idToken = localStorage.getItem("idToken");

              // console.log("expirationData token", token);

              // if (typeof token === "string" && token.trim()) {
              //   const segments = token.split(".");
              //
              //   console.log("expirationData segments", segments);
              //
              //   if (segments.length === 3) {
              //     let json;
              //
              //     try {
              //       json = JSON.parse(atob(segments[1]));
              //     } catch (e) {
              //       console.log("expirationData expirationData decoding json error: ", e);
              //     }
              //
              //     if (json) {
              //       json._exp = new Date(json.exp * 1000);
              //
              //       json._minutes_left = parseInt((json.exp - new Date().getTime() / 1000) / 60, 10);
              //
              //       return json;
              //     }
              //   }
              // }
              //
              // console.log("expirationData", "no data");

              const token = await getIdToken(auth.currentUser, true);

              logCurrentToken("before");

              localStorage.setItem("idToken", token);

              logCurrentToken("after");
            };
          }
        } catch (e: any) {
          e.customMessage = ">>>>>>>>>>Origin: set() method<<<<<<<<<<<<";

          throw e;
        }
      }

      log.dump({
        firebase_first: auth.currentUser,
      });

      if (!auth.currentUser && idToken && accessToken) {
        try {
          log("firebase_try: signInWithCredential");

          const credential = await GoogleAuthProvider.credential(idToken, accessToken);

          log.dump({
            firebase_credential: credential,
          });

          const result = await signInWithCredential(auth, credential); // https://firebase.google.com/docs/auth/web/account-linking#web-version-9_5

          log.dump({
            firebase_mode: "signInWithCredential",
            user: result.user,
          });
        } catch (e: any) {
          log("firebase_catch: signInWithCredential", se(e));

          setError({
            error: {
              mode: "signInWithCredential -> signOut()",
              e: se(e),
              user: auth.currentUser,
              truthy: !!auth.currentUser,
            },
          });

          await signOut(auth); // https://firebase.google.com/docs/auth/web/google-signin#web-version-9_10
        }
      }

      log.dump({
        "auth.currentUser, before second method": auth.currentUser,
      });

      if (auth.currentUser) {
        log("firebase_signInWithCredential success, trigger set()");
      } else {
        log("try: signInWithPopup");

        const result = await signInWithPopup(auth, provider); // https://firebase.google.com/docs/auth/web/google-signin#web-version-8_4

        const credential = GoogleAuthProvider.credentialFromResult(result);

        idToken = credential.idToken;

        accessToken = credential.accessToken;

        var user = result.user;

        log.dump({
          mode: "signInWithPopup",
          idToken,
          accessToken,
          user,
          result,
        });

        if (idToken) {
          localStorage.setItem("idToken", idToken);
        }

        if (accessToken) {
          localStorage.setItem("accessToken", accessToken);
        }
      }

      await set();
    } catch (e: any) {
      log("catch: signInWithPopup", se(e));

      setError({
        error: {
          mode: "signInWithPopup",
          e: se(e),
        },
      });
    }
  }

  useEffect(() => {
    reCreateSession();
  }, []);

  /**
   * get/set/push are deliberately loosely typed (any) here - precise types by key (generic S)
   * are provided by UseCustomStateReturn<S> in pages/useCustomState.ts, firebase doesn't care about the shape.
   */
  async function set(opt?: StateMutationOptions): Promise<void> {
    let { data = {}, key } = { ...opt };

    let internalkey: string | undefined;

    try {
      const {
        firebaseApp,
        database: { getDatabase, ref, set: fbset },
      } = await getFirebaseCoreEntry();

      if (typeof section !== "string" || !section.trim()) {
        throw th(`set: section is not specified`);
      }

      let processedKey = key;
      if (Array.isArray(processedKey)) {
        processedKey = processedKey.join("/");
      }

      // https://firebase.google.com/docs/reference/security/database#replacesubstring_replacement
      internalkey = `users/${user}/${section}`;

      if (typeof processedKey === "string") {
        internalkey += "/" + processedKey;
      }

      const db = getDatabase(firebaseApp);

      const dbRef = ref(db, internalkey);

      /**
       * https://firebase.google.com/docs/database/web/read-and-write#web-version-9_5
       */
      await fbset(dbRef, data);

      log.dump({
        set: {
          key,
          internalkey,
          data,
          // 'firebase.auth()': firebase.auth()
        },
      });

      autoTryToReAuthenticate = true;
    } catch (e: any) {
      log.dump({
        "set() error:": {
          error: se(e),
          key,
          internalkey,
          data,
          fix,
        },
      });

      setUser(undefined);

      if (autoTryToReAuthenticate) {
        autoTryToReAuthenticate = false;

        await reCreateSession();

        console.log("bf");

        await new Promise((res) => setTimeout(res, 1000, undefined));

        console.log("af");

        return await set(opt);
      }

      throw e;
    }
  }

  /**
   * Returns only generated key of the new child (not full firebase path) - full path is firebase specific
   * and must not leak through the universal interface.
   */
  async function push(opt?: StateMutationOptions): Promise<string> {
    console.log("push...", JSON.stringify(opt));

    let { data = {}, key } = { ...opt };

    let internalkey: string | undefined;

    try {
      const {
        firebaseApp,
        database: { getDatabase, ref, push: fbpush, child, update },
      } = await getFirebaseCoreEntry();

      if (typeof section !== "string" || !section.trim()) {
        throw th(`push: section is not specified`);
      }

      let processedKey = key;
      if (Array.isArray(processedKey)) {
        processedKey = processedKey.join("/");
      }

      // https://firebase.google.com/docs/reference/security/database#replacesubstring_replacement
      internalkey = `users/${user}/${section}`;

      if (typeof processedKey === "string") {
        internalkey += "/" + processedKey;
      }
      const db = getDatabase(firebaseApp);

      const dbRef = ref(db, internalkey);

      const newPostKey = fbpush(child(dbRef, internalkey)).key;

      await update(dbRef, {
        [newPostKey]: data,
      });

      const newid = `${internalkey}/${newPostKey}`;

      log.dump({
        push: {
          key,
          newid,
          internalkey,
          data,
          // 'firebase.auth()': firebase.auth()
        },
      });

      autoTryToReAuthenticate = true;

      return newPostKey;
    } catch (e: any) {
      log.dump({
        "push() error:": {
          error: se(e),
          key,
          internalkey,
          data,
          fix,
        },
      });

      setUser(undefined);

      if (autoTryToReAuthenticate) {
        autoTryToReAuthenticate = false;

        console.log("bf");

        await new Promise((res) => setTimeout(res, 1000, undefined));

        console.log("af");

        await reCreateSession();

        return await push(opt);
      }

      throw e;
    }
  }

  async function get(key?: StateKey): Promise<any> {
    let internalkey: string | undefined;

    try {
      const {
        firebaseApp,
        database: { getDatabase, ref, onValue },
      } = await getFirebaseCoreEntry();

      if (typeof section !== "string" || !section.trim()) {
        throw th(`get: section is not specified`);
      }

      let processedKey = key;
      if (Array.isArray(processedKey)) {
        processedKey = processedKey.join("/");
      }

      // https://firebase.google.com/docs/reference/security/database#replacesubstring_replacement
      internalkey = `users/${user}/${section}`;

      if (typeof processedKey === "string") {
        internalkey += "/" + processedKey;
      }
      // https://firebase.google.com/docs/database/web/read-and-write#read_data_once_with_an_observer
      const db = getDatabase(firebaseApp);

      const dbRef = ref(db, internalkey);

      const snapshot: any = await new Promise((res) => {
        // https://firebase.google.com/docs/database/web/read-and-write#web-version-9_4

        try {
          onValue(
            dbRef,
            (snapshot: any) => {
              res(snapshot);
            },
            {
              onlyOnce: true,
            }
          );
        } catch (e: any) {
          log.dump({
            "get() onValue error:": {
              error: se(e),
              key,
              internalkey,
              fix,
            },
          });
        }
      });

      const data = await snapshot.val();

      log.dump({
        useFirebase_get: data,
        internalkey,
      });

      autoTryToReAuthenticate = true;

      return data;
    } catch (e: any) {
      log.dump({
        "get() error:": {
          error: se(e),
          key,
          internalkey,
          fix,
        },
      });

      setUser(undefined);

      if (autoTryToReAuthenticate) {
        autoTryToReAuthenticate = false;

        await reCreateSession();

        return await get(key);
      }

      throw e;
    }
  }

  async function del(key?: StateKey): Promise<void> {
    let internalkey: string | undefined;

    try {
      const {
        firebaseApp,
        database: { getDatabase, ref, remove },
      } = await getFirebaseCoreEntry();

      if (typeof section !== "string" || !section.trim()) {
        throw th(`del: section is not specified`);
      }

      let processedKey = key;
      if (Array.isArray(processedKey)) {
        processedKey = processedKey.join("/");
      }

      // https://firebase.google.com/docs/reference/security/database#replacesubstring_replacement
      internalkey = `users/${user}/${section}`;

      if (typeof processedKey === "string") {
        internalkey += "/" + processedKey;
      }
      const db = getDatabase(firebaseApp);

      const dbRef = ref(db, internalkey);

      await remove(dbRef);

      log.dump({
        firebase_del: internalkey,
      });

      autoTryToReAuthenticate = true;
    } catch (e: any) {
      log.dump({
        "del() error: ": {
          error: se(e),
          key,
          internalkey,
          fix,
        },
      });

      setUser(undefined);

      if (autoTryToReAuthenticate) {
        autoTryToReAuthenticate = false;

        await reCreateSession();

        return await del(key);
      }

      throw e;
    }
  }

  /**
   * Many keys in one call: realtime database has no "multi get", so it is one get() per key, all in parallel.
   * Values come back in the same order as keys, null where nothing is there.
   */
  async function fetchMultiple(keys: readonly StateKey[]): Promise<any> {
    if (!Array.isArray(keys)) {
      throw th(`fetchMultiple: keys is not an array`);
    }

    return Promise.all(keys.map((key) => get(key)));
  }

  /**
   * Search methods of the contract.
   * Realtime database can't search by substring nor case insensitive on the server side (only exact / range / prefix
   * on direct children), so the whole subtree is downloaded with get() (re-authentication included there)
   * and filtered in the browser by storage agnostic helpers from pages/customStateSearch.ts.
   * Returned paths are relative to the section - never the internal users/<user>/<section> path.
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
   * Cursor pagination over direct children of the key (contract: list() in pages/useCustomState.ts).
   *
   * Realtime database orders by key natively in the same order the contract requires
   * (integer-looking keys first, numerically, then the rest as text), so only the page is downloaded:
   *
   *   direction of travel ("ascending" below) = reverse === Boolean(before)
   *     ascending:  orderByKey + startAfter(cursor) + limitToFirst(limit + 1)
   *     descending: orderByKey + endBefore(cursor)  + limitToLast(limit + 1)
   *
   * One extra item is fetched to know whether there is more in the direction of travel.
   * In the opposite direction there is more when we came with a cursor (we came from there).
   * Items going back (before) are fetched moving away from the cursor and flipped to the order of the list.
   *
   * Edge: cursor pointing behind the last existing child (children removed meanwhile) -> { items: [] }, no cursors.
   */
  async function list(key?: StateKey, opt?: ListOptions): Promise<ListResult> {
    const { limit, after, before, reverse = false } = { ...opt };

    // mistakes of the caller - thrown before the try, they shouldn't trigger re-authentication
    if (after !== undefined && before !== undefined) {
      throw th(`list: "after" and "before" can't be used together`);
    }

    if (limit !== undefined && !(Number.isInteger(limit) && limit > 0)) {
      throw th(`list: limit has to be a positive integer, given: ${limit}`);
    }

    let internalkey: string | undefined;

    try {
      const {
        firebaseApp,
        database: { getDatabase, ref, onValue, query, orderByKey, limitToFirst, limitToLast, startAfter, endBefore },
      } = await getFirebaseCoreEntry();

      if (typeof section !== "string" || !section.trim()) {
        throw th(`list: section is not specified`);
      }

      const path = keyToPath(key);

      // https://firebase.google.com/docs/reference/security/database#replacesubstring_replacement
      internalkey = [`users/${user}/${section}`, ...path].join("/");

      const cursor = after ?? before;

      const ascending = reverse === Boolean(before);

      const constraints = [orderByKey()];

      if (cursor !== undefined) {
        constraints.push(ascending ? startAfter(cursor) : endBefore(cursor));
      }

      if (limit !== undefined) {
        constraints.push(ascending ? limitToFirst(limit + 1) : limitToLast(limit + 1));
      }

      const db = getDatabase(firebaseApp);

      const q = query(ref(db, internalkey), ...constraints);

      const snapshot: any = await new Promise((res, rej) => {
        try {
          onValue(q, (s: any) => res(s), (e: any) => rej(e), { onlyOnce: true });
        } catch (e) {
          rej(e);
        }
      });

      // snapshot.forEach() keeps the order of the query (ascending by key), snapshot.val() wouldn't
      const raw: ListItem[] = [];

      snapshot.forEach((child: any) => {
        raw.push({ key: child.key, value: child.val() });
      });

      // order of travel: moving away from the cursor
      const travel = ascending ? raw : raw.reverse();

      const hasMore = limit !== undefined && travel.length > limit;

      const page = hasMore ? travel.slice(0, limit) : travel;

      const first = (items: ListItem[]) => items[0]?.key;

      const last = (items: ListItem[]) => items[items.length - 1]?.key;

      let result: ListResult;

      if (before === undefined) {
        // forward: travel order is the order of the list
        result = {
          items: page,
          next: hasMore ? last(page) : undefined,
          prev: cursor === undefined ? undefined : first(page),
        };
      } else {
        // backward: fetched moving away from the cursor, flip to the order of the list
        const items = page.reverse();

        result = {
          items,
          next: last(items),
          prev: hasMore ? first(items) : undefined,
        };
      }

      log.dump({
        firebase_list: { key, opt, internalkey, count: result.items.length, next: result.next, prev: result.prev },
      });

      autoTryToReAuthenticate = true;

      return result;
    } catch (e: any) {
      log.dump({
        "list() error:": {
          error: se(e),
          key,
          opt,
          internalkey,
          fix,
        },
      });

      setUser(undefined);

      if (autoTryToReAuthenticate) {
        autoTryToReAuthenticate = false;

        await reCreateSession();

        return await list(key, opt);
      }

      throw e;
    }
  }

  /**
   * Realtime database has no "count" query, so the node is downloaded with get() (re-authentication included there)
   * and its children counted in the browser. Collections with numeric keys come back as arrays with null holes -
   * those holes are not children. Primitive / nothing under the key -> 0.
   * If it ever gets slow for big nodes: REST api with ?shallow=true returns only the keys - can be swapped in here
   * without touching the contract.
   */
  async function count(key?: StateKey): Promise<number> {
    const data = await get(key);

    if (typeof data === "object" && data !== null) {
      return Object.values(data).filter((value) => value !== null && value !== undefined).length;
    }

    return 0;
  }

  const expirationData = () => {
    // https://firebase.google.com/docs/auth/admin/manage-cookies
    // api v9 https://firebase.google.com/docs/reference/js/auth.md#getidtoken
    // https://firebase.google.com/docs/reference/js/v8/firebase.User#getidtoken
    // https://firebase.google.com/docs/reference/js/auth.user.md#usergetidtoken
    const token = localStorage.getItem("idToken");

    const payload = decodeJwtPayload(token);

    if (payload) {
      return payload;
    }

    console.log("expirationData", "no data");
  };

  // debugging helper available only from the browser console - deliberately not part of the returned interface
  window.expirationData = expirationData;

  // only what is defined in UseCustomStateReturn (pages/useCustomState.ts)
  return {
    ready: Boolean(user),
    error,
    username,
    userId: user,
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
    signIn: reCreateSession,
    signOut: async function (): Promise<void> {
      log("destroy session");

      const {
        auth: { getAuth, signOut },
      } = await getFirebaseCoreEntry();

      const auth = getAuth();

      await signOut(auth);

      log("destroy idToken in localstorage");

      localStorage.removeItem("idToken");
      localStorage.removeItem("accessToken");

      // flips ready to false
      setUser(undefined);
      setUsername(undefined);
    },
  };
}

/**
 * CustomStateDriver (pages/customState/interface.ts) for firebase realtime database in node (firebase-admin sdk).
 *
 * Only the 5 raw primitives - creation of the app / credentials is in lib.ts, composition in cliFirebase.ts,
 * everything built on top of the primitives is in pages/customState/createCustomState.ts.
 * Twin for the browser: driverWeb.ts
 *
 * Legacy kept from the old lib.ts: dots in the path are replaced with commas (firebase keys can't have dots),
 * so `get settings/v1.2` works on "settings/v1,2". The browser driver doesn't do it (firebase throws there).
 * See "Known inconsistencies / open decisions" in pages/CUSTOM_STATE_DESIGN.md before changing it.
 */
import type { Database, Query } from "firebase-admin/database";

import type { CustomStateDriver, DriverChildrenQuery, ListItem } from "../../customState/interface.ts";

const fix = (path: string): string => path.replace(/\./g, ",");

export default function createFirebaseAdminDriver(db: Database): CustomStateDriver {
  async function read(path: string): Promise<any> {
    const snapshot = await db.ref(fix(path)).get();

    return snapshot.val();
  }

  async function write(path: string, data: any): Promise<void> {
    await db.ref(fix(path)).set(data);
  }

  async function remove(path: string): Promise<void> {
    await db.ref(fix(path)).remove();
  }

  // key is generated on the client (nothing is sent to the server), firebase push ids sort by time of creation
  function newKey(path: string): string {
    const key = db.ref(fix(path)).push().key;

    if (key) {
      return key;
    }

    throw new Error(`firebase admin driver error: can't generate key for path "${path}"`);
  }

  /**
   * Realtime database orders by key natively in the order the contract requires
   * (integer-looking keys first, numerically, then the rest as text), so only the requested children are downloaded:
   *
   *   ascending:  orderByKey + startAfter(cursor) + limitToFirst(limit)
   *   descending: orderByKey + endBefore(cursor)  + limitToLast(limit)   (then flipped: highest key first)
   */
  async function children(path: string, { ascending, cursor, limit }: DriverChildrenQuery): Promise<ListItem[]> {
    let query: Query = db.ref(fix(path)).orderByKey();

    if (cursor !== undefined) {
      query = ascending ? query.startAfter(fix(cursor)) : query.endBefore(fix(cursor));
    }

    if (limit !== undefined) {
      query = ascending ? query.limitToFirst(limit) : query.limitToLast(limit);
    }

    const snapshot = await query.get();

    // snapshot.forEach() keeps the order of the query (ascending by key), snapshot.val() wouldn't
    const raw: ListItem[] = [];

    // block body on purpose: returning truthy value from the callback stops the iteration
    snapshot.forEach((child) => {
      raw.push({ key: String(child.key), value: child.val() });
    });

    return ascending ? raw : raw.reverse();
  }

  return { read, write, remove, newKey, children };
}

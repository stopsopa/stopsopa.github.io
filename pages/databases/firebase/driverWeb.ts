/**
 * CustomStateDriver (pages/customState/interface.ts) for firebase realtime database in the browser (firebase web sdk).
 *
 * Only the 5 raw primitives - no authentication, no users / sections, no retry. Those are in useFirebase.ts,
 * everything built on top of the primitives is in pages/customState/createCustomState.ts.
 * Twin for node: driverAdmin.ts
 *
 * getCore - function returning (promise of) what window.firebaseCoreEntry() returns:
 * { firebaseApp, database: { getDatabase, ref, set, ... } }. Passed in, so this file doesn't touch `window`.
 *
 * Read more about API: https://firebase.google.com/docs/reference/js
 */
import type { CustomStateDriver, DriverChildrenQuery, ListItem } from "../../customState/interface.ts";

export default function createFirebaseWebDriver(getCore: () => Promise<any>): CustomStateDriver {
  // https://firebase.google.com/docs/database/web/read-and-write#read_data_once_with_an_observer
  const once = (onValue: any, target: any): Promise<any> =>
    new Promise((res, rej) => {
      try {
        onValue(
          target,
          (snapshot: any) => res(snapshot),
          (e: any) => rej(e),
          { onlyOnce: true }
        );
      } catch (e) {
        rej(e);
      }
    });

  async function read(path: string): Promise<any> {
    const {
      firebaseApp,
      database: { getDatabase, ref, onValue },
    } = await getCore();

    const snapshot = await once(onValue, ref(getDatabase(firebaseApp), path));

    return snapshot.val();
  }

  async function write(path: string, data: any): Promise<void> {
    const {
      firebaseApp,
      database: { getDatabase, ref, set },
    } = await getCore();

    // https://firebase.google.com/docs/database/web/read-and-write#web-version-9_5
    await set(ref(getDatabase(firebaseApp), path), data);
  }

  async function remove(path: string): Promise<void> {
    const {
      firebaseApp,
      database: { getDatabase, ref, remove: fbremove },
    } = await getCore();

    await fbremove(ref(getDatabase(firebaseApp), path));
  }

  // key is generated on the client (nothing is sent to the server), firebase push ids sort by time of creation
  async function newKey(path: string): Promise<string> {
    const {
      firebaseApp,
      database: { getDatabase, ref, push },
    } = await getCore();

    return push(ref(getDatabase(firebaseApp), path)).key;
  }

  /**
   * Realtime database orders by key natively in the order the contract requires
   * (integer-looking keys first, numerically, then the rest as text), so only the requested children are downloaded:
   *
   *   ascending:  orderByKey + startAfter(cursor) + limitToFirst(limit)
   *   descending: orderByKey + endBefore(cursor)  + limitToLast(limit)   (then flipped: highest key first)
   */
  async function children(path: string, { ascending, cursor, limit }: DriverChildrenQuery): Promise<ListItem[]> {
    const {
      firebaseApp,
      database: { getDatabase, ref, onValue, query, orderByKey, limitToFirst, limitToLast, startAfter, endBefore },
    } = await getCore();

    const constraints = [orderByKey()];

    if (cursor !== undefined) {
      constraints.push(ascending ? startAfter(cursor) : endBefore(cursor));
    }

    if (limit !== undefined) {
      constraints.push(ascending ? limitToFirst(limit) : limitToLast(limit));
    }

    const snapshot = await once(onValue, query(ref(getDatabase(firebaseApp), path), ...constraints));

    // snapshot.forEach() keeps the order of the query (ascending by key), snapshot.val() wouldn't
    const raw: ListItem[] = [];

    snapshot.forEach((child: any) => {
      raw.push({ key: child.key, value: child.val() });
    });

    return ascending ? raw : raw.reverse();
  }

  return { read, write, remove, newKey, children };
}

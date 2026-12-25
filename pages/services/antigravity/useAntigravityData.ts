/**
 * Antigravity tracker - all data of the page: session, loading, refreshing and every write to the database.
 *
 * Purpose: components never touch the storage. They call the actions returned from here, which write to the database,
 * update the local state after a successful write and report errors.
 *
 * Every action resolves (never throws):
 *   true / false            - written / failed (the error is already reported)
 *   "saved" / "exists" / "failed" - actions which need a free email (add, edit)
 *
 * All writes of an account go through patchAccount(), of settings through attempt() + set().
 */
import { useEffect, useRef, useState } from "react";
import useCustomState from "../../useCustomState.ts";
import {
  DEFAULT_SETTINGS,
  HOUR_MS,
  SECTION,
  clampPercent,
  encodeEmailKey,
  encodeModelKey,
  normalizeSettings,
} from "./antigravity.lib.ts";
import type {
  AccountUsage,
  Accounts,
  AntigravityDatabaseData,
  AntigravitySettings,
  ModelUsageData,
} from "./antigravity.lib.ts";

export type SaveResult = "saved" | "exists" | "failed";

export default function useAntigravityData(reportError: (message: string, err?: unknown) => void) {
  const {
    ready,
    username,
    userId,
    error,
    get,
    set: storageSet,
    del: storageDel,
    signIn,
    signOut,
  } = useCustomState<AntigravityDatabaseData>({
    section: SECTION,
  });

  const [settings, setSettings] = useState<AntigravitySettings>(DEFAULT_SETTINGS);
  const [accounts, setAccounts] = useState<Accounts>({});
  const [isRefreshing, setIsRefreshing] = useState(false);

  /*
   * Bookkeeping for refresh:
   * - writeVersionRef changes when a write starts and when it ends, activeWritesRef = writes running right now.
   *   With both refresh knows that its response might be older than what is on the screen
   * - loadInFlightRef: the running request, shared by all callers
   * - sessionRef: changes on sign in / sign out
   */
  const writeVersionRef = useRef(0);
  const activeWritesRef = useRef(0);
  const loadInFlightRef = useRef<Promise<void> | null>(null);
  const sessionRef = useRef(0);

  async function trackWrite(write: () => Promise<void>) {
    writeVersionRef.current += 1;
    activeWritesRef.current += 1;
    try {
      await write();
    } finally {
      activeWritesRef.current -= 1;
      writeVersionRef.current += 1;
    }
  }

  // every write has to go through these two, never through storageSet / storageDel directly
  const set: typeof storageSet = (opt) => trackWrite(() => storageSet(opt));
  const del: typeof storageDel = (key) => trackWrite(() => storageDel(key));

  /**
   * Refreshes settings and list from Firebase Realtime Database
   */
  async function fetchAndApplyData() {
    const session = sessionRef.current;
    try {
      /*
       * Response is dropped when any write started, finished or was still running during the request: it might not
       * contain that write and would bring the old value back on the screen. Then try again, but not forever -
       * after the last attempt local state stays as it is until the next refresh.
       */
      let data: AntigravityDatabaseData | null = null;
      let isFresh = false;
      for (let attempt = 0; attempt < 3 && !isFresh; attempt += 1) {
        const version = writeVersionRef.current;
        // no key = whole section, type AntigravityDatabaseData | null comes from useCustomState<AntigravityDatabaseData>
        data = await get([]);
        // signed out in the meantime
        if (session !== sessionRef.current) {
          return;
        }
        isFresh = activeWritesRef.current === 0 && version === writeVersionRef.current;
      }
      if (!isFresh) {
        return;
      }

      if (data?.settings) {
        setSettings(normalizeSettings(data.settings));
      }
      // no list = no accounts (also when nothing at all is stored in the section)
      setAccounts(data?.list || {});
    } catch (err) {
      if (session === sessionRef.current) {
        reportError("Failed to load Antigravity data from Firebase", err);
      }
    }
  }

  /**
   * The only entry point to refresh data. Calls made while a request is running share that request.
   * dim: true - grey out and block the table for that time (first load, "Refresh" button),
   * without it the refresh is silent (focus of the page).
   */
  async function refresh({ dim = false }: { dim?: boolean } = {}) {
    // focus / visibilitychange fire also before sign in and after sign out - state methods throw then
    if (!ready) {
      return;
    }

    if (dim) {
      setIsRefreshing(true);
    }

    if (!loadInFlightRef.current) {
      const request = fetchAndApplyData().finally(() => {
        if (loadInFlightRef.current === request) {
          loadInFlightRef.current = null;
        }
      });
      loadInFlightRef.current = request;
    }
    await loadInFlightRef.current;

    if (dim) {
      setTimeout(() => {
        setIsRefreshing(false);
      }, 300);
    }
  }

  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  // Ready gate: initialize data when authenticated user is present
  useEffect(() => {
    // new session: request started in the previous one must not be shared nor applied
    sessionRef.current += 1;
    loadInFlightRef.current = null;
    if (ready) {
      refreshRef.current({ dim: true });
    }
  }, [ready]);

  // Always refresh data when page gains focus / visibility
  useEffect(() => {
    function handleFocus() {
      setTimeout(() => {
        refreshRef.current();
      }, 100);
    }

    function handleVisibilityChange() {
      if (!document.hidden) {
        handleFocus();
      }
    }

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  // ─── writes ────────────────────────────────────────────────────────────────

  /**
   * Runs a write (+ update of the local state after it). Error is reported, never thrown.
   */
  async function attempt(errorMessage: string, write: () => Promise<void>): Promise<boolean> {
    try {
      await write();
      return true;
    } catch (err) {
      reportError(errorMessage, err);
      return false;
    }
  }

  /**
   * The only place writing changes of an existing account: changed fields on top of the account from the local state.
   * Writes the whole account (item A1 in FIXED_PARKED.md) - to write only the changed field, change it here.
   */
  function patchAccount(encodedEmail: string, patch: Partial<AccountUsage>, errorMessage: string): Promise<boolean> {
    const updated: AccountUsage = { ...accounts[encodedEmail], ...patch };
    return attempt(errorMessage, async () => {
      await set({ key: ["list", encodedEmail], data: updated });
      setAccounts((prev) => ({ ...prev, [encodedEmail]: updated }));
    });
  }

  function patchModel(encodedEmail: string, modelName: string, data: ModelUsageData, errorMessage: string) {
    const models = { ...accounts[encodedEmail]?.models, [encodeModelKey(modelName)]: data };
    return patchAccount(encodedEmail, { models }, errorMessage);
  }

  /*
   * Settings are saved field by field (settings/renewalHours, settings/models), never as the whole object.
   * Whole object would carry local copy of 'current' and revert "current account" chosen in another tab / device.
   */

  function saveRenewalHours(renewalHours: number) {
    return attempt("Failed to update renewal hours", async () => {
      await set({ key: ["settings", "renewalHours"], data: renewalHours });
      setSettings((prev) => ({ ...prev, renewalHours }));
    });
  }

  function saveModels(models: string[]) {
    return attempt("Failed to update models", async () => {
      await set({ key: ["settings", "models"], data: models });
      setSettings((prev) => ({ ...prev, models }));
    });
  }

  /**
   * Toggles whether an account is the 'current' active account.
   * If already selected, unselects and clears/removes settings.current.
   */
  function toggleCurrentAccount(encodedEmail: string) {
    if (settings.current === encodedEmail) {
      return attempt("Failed to remove current account", async () => {
        await del(["settings", "current"]);
        setSettings((prev) => {
          const copy = { ...prev };
          delete copy.current;
          return copy;
        });
      });
    } else {
      return attempt("Failed to set current account", async () => {
        await set({ key: ["settings", "current"], data: encodedEmail });
        setSettings((prev) => ({ ...prev, current: encodedEmail }));
      });
    }
  }

  /**
   * Guard for add / rename: writing under a key of an existing account would silently replace it.
   * Local state is checked first, then the database - the account might have been added
   * in another tab / device since the last refresh. When found only in the database
   * the list is reloaded, so the user can see the account the error message is about.
   */
  async function accountExists(encodedEmail: string): Promise<boolean> {
    if (accounts[encodedEmail]) {
      return true;
    }

    const remote = await get(["list", encodedEmail]);
    if (remote === null || remote === undefined) {
      return false;
    }

    refresh();
    return true;
  }

  /**
   * Adds a new Google account to the list
   */
  async function addAccount(email: string): Promise<SaveResult> {
    const encoded = encodeEmailKey(email);
    let exists = false;

    const done = await attempt("Failed to add account", async () => {
      exists = await accountExists(encoded);
      if (!exists) {
        const models: Record<string, ModelUsageData> = {};
        const nowIso = new Date().toISOString();

        settings.models.forEach((model) => {
          models[encodeModelKey(model)] = {
            modelPercentage: 100,
            renewsAt: nowIso,
          };
        });

        await set({ key: ["list", encoded], data: { models } });
        setAccounts((prev) => ({ ...prev, [encoded]: { models } }));
      }
    });

    if (done) {
      return exists ? "exists" : "saved";
    } else {
      return "failed";
    }
  }

  /**
   * Handles editing an account's email identifier and disabled status
   */
  async function editAccount(encodedEmail: string, email: string, disabled: boolean): Promise<SaveResult> {
    const newEncoded = encodeEmailKey(email);

    if (newEncoded === encodedEmail) {
      const saved = await patchAccount(encodedEmail, { disabled }, "Failed to update account");
      return saved ? "saved" : "failed";
    }

    const updated: AccountUsage = { ...accounts[encodedEmail], disabled };
    let exists = false;

    /*
     * Rename = three separate writes, there is no transaction. Order matters:
     * 1. copy to the new key, 2. repoint settings.current, 3. delete the old key.
     * A failure at any step leaves at worst a duplicate, never a lost account
     * or settings.current pointing to a key which doesn't exist.
     */
    const done = await attempt(
      "Failed to rename account - the list was reloaded, check it before trying again",
      async () => {
        exists = await accountExists(newEncoded);
        if (!exists) {
          await set({ key: ["list", newEncoded], data: updated });

          // If this was current account, update settings.current
          if (settings.current === encodedEmail) {
            await set({ key: ["settings", "current"], data: newEncoded });
            setSettings((prev) => ({ ...prev, current: newEncoded }));
          }

          await del(["list", encodedEmail]);

          setAccounts((prev) => {
            const copy = { ...prev };
            delete copy[encodedEmail];
            copy[newEncoded] = updated;
            return copy;
          });
        }
      },
    );

    if (done) {
      return exists ? "exists" : "saved";
    } else {
      // local state might not match the database after a partial rename - show what is really there
      refresh();
      return "failed";
    }
  }

  function disableAccount(encodedEmail: string) {
    return patchAccount(encodedEmail, { disabled: true }, "Failed to disable account");
  }

  /**
   * Removes an account from Firebase and state
   */
  function deleteAccount(encodedEmail: string) {
    return attempt("Failed to delete account", async () => {
      await del(["list", encodedEmail]);
      setAccounts((prev) => {
        const copy = { ...prev };
        delete copy[encodedEmail];
        return copy;
      });
    });
  }

  function saveNote(encodedEmail: string, notes: string) {
    return patchAccount(encodedEmail, { notes }, "Failed to save note");
  }

  /**
   * Saves percentage and time of renewal: that many hours from now
   */
  function saveQuota(encodedEmail: string, modelName: string, percent: number, hoursUntilRenew: number) {
    const renewsAt = new Date(Date.now() + hoursUntilRenew * HOUR_MS).toISOString();
    return patchModel(encodedEmail, modelName, { modelPercentage: percent, renewsAt }, "Failed to update model quota");
  }

  /**
   * Marks a model as expired right now for an account: 0%, renews after settings.renewalHours
   */
  function markModelExpired(encodedEmail: string, modelName: string) {
    const renewsAt = new Date(Date.now() + settings.renewalHours * HOUR_MS).toISOString();
    return patchModel(encodedEmail, modelName, { modelPercentage: 0, renewsAt }, "Failed to mark model expired now");
  }

  /**
   * Directly updates percentage for a model. If quota was in cooldown, updates modelPercentage directly.
   * If the model was in 'renewed' state (renewsAt in the past) when the user starts dragging,
   * automatically set renewsAt to now + settings.renewalHours so it enters cooldown tracking.
   */
  function savePercent(encodedEmail: string, modelName: string, percent: number) {
    const existing = accounts[encodedEmail]?.models?.[encodeModelKey(modelName)];
    const isInCooldown = existing && new Date(existing.renewsAt).getTime() > Date.now();
    const renewsAt = isInCooldown
      ? existing.renewsAt
      : new Date(Date.now() + settings.renewalHours * HOUR_MS).toISOString();
    return patchModel(
      encodedEmail,
      modelName,
      { modelPercentage: clampPercent(percent), renewsAt },
      "Failed to update percentage directly",
    );
  }

  return {
    ready,
    username,
    userId,
    error,
    signIn,
    signOut,
    settings,
    accounts,
    isRefreshing,
    refresh,
    saveRenewalHours,
    saveModels,
    toggleCurrentAccount,
    addAccount,
    editAccount,
    disableAccount,
    deleteAccount,
    saveNote,
    saveQuota,
    markModelExpired,
    savePercent,
  };
}

export type AntigravityData = ReturnType<typeof useAntigravityData>;

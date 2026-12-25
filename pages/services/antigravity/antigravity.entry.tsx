import React, { useState, useEffect } from "react";
import ReactDOM from "react-dom/client";
import useCustomState from "../../useCustomState";
import CustomStateGate from "../../CustomStateGate";
import "../../../lib/popover/popover.css";
import "./antigravity.entry.css";

/**
 * Settings data structure for Antigravity AI tracking
 */
interface AntigravitySettings {
  renewalHours: number;
  models: string[];
  current?: string;
}

/**
 * Single model state per account:
 * modelPercentage: number (0-100)
 * renewsAt: ISO string timestamp / date representation
 */
interface ModelUsageData {
  modelPercentage: number;
  renewsAt: string;
}

/**
 * Single account usage tracking structure
 */
interface AccountUsage {
  models?: Record<string, ModelUsageData>;
  notes?: string;
  disabled?: boolean;
}

/**
 * Firebase Realtime Database schema under section 'antigravity_cli'
 */
interface AntigravityDatabaseData {
  settings?: AntigravitySettings;
  list?: Record<string, AccountUsage>;
}

/**
 * Escapes email address to be safe as a Firebase Realtime Database key.
 * Firebase disallows: '.', '#', '$', '/', '[', ']'
 */
function encodeEmailKey(email: string): string {
  return email.trim().replace(/\./g, ",");
}

/**
 * Decodes email key from Firebase representation back to standard email
 */
function decodeEmailKey(key: string): string {
  return key.replace(/,/g, ".");
}

/**
 * Escapes arbitrary model name string (which can contain '.', '/', '$', etc. like 'Gemini 3.8 Flash')
 * to be safe as a Firebase Realtime Database child key.
 */
function encodeModelKey(modelName: string): string {
  return encodeURIComponent(modelName).replace(/\./g, "%2E");
}

/**
 * Helper to format duration in remaining hours and minutes
 */
function formatTimeLeft(remainingMs: number): string {
  if (remainingMs > 0) {
    const totalMinutes = Math.floor(remainingMs / (1000 * 60));
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return `${hours}h ${minutes}m left`;
  } else {
    return "renewed (100%)";
  }
}

/**
 * Helper to pick progress bar color based on percentage availability
 */
function getProgressColor(percent: number): string {
  if (percent >= 100) {
    return "#10b981"; // green belt
  } else if (percent >= 50) {
    return "#0284c7"; // blue
  } else if (percent >= 20) {
    return "#f59e0b"; // amber
  } else {
    return "#ef4444"; // red
  }
}

// name of the section in the custom state, the data lives under users/<userId>/<SECTION>
const SECTION = "antigravity_cli";

/**
 * Link to the data of this page in the Firebase console, built from env exposed in /public/preprocessed.js.
 * Format: /project/<project id>/database/<database instance>/data/~2Fusers~2F...
 * ("~2F" is "/" - the console encodes the path as an url component with "~" in place of "%").
 * Returns undefined when env is not available - then no link is rendered.
 */
function firebaseConsoleUrl(userId: string | undefined): string | undefined {
  const env = (window as any).process?.env || {};
  const projectId = env.FIREBASE_PROJECT_ID;
  const databaseUrl = env.FIREBASE_DATABASE_URL;
  if (!userId || !projectId || !databaseUrl) {
    return undefined;
  }

  try {
    // instance = first part of the host: https://<instance>.firebaseio.com, https://<instance>.<region>.firebasedatabase.app
    const instance = new URL(databaseUrl).hostname.split(".")[0];
    const path = encodeURIComponent(`/users/${userId}/${SECTION}`).replace(/%/g, "~");
    return `https://console.firebase.google.com/project/${projectId}/database/${instance}/data/${path}`;
  } catch {
    return undefined;
  }
}

/**
 * Main Antigravity AI Usage Tracker Component
 */
export function AntigravityTracker() {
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

  /*
   * Bookkeeping for loadData:
   * - writeVersionRef changes when a write starts and when it ends, activeWritesRef = writes running right now.
   *   With both loadData knows that its response might be older than what is on the screen
   * - loadInFlightRef: the running request, shared by all callers
   * - sessionRef: changes on sign in / sign out
   */
  const writeVersionRef = React.useRef(0);
  const activeWritesRef = React.useRef(0);
  const loadInFlightRef = React.useRef<Promise<void> | null>(null);
  const sessionRef = React.useRef(0);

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

  // every write in this component has to go through these two, never through storageSet / storageDel directly
  const set: typeof storageSet = (opt) => trackWrite(() => storageSet(opt));
  const del: typeof storageDel = (key) => trackWrite(() => storageDel(key));

  const [settings, setSettings] = useState<AntigravitySettings>({
    renewalHours: 24,
    models: ["gemini-2.5-pro", "gemini-2.5-flash", "claude-3-7-sonnet"],
  });

  const [accounts, setAccounts] = useState<Record<string, AccountUsage>>({});
  const [newEmail, setNewEmail] = useState("");
  const [newModelName, setNewModelName] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [currentTime, setCurrentTime] = useState<number>(Date.now());
  const [isRefreshing, setIsRefreshing] = useState(false);

  /*
   * Optimistic local percentage overrides for the progress bar drag interaction.
   * Key format: `${encodedEmail}::${modelName}`.
   * Written immediately on drag; cleared after Firebase write completes.
   */
  const [draftPercents, setDraftPercents] = useState<Record<string, number>>({});

  // Text typed into the renewal hours input and not saved yet (null = nothing typed), see commitRenewalHoursDraft
  const [renewalHoursDraft, setRenewalHoursDraft] = useState<string | null>(null);

  // Text typed into percent number inputs and not saved yet (same key format), see commitPercentInput
  const [percentInputDrafts, setPercentInputDrafts] = useState<Record<string, string>>({});

  /*
   * Number of the last interaction (drag or keyboard) per bar (same key format).
   * A write started by interaction N removes the draft only when N is still the last one -
   * otherwise it would wipe the draft of a newer drag started before the write finished.
   */
  const draftSequence = React.useRef<Record<string, number>>({});

  // Time simulation state
  // Off = the panel is collapsed to a single checkbox. Persisted in localStorage so it survives page reloads
  const [isFakeTimeEnabled, setIsFakeTimeEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem("antigravity_fake_time_enabled") === "true";
    } catch {
      return false;
    }
  });

  function handleFakeTimeEnabledChange(enabled: boolean) {
    setIsFakeTimeEnabled(enabled);
    try {
      localStorage.setItem("antigravity_fake_time_enabled", String(enabled));
    } catch {
      // ignore
    }
  }

  const [fakeTimeOffsetHours, setFakeTimeOffsetHours] = useState<number>(0);

  // Offset is limited here, not in the state: max gets smaller when renewal hours are changed in settings
  const maxOffsetHours = settings.renewalHours * 2;
  const offsetHours = Math.min(fakeTimeOffsetHours, maxOffsetHours);

  // The only "now" used for displaying. Writes use Date.now(), that's why quota can't be edited during simulation
  const effectiveNow = isFakeTimeEnabled ? currentTime + offsetHours * 60 * 60 * 1000 : currentTime;

  // Account Edit Modal state (for editing email, disabled state, or deleting)
  const [editingAccountKey, setEditingAccountKey] = useState<string | null>(null);
  const [editedEmailValue, setEditedEmailValue] = useState<string>("");
  const [editedDisabledValue, setEditedDisabledValue] = useState<boolean>(false);

  // Messages shown in the "add account" form and in the edit modal (duplicate email, failed write)
  const [addAccountError, setAddAccountError] = useState<string | null>(null);
  const [editAccountError, setEditAccountError] = useState<string | null>(null);

  /*
   * Errors visible to the user (stack of <alert-box> in the corner, each with "Dismiss").
   * Before a failed load / save / delete was only in the console and looked exactly like a success.
   * The same message is not added twice (e.g. refresh on focus failing again and again while offline).
   */
  interface ReportedError {
    id: number;
    message: string;
    detail: string;
  }
  const [reportedErrors, setReportedErrors] = useState<ReportedError[]>([]);
  const reportedErrorId = React.useRef(0);

  function reportError(message: string, err?: unknown) {
    console.error(`${message}:`, err);
    const detail = err instanceof Error ? err.message : "";
    setReportedErrors((prev) => {
      if (prev.some((item) => item.message === message)) {
        return prev;
      }
      reportedErrorId.current += 1;
      return [...prev, { id: reportedErrorId.current, message, detail }];
    });
  }

  function dismissError(id: number) {
    setReportedErrors((prev) => prev.filter((item) => item.id !== id));
  }

  /*
   * Pending state of actions writing to the database, by name of the action.
   * - withPending(name, fn) ignores the call when the same action is still running (double click = one write)
   * - pending[name] is used to disable the button for that time
   * The ref is the real guard (synchronous), the state is only for rendering.
   */
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const pendingRef = React.useRef<Record<string, boolean>>({});

  async function withPending(name: string, fn: () => Promise<void>) {
    if (pendingRef.current[name]) {
      return;
    }

    pendingRef.current[name] = true;
    setPending((prev) => ({ ...prev, [name]: true }));
    try {
      await fn();
    } finally {
      delete pendingRef.current[name];
      setPending((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }
  }

  // Confirmation dialog state for two-stage disabling & deletion
  type ConfirmActionType = "disable" | "delete";
  interface ConfirmDialogState {
    accountKey: string;
    action: ConfirmActionType;
  }
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);

  // Account Note Modal state
  const [editingNoteKey, setEditingNoteKey] = useState<string | null>(null);
  const [editedNoteValue, setEditedNoteValue] = useState<string>("");

  // Show disabled accounts filter toggle
  const [showDisabledAccounts, setShowDisabledAccounts] = useState<boolean>(false);

  // Compact mode: hides Set Quota / Expired Now buttons and the Actions column
  // Persisted in localStorage so it survives page reloads
  const [compactMode, setCompactMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem("antigravity_compact_mode") === "true";
    } catch {
      return false;
    }
  });

  function toggleCompactMode() {
    setCompactMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("antigravity_compact_mode", String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }

  // Hide emails mode: replaces the username part of emails with stars
  // Persisted in localStorage so it survives page reloads
  const [hideEmails, setHideEmails] = useState<boolean>(() => {
    try {
      return localStorage.getItem("antigravity_hide_emails") === "true";
    } catch {
      return false;
    }
  });

  function toggleHideEmails() {
    setHideEmails((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("antigravity_hide_emails", String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }

  /*
   * Masks the username part of an email address with stars when hideEmails is on.
   * e.g. "user@gmail.com" -> "****@gmail.com"
   */
  function maskEmail(email: string): string {
    if (!hideEmails) return email;
    const atIdx = email.indexOf("@");
    if (atIdx <= 0) return email;
    return "*".repeat(atIdx) + email.slice(atIdx);
  }

  // Model Quota Update Modal state: (account, model, hours, percent)
  interface ModalQuotaState {
    encodedEmail: string;
    modelName: string;
    // text of the input, not a number: the field can be empty while typing (number would be NaN there), parsed on save
    percent: string;
    hoursUntilRenew: string;
    // validation message shown in the modal after "Save Quota", removed on next change of any field
    error?: string;
  }
  const [activeQuotaModal, setActiveQuotaModal] = useState<ModalQuotaState | null>(null);

  // Table sorting state: can sort by account email, or any model's percentage or renewsAt
  type SortType = "email" | "percentage" | "renewsAt";
  interface SortConfig {
    modelName?: string;
    type: SortType;
    direction: "asc" | "desc";
  }
  const [sortConfig, setSortConfig] = useState<SortConfig | null>(null);

  /**
   * Resizable columns state backed by localStorage.
   * Model and fixed utility columns have explicit pixel widths.
   * "account" is excluded so it takes all remaining horizontal space.
   */
  const STORAGE_KEY_COL_WIDTHS = "antigravity_table_col_widths_v2";
  const [colWidths, setColWidths] = useState<Record<string, number>>(() => {
    const widths: Record<string, number> = {
      current: 60,
      note: 60,
      actions: 120,
    };
    try {
      const saved = localStorage.getItem(STORAGE_KEY_COL_WIDTHS);
      if (saved) {
        // content of localStorage is not trusted: only finite positive numbers are taken
        Object.entries(JSON.parse(saved) || {}).forEach(([colKey, width]) => {
          if (typeof width === "number" && Number.isFinite(width) && width > 0) {
            widths[colKey] = width;
          }
        });
      }
    } catch (e) {
      console.error("Failed to parse column widths from localStorage", e);
    }
    return widths;
  });

  function storeColWidths(widths: Record<string, number>) {
    try {
      localStorage.setItem(STORAGE_KEY_COL_WIDTHS, JSON.stringify(widths));
    } catch (err) {
      // ignore localStorage quota error
    }
  }

  /**
   * Starts dragging column resizer handle (mouse and touch).
   * Pointer is captured by the handle, so all events of the drag come to it also when the pointer is outside.
   * Moves change only the state, localStorage is written once - at the end of the drag.
   */
  function handleResizePointerDown(e: React.PointerEvent<HTMLElement>, colKey: string) {
    if (e.button !== 0) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget;
    const pointerId = e.pointerId;
    const th = handle.closest("th");
    const startX = e.clientX;
    const startWidth = th ? th.getBoundingClientRect().width : colWidths[colKey] || 150;
    let lastWidth: number | null = null;

    function handlePointerMove(moveEv: PointerEvent) {
      if (moveEv.pointerId === pointerId) {
        const newWidth = Math.max(50, Math.round(startWidth + moveEv.clientX - startX));
        lastWidth = newWidth;
        setColWidths((prev) => ({ ...prev, [colKey]: newWidth }));
      }
    }

    function handlePointerEnd(endEv: PointerEvent) {
      if (endEv.pointerId === pointerId) {
        handle.removeEventListener("pointermove", handlePointerMove);
        handle.removeEventListener("pointerup", handlePointerEnd);
        handle.removeEventListener("pointercancel", handlePointerEnd);
        if (lastWidth !== null) {
          storeColWidths({ ...colWidths, [colKey]: lastWidth });
        }
      }
    }

    handle.setPointerCapture(pointerId);
    handle.addEventListener("pointermove", handlePointerMove);
    handle.addEventListener("pointerup", handlePointerEnd);
    handle.addEventListener("pointercancel", handlePointerEnd);
  }

  /**
   * Forgets widths of columns of models removed from settings, otherwise they stay in localStorage forever
   */
  function removeModelColWidths(removedModels: string[]) {
    if (removedModels.length > 0) {
      const widths = { ...colWidths };
      removedModels.forEach((model) => {
        delete widths[`model_${encodeModelKey(model)}`];
      });
      setColWidths(widths);
      storeColWidths(widths);
    }
  }

  /**
   * Handles 3-mode header sort click: unsorted -> asc -> desc -> unsorted
   */
  function handleModelSortClick(modelName: string, type: SortType) {
    if (sortConfig && sortConfig.modelName === modelName && sortConfig.type === type) {
      if (sortConfig.direction === "asc") {
        setSortConfig({ modelName, type, direction: "desc" });
      } else {
        setSortConfig(null);
      }
    } else {
      setSortConfig({ modelName, type, direction: "asc" });
    }
  }

  /**
   * Handles email column sort click: unsorted -> asc -> desc -> unsorted
   */
  function handleEmailSortClick() {
    if (sortConfig && sortConfig.type === "email") {
      if (sortConfig.direction === "asc") {
        setSortConfig({ type: "email", direction: "desc" });
      } else {
        setSortConfig(null);
      }
    } else {
      setSortConfig({ type: "email", direction: "asc" });
    }
  }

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

      if (data) {
        if (data.settings) {
          const loaded: AntigravitySettings = {
            renewalHours: typeof data.settings.renewalHours === "number" ? data.settings.renewalHours : 24,
            models: Array.isArray(data.settings.models) ? data.settings.models : ["gemini-2.5-pro", "gemini-2.5-flash"],
          };
          // key 'current' is added only when there is a value - object with 'current: undefined' is rejected by Firebase on write
          if (typeof data.settings.current === "string") {
            loaded.current = data.settings.current;
          }
          setSettings(loaded);
        }
        if (data.list) {
          setAccounts(data.list);
        } else {
          setAccounts({});
        }
      } else {
        // nothing stored in the section
        setAccounts({});
      }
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
  async function loadData({ dim = false }: { dim?: boolean } = {}) {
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

  const loadDataRef = React.useRef(loadData);
  loadDataRef.current = loadData;

  // Ready gate: initialize data when authenticated user is present
  useEffect(() => {
    // new session: request started in the previous one must not be shared nor applied
    sessionRef.current += 1;
    loadInFlightRef.current = null;
    if (ready) {
      loadDataRef.current({ dim: true });
    }
  }, [ready]);

  // Always refresh data when page gains focus / visibility
  useEffect(() => {
    function handleFocus() {
      setTimeout(() => {
        loadDataRef.current();
      }, 100);
    }

    function handleVisibilityChange() {
      if (!document.hidden) {
        setTimeout(() => {
          loadDataRef.current();
        }, 100);
      }
    }

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  // Periodic ticker to recalculate dynamic remaining countdown every 30 seconds
  // and right after returning to the tab - browsers slow timers down in background tabs
  useEffect(() => {
    function tick() {
      setCurrentTime(Date.now());
    }

    function handleVisibilityChange() {
      if (!document.hidden) {
        tick();
      }
    }

    const timer = setInterval(tick, 30000);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  /*
   * Settings are saved field by field (settings/renewalHours, settings/models), never as the whole object.
   * Whole object would carry local copy of 'current' and revert "current account" chosen in another tab / device.
   */

  /**
   * Updates default renewal interval in Firebase
   */
  async function handleSaveRenewalHours(renewalHours: number) {
    try {
      await set({
        key: ["settings", "renewalHours"],
        data: renewalHours,
      });
      setSettings((prev) => ({
        ...prev,
        renewalHours,
      }));
    } catch (err) {
      reportError("Failed to update renewal hours", err);
    }
  }

  /*
   * Renewal hours input: typing changes only the local text (renewalHoursDraft), so the field can be cleared
   * and retyped freely. Commit on blur and on Enter = ONE Firebase write, Escape restores the saved value.
   * Empty / not a number / the same value as saved: no write. Value is clamped to RENEWAL_HOURS_MIN..RENEWAL_HOURS_MAX
   * (0 or negative would make "Expired Now" renew immediately and the simulation slider would have max 0).
   */
  const RENEWAL_HOURS_MIN = 1;
  const RENEWAL_HOURS_MAX = 168;

  async function commitRenewalHoursDraft() {
    const text = renewalHoursDraft;
    if (text === null) {
      return;
    }

    const parsed = parseInt(text, 10);
    const safeHours = Math.max(RENEWAL_HOURS_MIN, Math.min(RENEWAL_HOURS_MAX, parsed));

    if (isNaN(parsed) || safeHours === settings.renewalHours) {
      setRenewalHoursDraft(null);
      return;
    }

    // doesn't throw - failed write is handled inside, the input then falls back to the saved value
    await handleSaveRenewalHours(safeHours);

    // text is removed only when the user didn't type something new during the write
    setRenewalHoursDraft((prev) => (prev === text ? null : prev));
  }

  /**
   * Updates list of available models in Firebase
   */
  async function handleSaveModels(models: string[]) {
    try {
      await set({
        key: ["settings", "models"],
        data: models,
      });
      setSettings((prev) => ({
        ...prev,
        models,
      }));
      removeModelColWidths(settings.models.filter((model) => !models.includes(model)));
    } catch (err) {
      reportError("Failed to update models", err);
    }
  }

  /**
   * Adds a new Google account to the list
   */
  async function handleAddAccount(e: React.FormEvent) {
    e.preventDefault();
    const emailToUse = newEmail.trim();
    if (emailToUse) {
      const encoded = encodeEmailKey(emailToUse);

      try {
        const exists = await accountExists(encoded);
        if (exists) {
          setAddAccountError("Account with this email already exists - nothing was changed.");
        } else {
          const initialModels: Record<string, ModelUsageData> = {};
          const nowIso = new Date().toISOString();

          settings.models.forEach((model) => {
            initialModels[encodeModelKey(model)] = {
              modelPercentage: 100,
              renewsAt: nowIso,
            };
          });

          const newAccount: AccountUsage = {
            models: initialModels,
          };

          await set({
            key: ["list", encoded],
            data: newAccount,
          });
          setAccounts((prev) => ({
            ...prev,
            [encoded]: newAccount,
          }));
          setNewEmail("");
          setAddAccountError(null);
        }
      } catch (err) {
        reportError("Failed to add account", err);
      }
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

    loadData();
    return true;
  }

  /**
   * Removes an account from Firebase and state
   */
  async function handleDeleteAccount(encodedEmail: string) {
    try {
      await del(["list", encodedEmail]);
      setAccounts((prev) => {
        const copy = { ...prev };
        delete copy[encodedEmail];
        return copy;
      });
    } catch (err) {
      reportError("Failed to delete account", err);
    }
  }

  /**
   * Handles editing an account's email identifier and disabled status
   */
  async function handleSaveEditedAccount() {
    if (editingAccountKey) {
      const newRawEmail = editedEmailValue.trim();
      if (newRawEmail) {
        const newEncoded = encodeEmailKey(newRawEmail);
        const existingData = accounts[editingAccountKey] || {};
        const updatedData: AccountUsage = {
          ...existingData,
          disabled: editedDisabledValue,
        };

        if (newEncoded === editingAccountKey) {
          try {
            await set({
              key: ["list", editingAccountKey],
              data: updatedData,
            });
            setAccounts((prev) => ({
              ...prev,
              [editingAccountKey]: updatedData,
            }));
            setEditingAccountKey(null);
          } catch (err) {
            reportError("Failed to update account", err);
          }
        } else {
          /*
           * Rename = three separate writes, there is no transaction. Order matters:
           * 1. copy to the new key, 2. repoint settings.current, 3. delete the old key.
           * A failure at any step leaves at worst a duplicate, never a lost account
           * or settings.current pointing to a key which doesn't exist.
           */
          try {
            const exists = await accountExists(newEncoded);
            if (exists) {
              setEditAccountError("Another account with this email already exists - nothing was changed.");
            } else {
              await set({
                key: ["list", newEncoded],
                data: updatedData,
              });

              // If this was current account, update settings.current
              if (settings.current === editingAccountKey) {
                await set({
                  key: ["settings", "current"],
                  data: newEncoded,
                });
                setSettings((prev) => ({
                  ...prev,
                  current: newEncoded,
                }));
              }

              await del(["list", editingAccountKey]);

              setAccounts((prev) => {
                const copy = { ...prev };
                delete copy[editingAccountKey];
                copy[newEncoded] = updatedData;
                return copy;
              });
              setEditingAccountKey(null);
            }
          } catch (err) {
            reportError("Failed to rename account - the list was reloaded, check it before trying again", err);
            // local state might not match the database after a partial rename - show what is really there
            loadData();
          }
        }
      }
    }
  }

  /**
   * Toggles whether an account is the 'current' active account.
   * If already selected, unselects and clears/removes settings.current.
   */
  async function handleToggleCurrentAccount(encodedEmail: string) {
    const isCurrentlyActive = settings.current === encodedEmail;
    if (isCurrentlyActive) {
      try {
        await del(["settings", "current"]);
        setSettings((prev) => {
          const copy = { ...prev };
          delete copy.current;
          return copy;
        });
      } catch (err) {
        reportError("Failed to remove current account", err);
      }
    } else {
      try {
        await set({
          key: ["settings", "current"],
          data: encodedEmail,
        });
        setSettings((prev) => ({
          ...prev,
          current: encodedEmail,
        }));
      } catch (err) {
        reportError("Failed to set current account", err);
      }
    }
  }

  /**
   * Toggles disabled state of an account
   */
  async function handleToggleAccountDisabled(encodedEmail: string) {
    const targetAccount = accounts[encodedEmail] || {};
    const newDisabled = !targetAccount.disabled;

    const updatedAccount: AccountUsage = {
      ...targetAccount,
      disabled: newDisabled,
    };

    try {
      await set({
        key: ["list", encodedEmail],
        data: updatedAccount,
      });
      setAccounts((prev) => ({
        ...prev,
        [encodedEmail]: updatedAccount,
      }));
    } catch (err) {
      reportError("Failed to toggle disabled state", err);
    }
  }

  /**
   * Saves updated note for an account
   */
  async function handleSaveAccountNote() {
    if (editingNoteKey) {
      const targetAccount = accounts[editingNoteKey] || {};
      const updatedAccount: AccountUsage = {
        ...targetAccount,
        notes: editedNoteValue,
      };

      try {
        await set({
          key: ["list", editingNoteKey],
          data: updatedAccount,
        });
        setAccounts((prev) => ({
          ...prev,
          [editingNoteKey]: updatedAccount,
        }));
        setEditingNoteKey(null);
      } catch (err) {
        reportError("Failed to save note", err);
      }
    }
  }

  /**
   * Saves updated model quota (percentage & renewsAt date) for an account
   */
  async function handleSaveQuotaModal() {
    if (activeQuotaModal) {
      const { encodedEmail, modelName, percent, hoursUntilRenew } = activeQuotaModal;
      const percentNum = parseFloat(percent);
      const hoursNum = parseFloat(hoursUntilRenew);

      // nothing is guessed from invalid input (before: empty percent was saved as 0%, empty hours as "renewed now")
      if (isNaN(percentNum) || percentNum < 0 || percentNum > 100) {
        setActiveQuotaModal({ ...activeQuotaModal, error: "Percentage has to be a number from 0 to 100." });
        return;
      }
      if (isNaN(hoursNum) || hoursNum < 0) {
        setActiveQuotaModal({ ...activeQuotaModal, error: "Hours have to be a number, 0 or more." });
        return;
      }

      const safePercent = percentNum;
      const safeHours = hoursNum;

      // Calculate future renewsAt timestamp based on hours provided
      const targetTimeMs = Date.now() + safeHours * 60 * 60 * 1000;
      const calculatedRenewsAt = new Date(targetTimeMs).toISOString();

      const targetAccount = accounts[encodedEmail] || {};
      const currentModels = { ...(targetAccount.models || {}) };
      const modelKey = encodeModelKey(modelName);

      currentModels[modelKey] = {
        modelPercentage: safePercent,
        renewsAt: calculatedRenewsAt,
      };

      const updatedAccount: AccountUsage = {
        ...targetAccount,
        models: currentModels,
      };

      try {
        await set({
          key: ["list", encodedEmail],
          data: updatedAccount,
        });
        setAccounts((prev) => ({
          ...prev,
          [encodedEmail]: updatedAccount,
        }));
        setActiveQuotaModal(null);
      } catch (err) {
        reportError("Failed to update model quota", err);
      }
    }
  }

  /**
   * Marks a model as expired right now for an account:
   * Sets renewsAt = Date.now() + settings.renewalHours
   * Sets modelPercentage = 0%
   */
  async function handleMarkModelExpiredNow(encodedEmail: string, modelName: string) {
    const renewsAtMs = Date.now() + settings.renewalHours * 60 * 60 * 1000;
    const renewsAtIso = new Date(renewsAtMs).toISOString();

    const targetAccount = accounts[encodedEmail] || {};
    const currentModels = { ...(targetAccount.models || {}) };
    const modelKey = encodeModelKey(modelName);

    currentModels[modelKey] = {
      modelPercentage: 0,
      renewsAt: renewsAtIso,
    };

    const updatedAccount: AccountUsage = {
      ...targetAccount,
      models: currentModels,
    };

    try {
      await set({
        key: ["list", encodedEmail],
        data: updatedAccount,
      });
      setAccounts((prev) => ({
        ...prev,
        [encodedEmail]: updatedAccount,
      }));
    } catch (err) {
      reportError("Failed to mark model expired now", err);
    }
  }

  /*
   * Confirmation of "Expired Now": one popover for all rows, opened next to the clicked button.
   * The target is state (question text + "Yes"), visibility is native - click outside, Esc and "No" close it.
   */
  const [expiredTarget, setExpiredTarget] = useState<{ encodedEmail: string; modelName: string } | null>(null);
  const expiredConfirmRef = React.useRef<HTMLDivElement>(null);
  const expiredConfirmNoRef = React.useRef<HTMLButtonElement>(null);

  function openExpiredConfirm(button: HTMLElement, encodedEmail: string, modelName: string) {
    setExpiredTarget({ encodedEmail, modelName });
    // any: "source" option (the anchor) is newer than typescript dom types
    const popover = expiredConfirmRef.current as any;
    if (popover) {
      // still open for another button: close it first, otherwise it stays next to the old one
      if (popover.matches(":popover-open")) {
        popover.hidePopover();
      }
      popover.showPopover({ source: button });
      // focus on the safe answer
      expiredConfirmNoRef.current?.focus();
    }
  }

  function closeExpiredConfirm() {
    (expiredConfirmRef.current as any)?.hidePopover();
  }

  function handleExpiredConfirmed() {
    closeExpiredConfirm();
    if (expiredTarget) {
      const { encodedEmail, modelName } = expiredTarget;
      withPending(`expired::${encodedEmail}::${modelName}`, () => handleMarkModelExpiredNow(encodedEmail, modelName));
    }
  }

  /**
   * Calculates percentage from a mouse event on the progress bar track
   */
  function calculatePercentFromEvent(e: React.MouseEvent<HTMLDivElement>): number {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const ratio = Math.max(0, Math.min(1, clickX / rect.width));
    return Math.round(ratio * 100);
  }

  /**
   * Directly updates percentage for a model. If quota was in cooldown, updates modelPercentage directly.
   * If the model was in 'renewed' state (renewsAt in the past) when the user starts dragging,
   * automatically set renewsAt to now + settings.renewalHours so it enters cooldown tracking.
   */
  async function handleDirectPercentChange(encodedEmail: string, modelName: string, newPercent: number) {
    const safePercent = Math.max(0, Math.min(100, isNaN(newPercent) ? 0 : newPercent));
    const targetAccount = accounts[encodedEmail] || {};
    const currentModels = { ...(targetAccount.models || {}) };
    const modelKey = encodeModelKey(modelName);
    const existingModelData = currentModels[modelKey] || {
      modelPercentage: 100,
      renewsAt: new Date().toISOString(),
    };

    // If quota is currently renewed (renewsAt in the past), set a fresh renewsAt
    // so the cooldown window starts from now when user begins adjusting percentage.
    const renewsAtMs = new Date(existingModelData.renewsAt).getTime();
    const isRenewed = renewsAtMs <= Date.now();
    const renewsAt = isRenewed
      ? new Date(Date.now() + settings.renewalHours * 60 * 60 * 1000).toISOString()
      : existingModelData.renewsAt;

    currentModels[modelKey] = {
      ...existingModelData,
      modelPercentage: safePercent,
      renewsAt,
    };

    const updatedAccount: AccountUsage = {
      ...targetAccount,
      models: currentModels,
    };

    try {
      await set({
        key: ["list", encodedEmail],
        data: updatedAccount,
      });
      setAccounts((prev) => ({
        ...prev,
        [encodedEmail]: updatedAccount,
      }));
    } catch (err) {
      reportError("Failed to update percentage directly", err);
    }
  }

  /*
   * Progress bar interaction (pointer drag or keyboard), three steps:
   * 1. startDraftPercent - beginning of an interaction (pointer down / first key down)
   * 2. handleDraftPercentChange - every move: only local draft, the bar follows without any write
   * 3. commitDraftPercent - end of the interaction (pointer up / key up): ONE Firebase write,
   *    the draft is removed after the write finished, so the bar never jumps back to the old value.
   *    cancelDraftPercent - interaction interrupted (pointercancel): draft removed, nothing written.
   */
  function startDraftPercent(encodedEmail: string, modelName: string) {
    const key = `${encodedEmail}::${modelName}`;
    draftSequence.current[key] = (draftSequence.current[key] || 0) + 1;
  }

  function handleDraftPercentChange(encodedEmail: string, modelName: string, newPercent: number) {
    const key = `${encodedEmail}::${modelName}`;
    const safePercent = Math.max(0, Math.min(100, isNaN(newPercent) ? 0 : newPercent));

    setDraftPercents((prev) => ({ ...prev, [key]: safePercent }));
  }

  function removeDraftPercent(key: string) {
    setDraftPercents((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  async function commitDraftPercent(encodedEmail: string, modelName: string, percent: number) {
    const key = `${encodedEmail}::${modelName}`;
    const sequence = draftSequence.current[key];

    // doesn't throw - failed write is handled inside, the bar then falls back to the stored value
    await handleDirectPercentChange(encodedEmail, modelName, percent);

    if (draftSequence.current[key] === sequence) {
      removeDraftPercent(key);
    }
  }

  function cancelDraftPercent(encodedEmail: string, modelName: string) {
    removeDraftPercent(`${encodedEmail}::${modelName}`);
  }

  /*
   * Percent number input: typing changes only the local text (percentInputDrafts), nothing is written.
   * Commit on blur and on Enter = ONE Firebase write. Escape restores the stored value.
   * Empty / not a number / the same value as stored: no write, the text is just dropped.
   * expectedText guards a slow write: the text is removed only when the user didn't type something new meanwhile.
   */
  function removePercentInputDraft(key: string, expectedText?: string) {
    setPercentInputDrafts((prev) => {
      if (expectedText !== undefined && prev[key] !== expectedText) {
        return prev;
      }
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  async function commitPercentInput(encodedEmail: string, modelName: string, storedPercent: number) {
    const key = `${encodedEmail}::${modelName}`;
    const text = percentInputDrafts[key];
    if (text === undefined) {
      return;
    }

    const parsed = parseFloat(text);
    const safePercent = Math.max(0, Math.min(100, parsed));

    if (text.trim() === "" || isNaN(parsed) || safePercent === storedPercent) {
      removePercentInputDraft(key);
      return;
    }

    // doesn't throw - failed write is handled inside, the input then falls back to the stored value
    await handleDirectPercentChange(encodedEmail, modelName, safePercent);

    removePercentInputDraft(key, text);
  }

  /**
   * Keyboard control of the progress bar (role="slider"): arrows +-1, PageUp/PageDown +-10, Home 0, End 100.
   * Returns undefined for other keys.
   */
  function percentFromKey(key: string, current: number): number | undefined {
    const steps: Record<string, number> = {
      ArrowRight: current + 1,
      ArrowUp: current + 1,
      ArrowLeft: current - 1,
      ArrowDown: current - 1,
      PageUp: current + 10,
      PageDown: current - 10,
      Home: 0,
      End: 100,
    };
    const target = steps[key];
    if (target === undefined) {
      return undefined;
    }
    return Math.max(0, Math.min(100, target));
  }

  /**
   * Helper to inspect model status for a given account.
   * If effectiveNow >= renewsAt: account model quota is renewed -> 100% available
   * Otherwise: model is in cooldown -> displays stored modelPercentage and time left.
   */
  function getModelStatus(account: AccountUsage, modelName: string) {
    const modelKey = encodeModelKey(modelName);
    const modelData = account.models ? account.models[modelKey] : undefined;

    if (modelData) {
      const renewsAtMs = new Date(modelData.renewsAt).getTime();
      const remainingMs = renewsAtMs - effectiveNow;

      if (remainingMs > 0) {
        return {
          isRenewed: false,
          percentage: modelData.modelPercentage,
          renewsAt: new Date(renewsAtMs).toLocaleString(),
          renewsAtMs,
          remainingMs,
          timeLeftLabel: formatTimeLeft(remainingMs),
        };
      } else {
        return {
          isRenewed: true,
          percentage: 100,
          renewsAt: new Date(renewsAtMs).toLocaleString(),
          renewsAtMs,
          remainingMs: 0,
          timeLeftLabel: "renewed (100%)",
        };
      }
    } else {
      return {
        isRenewed: true,
        percentage: 100,
        renewsAt: "Unset",
        renewsAtMs: 0,
        remainingMs: 0,
        timeLeftLabel: "ready (100%)",
      };
    }
  }

  if (error) {
    return (
      <div className="cf-app-container">
        <div data-testid="error-screen">
          <CustomStateGate ready={ready} error={error} signIn={signIn} />
        </div>
      </div>
    );
  }

  if (ready) {
    const rawAccountEntries = Object.entries(accounts);

    // Disabled accounts are removed here, before sorting and rendering - the empty state has to know what is really visible
    const visibleAccountEntries = rawAccountEntries.filter(([, acc]) => showDisabledAccounts || !acc.disabled);
    const hiddenDisabledCount = rawAccountEntries.length - visibleAccountEntries.length;

    // Status of the model used for sorting: computed once per account, not on every comparison
    const sortStatuses = new Map<string, ReturnType<typeof getModelStatus>>();
    if (sortConfig && sortConfig.modelName) {
      for (const [encodedEmail, acc] of visibleAccountEntries) {
        sortStatuses.set(encodedEmail, getModelStatus(acc, sortConfig.modelName));
      }
    }

    // Columns really rendered: current, email, note, one per model + actions (hidden in compact mode)
    const renderedColumnsCount = settings.models.length + (compactMode ? 3 : 4);

    // Sort accounts dynamically: if an account is marked 'current', it stays on top.
    const accountEntries = [...visibleAccountEntries].sort((a, b) => {
      const aIsCurrent = settings.current === a[0];
      const bIsCurrent = settings.current === b[0];

      if (aIsCurrent && !bIsCurrent) return -1;
      if (!aIsCurrent && bIsCurrent) return 1;

      if (sortConfig) {
        if (sortConfig.type === "email") {
          const emailA = decodeEmailKey(a[0]);
          const emailB = decodeEmailKey(b[0]);
          return sortConfig.direction === "asc" ? emailA.localeCompare(emailB) : emailB.localeCompare(emailA);
        }

        if (!sortConfig.modelName) return 0;
        const statusA = sortStatuses.get(a[0]);
        const statusB = sortStatuses.get(b[0]);
        if (!statusA || !statusB) return 0;

        let valA = 0;
        let valB = 0;

        if (sortConfig.type === "percentage") {
          valA = statusA.percentage;
          valB = statusB.percentage;
        } else {
          // time left, not the timestamp: renewed models and models without data are all 0 (equal),
          // timestamp from the past or 0 would order them by something what means nothing
          valA = statusA.remainingMs;
          valB = statusB.remainingMs;
        }

        if (valA < valB) {
          return sortConfig.direction === "asc" ? -1 : 1;
        } else if (valA > valB) {
          return sortConfig.direction === "asc" ? 1 : -1;
        }
        return 0;
      }
      return 0;
    });

    const consoleUrl = firebaseConsoleUrl(userId);

    return (
      <div className="cf-app-container" data-testid="antigravity-app">
        {/* Cloudflare styled Header */}
        <header className="cf-header" data-testid="header-container">
          <div className="cf-header-inner">
            <div className="cf-logo-title">
              <span className="cf-badge-icon">AGY</span>
              <h1>Antigravity AI Tracker</h1>
            </div>
            <div className="cf-user-info">
              <span className="cf-user-email" data-testid="user-display">
                {maskEmail(username || "")}
              </span>
              <button className="cf-btn-signout" onClick={() => signOut()} data-testid="button-signout">
                Sign out
              </button>
              <button
                className="cf-btn-settings"
                onClick={() => setSettingsOpen(true)}
                data-testid="button-open-settings"
                title="Configuration & Models"
              >
                ⚙ Settings
              </button>
            </div>
          </div>
        </header>

        <main className="cf-main-content">
          {/* Time simulation driver bar - only the checkbox when off, sticky with slider and clocks when on */}
          <div
            style={{
              position: isFakeTimeEnabled ? "sticky" : "static",
              top: 0,
              zIndex: 100,
              background: "#ffffff",
              border: "1px solid #cbd5e1",
              borderRadius: "6px",
              padding: isFakeTimeEnabled ? "1rem 1.25rem" : "0.4rem 1.25rem",
              boxShadow: "0 4px 6px -1px rgba(0,0,0,0.1), 0 2px 4px -2px rgba(0,0,0,0.1)",
              display: "flex",
              flexDirection: "column",
              gap: "0.6rem",
            }}
            data-testid="time-simulation-panel"
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "1rem",
                flexWrap: "wrap",
              }}
            >
              <label
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.5rem",
                  fontWeight: 600,
                  fontSize: "0.9rem",
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={isFakeTimeEnabled}
                  onChange={(e) => handleFakeTimeEnabledChange(e.target.checked)}
                  data-testid="checkbox-fake-time-enabled"
                />
                Simulate Future Time
              </label>

              <div
                style={{
                  flex: 1,
                  display: isFakeTimeEnabled ? "flex" : "none",
                  alignItems: "center",
                  gap: "0.75rem",
                  minWidth: "260px",
                }}
              >
                <input
                  type="range"
                  min="0"
                  max={maxOffsetHours}
                  step="0.1"
                  value={offsetHours}
                  onChange={(e) => setFakeTimeOffsetHours(parseFloat(e.target.value))}
                  style={{ flex: 1, accentColor: "#f38020", cursor: "pointer" }}
                  data-testid="range-fake-time-offset"
                />
                <span
                  style={{
                    fontWeight: 700,
                    minWidth: "65px",
                    fontSize: "0.85rem",
                    color: "#f38020",
                  }}
                  data-testid="text-offset-display"
                >
                  +{offsetHours.toFixed(1)}h
                </span>
                <span
                  style={{
                    fontSize: "0.75rem",
                    color: "#64748b",
                    whiteSpace: "nowrap",
                  }}
                >
                  (max +{maxOffsetHours}h)
                </span>
              </div>
            </div>

            <div
              style={{
                fontSize: "0.8rem",
                color: "#64748b",
                display: isFakeTimeEnabled ? "flex" : "none",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: "0.5rem",
              }}
            >
              <span>
                Active Simulated Clock:{" "}
                <strong style={{ color: isFakeTimeEnabled ? "#f38020" : "#0f172a" }}>
                  {/* no seconds: the clock ticks every 30s, with seconds it looks frozen */}
                  {new Date(effectiveNow).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}
                </strong>
                {isFakeTimeEnabled ? " (Fast-forwarded)" : " (Real time)"}
                {" — "}
                <span style={{ color: "#64748b" }}>
                  {(() => {
                    const diffMs = effectiveNow - currentTime;
                    const totalHours = Math.floor(Math.abs(diffMs) / (1000 * 60 * 60));
                    const days = Math.floor(totalHours / 24);
                    const hours = totalHours % 24;
                    const weekday = new Date(effectiveNow).toLocaleDateString(undefined, { weekday: "long" });
                    const parts: string[] = [];
                    if (days > 0) parts.push(`${days}d`);
                    if (hours > 0 || days === 0) parts.push(`${hours}h`);
                    const offset = diffMs >= 0 ? `+${parts.join(" ")}` : `-${parts.join(" ")}`;
                    return `${weekday} (${offset})`;
                  })()}
                </span>
              </span>
              <span>Real Time: {new Date(currentTime).toLocaleTimeString(undefined, { timeStyle: "short" })}</span>
            </div>
            {isFakeTimeEnabled ? (
              <div className="cf-simulation-notice" data-testid="notice-simulation-editing-disabled">
                Simulation is on - editing of quota is disabled. Untick "Simulate Future Time" to edit.
              </div>
            ) : null}
          </div>

          {/* Settings Modal — opened via ⚙ Settings button in the header */}
          {settingsOpen ? (
            <div className="cf-modal-backdrop" data-testid="modal-settings">
              <div className="cf-modal-dialog" style={{ maxWidth: "480px" }}>
                <div className="cf-modal-header">
                  <h3>⚙ Configuration & Models</h3>
                  <button
                    type="button"
                    className="cf-btn-close"
                    onClick={() => setSettingsOpen(false)}
                    data-testid="button-close-settings"
                  >
                    &times;
                  </button>
                </div>

                <div className="cf-modal-body">
                  <div className="cf-settings-form">
                    <div className="cf-form-group">
                      <label htmlFor="renewalHoursInput">Default Renewal Interval (Hours)</label>
                      <input
                        id="renewalHoursInput"
                        type="number"
                        min="1"
                        max="168"
                        value={renewalHoursDraft ?? String(settings.renewalHours)}
                        onChange={(e) => setRenewalHoursDraft(e.target.value)}
                        onBlur={() => commitRenewalHoursDraft()}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            commitRenewalHoursDraft();
                          } else if (e.key === "Escape") {
                            // not to close anything else listening for Escape - here it only restores the value
                            e.stopPropagation();
                            setRenewalHoursDraft(null);
                          }
                        }}
                        data-testid="input-renewal-hours"
                      />
                      <span className="cf-help-text">
                        Default interval window used for tracking and simulation slider bounds.
                      </span>
                    </div>

                    <div className="cf-form-group">
                      <label>Available Models</label>
                      <div className="cf-models-list" data-testid="models-list-container">
                        {settings.models.map((model) => (
                          <span key={model} className="cf-model-tag" data-testid={`tag-model-${model}`}>
                            {model}
                            <button
                              type="button"
                              className="cf-btn-remove-tag"
                              onClick={() => {
                                withPending("models", () =>
                                  handleSaveModels(settings.models.filter((m) => m !== model)),
                                );
                              }}
                              disabled={pending["models"]}
                              data-testid={`button-remove-model-${model}`}
                            >
                              &times;
                            </button>
                          </span>
                        ))}
                      </div>

                      <div className="cf-add-model-row">
                        <input
                          type="text"
                          placeholder="e.g. Gemini 3.8 Flash"
                          value={newModelName}
                          onChange={(e) => setNewModelName(e.target.value)}
                          data-testid="input-new-model-name"
                        />
                        <button
                          type="button"
                          className="cf-btn cf-btn-secondary"
                          onClick={() => {
                            const trimmed = newModelName.trim();
                            if (trimmed) {
                              if (settings.models.includes(trimmed)) {
                                setNewModelName("");
                              } else {
                                withPending("models", () => handleSaveModels([...settings.models, trimmed]));
                                setNewModelName("");
                              }
                            }
                          }}
                          disabled={pending["models"]}
                          data-testid="button-add-model"
                        >
                          Add Model
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="cf-modal-footer">
                  <button
                    type="button"
                    className="cf-btn cf-btn-primary"
                    onClick={() => setSettingsOpen(false)}
                    data-testid="button-close-settings-footer"
                  >
                    Done
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {/* Accounts Management Panel */}
          <section className="cf-panel" data-testid="accounts-panel">
            <div className="cf-panel-header">
              <div style={{ display: "inline-flex", alignItems: "center", gap: "0.75rem" }}>
                <h2>Antigravity Accounts</h2>
                <button
                  type="button"
                  className="cf-btn cf-btn-secondary cf-btn-sm"
                  onClick={() => loadData({ dim: true })}
                  title="Refresh data"
                  data-testid="button-refresh-accounts"
                >
                  ↻ Refresh
                </button>
              </div>
              <div className="cf-panel-actions">
                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.4rem",
                    fontSize: "0.85rem",
                    fontWeight: 600,
                    cursor: "pointer",
                    color: "#475569",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={showDisabledAccounts}
                    onChange={(e) => setShowDisabledAccounts(e.target.checked)}
                    data-testid="checkbox-show-disabled-accounts"
                  />
                  Show disabled accounts
                </label>
                <button
                  type="button"
                  className="cf-btn cf-btn-secondary cf-btn-sm"
                  onClick={toggleCompactMode}
                  title={compactMode ? "Show actions & quota buttons" : "Hide actions & quota buttons"}
                  data-testid="button-toggle-compact-mode"
                  style={{
                    background: compactMode ? "#0284c7" : undefined,
                    color: compactMode ? "#ffffff" : undefined,
                    borderColor: compactMode ? "#0284c7" : undefined,
                  }}
                >
                  {compactMode ? "⊞ Full" : "⊟ Compact"}
                </button>
                <button
                  type="button"
                  className="cf-btn cf-btn-secondary cf-btn-sm"
                  onClick={toggleHideEmails}
                  title={hideEmails ? "Show emails" : "Hide emails (mask username with stars)"}
                  data-testid="button-toggle-hide-emails"
                  style={{
                    background: hideEmails ? "#0284c7" : undefined,
                    color: hideEmails ? "#ffffff" : undefined,
                    borderColor: hideEmails ? "#0284c7" : undefined,
                  }}
                >
                  {hideEmails ? "👁 Show Emails" : "🙈 Hide Emails"}
                </button>
              </div>
            </div>
            <div className="cf-panel-body">
              {/* Add Account Inline Form */}
              <form
                onSubmit={(e) => {
                  // here, not only in handleAddAccount: when the action is still pending the handler is not called at all
                  e.preventDefault();
                  withPending("add-account", () => handleAddAccount(e));
                }}
                className="cf-add-account-bar"
                data-testid="form-add-account"
              >
                <input
                  type="email"
                  placeholder="Enter Google account email (e.g. user@gmail.com)"
                  value={newEmail}
                  onChange={(e) => {
                    setNewEmail(e.target.value);
                    setAddAccountError(null);
                  }}
                  required
                  data-testid="input-new-account-email"
                />
                <button
                  type="submit"
                  className="cf-btn cf-btn-primary"
                  disabled={pending["add-account"]}
                  data-testid="button-submit-add-account"
                >
                  Add Account
                </button>
              </form>
              {addAccountError ? (
                <div className="cf-form-error" role="alert" data-testid="error-add-account">
                  {addAccountError}
                </div>
              ) : null}

              {/* Accounts Table with Split Model Columns */}
              <div
                className="cf-table-container"
                style={{
                  opacity: isRefreshing ? 0.35 : 1,
                  filter: isRefreshing ? "grayscale(100%)" : "none",
                  transition: "opacity 0.25s ease, filter 0.25s ease",
                  pointerEvents: isRefreshing ? "none" : "auto",
                }}
              >
                <table className="cf-table" data-testid="table-accounts">
                  <thead>
                    <tr>
                      <th
                        style={{
                          width: colWidths["current"] ? `${colWidths["current"]}px` : "60px",
                          textAlign: "center",
                          position: "relative",
                        }}
                      >
                        Current
                        <div className="cf-col-resizer" onPointerDown={(e) => handleResizePointerDown(e, "current")} />
                      </th>
                      <th
                        style={{
                          minWidth: "180px",
                          cursor: "pointer",
                          userSelect: "none",
                        }}
                        onClick={() => handleEmailSortClick()}
                        title="Sort by account email (unsorted / asc / desc)"
                        data-testid="header-sort-email"
                      >
                        Account Email{" "}
                        {sortConfig && sortConfig.type === "email" ? (sortConfig.direction === "asc" ? "▲" : "▼") : "↕"}
                      </th>
                      <th
                        style={{
                          width: `${colWidths["note"] ?? 60}px`,
                          textAlign: "center",
                          position: "relative",
                        }}
                      >
                        Note
                        <div className="cf-col-resizer" onPointerDown={(e) => handleResizePointerDown(e, "note")} />
                      </th>
                      {settings.models.map((modelName) => {
                        const isSortedPct =
                          sortConfig && sortConfig.modelName === modelName && sortConfig.type === "percentage";
                        const isSortedRenews =
                          sortConfig && sortConfig.modelName === modelName && sortConfig.type === "renewsAt";
                        const colKey = `model_${encodeModelKey(modelName)}`;
                        const modelColWidth = colWidths[colKey] ?? 460;

                        return (
                          <th
                            key={modelName}
                            style={{
                              width: `${modelColWidth}px`,
                              position: "relative",
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                gap: "0.5rem",
                              }}
                            >
                              <span style={{ fontWeight: 700, color: "#0f172a", whiteSpace: "nowrap" }}>
                                {modelName}
                              </span>
                              <div style={{ display: "flex", gap: "0.35rem", fontSize: "0.7rem" }}>
                                <button
                                  type="button"
                                  onClick={() => handleModelSortClick(modelName, "percentage")}
                                  style={{
                                    border: "none",
                                    background: isSortedPct ? "#f38020" : "#e2e8f0",
                                    color: isSortedPct ? "#ffffff" : "#475569",
                                    padding: "2px 6px",
                                    borderRadius: "3px",
                                    cursor: "pointer",
                                    fontWeight: 600,
                                  }}
                                  title="Sort by quota percentage (unsorted / asc / desc)"
                                  data-testid={`sort-pct-${modelName}`}
                                >
                                  % {isSortedPct ? (sortConfig.direction === "asc" ? "▲" : "▼") : "↕"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleModelSortClick(modelName, "renewsAt")}
                                  style={{
                                    border: "none",
                                    background: isSortedRenews ? "#f38020" : "#e2e8f0",
                                    color: isSortedRenews ? "#ffffff" : "#475569",
                                    padding: "2px 6px",
                                    borderRadius: "3px",
                                    cursor: "pointer",
                                    fontWeight: 600,
                                  }}
                                  title="Sort by renewsAt date (unsorted / asc / desc)"
                                  data-testid={`sort-renews-${modelName}`}
                                >
                                  Renews {isSortedRenews ? (sortConfig.direction === "asc" ? "▲" : "▼") : "↕"}
                                </button>
                              </div>
                            </div>
                            <div className="cf-col-resizer" onPointerDown={(e) => handleResizePointerDown(e, colKey)} />
                          </th>
                        );
                      })}
                      <th
                        style={{
                          width: `${colWidths["actions"] ?? 120}px`,
                          position: "relative",
                          display: compactMode ? "none" : undefined,
                        }}
                      >
                        Actions
                        <div className="cf-col-resizer" onPointerDown={(e) => handleResizePointerDown(e, "actions")} />
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {accountEntries.length > 0 ? (
                      accountEntries.map(([encodedEmail, acc]) => {
                        const rawEmail = decodeEmailKey(encodedEmail);
                        const isCurrent = settings.current === encodedEmail;
                        const isDisabled = Boolean(acc.disabled);
                        const hasNote = Boolean(acc.notes && acc.notes.trim().length > 0);

                        // Background: highlighted orange tint if current, gray if disabled, normal white
                        let rowBackground: string | undefined = undefined;
                        if (isCurrent) {
                          rowBackground = "#fff7ed"; // soft orange/amber highlight
                        } else if (isDisabled) {
                          rowBackground = "#f1f5f9";
                        }

                        return (
                          <tr
                            key={encodedEmail}
                            style={{
                              opacity: isDisabled ? 0.45 : 1,
                              backgroundColor: rowBackground,
                              borderLeft: isCurrent ? "4px solid #f38020" : undefined,
                            }}
                            data-testid={`row-account-${encodedEmail}`}
                          >
                            <td style={{ textAlign: "center" }}>
                              <input
                                type="radio"
                                checked={isCurrent}
                                onClick={() => withPending("current", () => handleToggleCurrentAccount(encodedEmail))}
                                readOnly
                                style={{ cursor: "pointer", accentColor: "#f38020" }}
                                title="Click to select as current account (or click again to unselect)"
                                data-testid={`radio-current-${encodedEmail}`}
                              />
                            </td>
                            <td>
                              <strong>{maskEmail(rawEmail)}</strong>
                            </td>
                            <td style={{ textAlign: "center", fontSize: "1.1rem" }}>
                              {hasNote ? (
                                <span
                                  style={{ cursor: "pointer" }}
                                  title={acc.notes}
                                  onClick={() => {
                                    setEditingNoteKey(encodedEmail);
                                    setEditedNoteValue(acc.notes || "");
                                  }}
                                  data-testid={`icon-note-${encodedEmail}`}
                                >
                                  📝
                                </span>
                              ) : null}
                            </td>

                            {/* Individual Model Columns */}
                            {settings.models.map((modelName) => {
                              const status = getModelStatus(acc, modelName);
                              // Use draft percentage for instant visual feedback during drag
                              const draftKey = `${encodedEmail}::${modelName}`;
                              const displayPct = draftPercents[draftKey] ?? status.percentage;
                              const barColor = getProgressColor(displayPct);

                              return (
                                <td key={modelName} data-testid={`cell-${encodedEmail}-${modelName}`}>
                                  <div
                                    style={{
                                      display: "flex",
                                      alignItems: "center",
                                      gap: "0.5rem",
                                      whiteSpace: "nowrap",
                                    }}
                                  >
                                    {/* 1. Percent input */}
                                    <div
                                      style={{
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: "2px",
                                        flexShrink: 0,
                                      }}
                                    >
                                      <input
                                        type="number"
                                        min="0"
                                        max="100"
                                        disabled={isFakeTimeEnabled}
                                        value={percentInputDrafts[draftKey] ?? String(displayPct)}
                                        onChange={(e) => {
                                          const text = e.target.value;
                                          setPercentInputDrafts((prev) => ({ ...prev, [draftKey]: text }));
                                        }}
                                        onBlur={() => commitPercentInput(encodedEmail, modelName, status.percentage)}
                                        onKeyDown={(e) => {
                                          if (e.key === "Enter") {
                                            commitPercentInput(encodedEmail, modelName, status.percentage);
                                          } else if (e.key === "Escape") {
                                            removePercentInputDraft(draftKey);
                                          }
                                        }}
                                        style={{
                                          width: "44px",
                                          padding: "2px 4px",
                                          fontSize: "0.8rem",
                                          textAlign: "right",
                                          border: "1px solid #cbd5e1",
                                          borderRadius: "4px",
                                        }}
                                        data-testid={`input-percent-${encodedEmail}-${modelName}`}
                                      />
                                      <span style={{ color: "#64748b", fontWeight: 600, fontSize: "0.8rem" }}>%</span>
                                    </div>

                                    {/* 2. Progress bar */}
                                    <div
                                      style={{
                                        flex: "1 1 80px",
                                        minWidth: "60px",
                                        height: "10px",
                                        backgroundColor: "#e2e8f0",
                                        borderRadius: "5px",
                                        overflow: "hidden",
                                        cursor: isFakeTimeEnabled ? "not-allowed" : "pointer",
                                        position: "relative",
                                        userSelect: "none",
                                        // without it touch drag scrolls the page instead of moving the bar
                                        touchAction: "none",
                                      }}
                                      title="Click or drag to adjust percentage"
                                      role="slider"
                                      tabIndex={0}
                                      aria-label={`${modelName} available percentage`}
                                      aria-valuemin={0}
                                      aria-valuemax={100}
                                      aria-valuenow={displayPct}
                                      aria-disabled={isFakeTimeEnabled}
                                      onPointerDown={(e) => {
                                        // no capture = move and up are ignored too
                                        if (isFakeTimeEnabled) {
                                          return;
                                        }
                                        // capture: move / up events come to the bar also when the pointer is outside of it
                                        e.currentTarget.setPointerCapture(e.pointerId);
                                        startDraftPercent(encodedEmail, modelName);
                                        const newPct = calculatePercentFromEvent(e);
                                        handleDraftPercentChange(encodedEmail, modelName, newPct);
                                      }}
                                      onPointerMove={(e) => {
                                        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                                          const newPct = calculatePercentFromEvent(e);
                                          handleDraftPercentChange(encodedEmail, modelName, newPct);
                                        }
                                      }}
                                      onPointerUp={(e) => {
                                        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                                          e.currentTarget.releasePointerCapture(e.pointerId);
                                          const newPct = calculatePercentFromEvent(e);
                                          commitDraftPercent(encodedEmail, modelName, newPct);
                                        }
                                      }}
                                      onPointerCancel={() => {
                                        cancelDraftPercent(encodedEmail, modelName);
                                      }}
                                      onKeyDown={(e) => {
                                        const newPct = percentFromKey(e.key, displayPct);
                                        if (newPct !== undefined && !isFakeTimeEnabled) {
                                          e.preventDefault();
                                          if (!e.repeat) {
                                            startDraftPercent(encodedEmail, modelName);
                                          }
                                          handleDraftPercentChange(encodedEmail, modelName, newPct);
                                        }
                                      }}
                                      onKeyUp={(e) => {
                                        const pending = draftPercents[draftKey];
                                        if (pending !== undefined && percentFromKey(e.key, pending) !== undefined) {
                                          commitDraftPercent(encodedEmail, modelName, pending);
                                        }
                                      }}
                                      data-testid={`progressbar-wrapper-${encodedEmail}-${modelName}`}
                                    >
                                      <div
                                        style={{
                                          width: `${displayPct}%`,
                                          height: "100%",
                                          backgroundColor: barColor,
                                          pointerEvents: "none",
                                          transition: "width 0.1s ease, background-color 0.25s ease",
                                        }}
                                        data-testid={`progressbar-fill-${encodedEmail}-${modelName}`}
                                      />
                                    </div>

                                    {/* 3. Time left label — fixed width so progress bar is same size in every row */}
                                    <span
                                      style={{
                                        fontSize: "0.75rem",
                                        color: "#64748b",
                                        width: "90px",
                                        flexShrink: 0,
                                        overflow: "hidden",
                                        textOverflow: "ellipsis",
                                        whiteSpace: "nowrap",
                                      }}
                                    >
                                      {status.isRenewed ? (
                                        <strong style={{ color: "#10b981" }}>Renewed</strong>
                                      ) : (
                                        status.timeLeftLabel
                                      )}
                                    </span>

                                    {/* 4. Renews at timestamp — fixed width so progress bar is same size in every row */}
                                    <span
                                      style={{
                                        fontSize: "0.75rem",
                                        color: "#64748b",
                                        width: "160px",
                                        flexShrink: 0,
                                        overflow: "hidden",
                                        textOverflow: "ellipsis",
                                        whiteSpace: "nowrap",
                                      }}
                                      title={`Renews at: ${status.renewsAt}`}
                                    >
                                      {status.renewsAt}
                                    </span>

                                    {/* 5. Set Quota & Expired Now buttons */}
                                    {!compactMode ? (
                                      <div style={{ display: "inline-flex", gap: "4px", flexShrink: 0 }}>
                                        <button
                                          type="button"
                                          className="cf-btn cf-btn-secondary cf-btn-sm"
                                          style={{ fontSize: "0.7rem", padding: "2px 5px" }}
                                          onClick={() => {
                                            const modelKey = encodeModelKey(modelName);
                                            const existingModelData = acc.models ? acc.models[modelKey] : undefined;

                                            // the same value as displayed in the row (100 when renewed or no data yet)
                                            const initialPercent = String(status.percentage);
                                            let initialHours = String(settings.renewalHours);

                                            if (existingModelData) {
                                              if (existingModelData.renewsAt) {
                                                const renewsAtMs = new Date(existingModelData.renewsAt).getTime();
                                                const diffHours = (renewsAtMs - Date.now()) / (1000 * 60 * 60);
                                                if (diffHours > 0) {
                                                  initialHours = (Math.round(diffHours * 10) / 10).toString();
                                                }
                                              }
                                            }

                                            setActiveQuotaModal({
                                              encodedEmail,
                                              modelName,
                                              percent: initialPercent,
                                              hoursUntilRenew: initialHours,
                                            });
                                          }}
                                          disabled={isFakeTimeEnabled}
                                          title="Set model percentage and hours until renew"
                                          data-testid={`btn-set-quota-${encodedEmail}-${modelName}`}
                                        >
                                          Set Quota...
                                        </button>
                                        <button
                                          type="button"
                                          className="cf-btn cf-btn-secondary cf-btn-sm"
                                          style={{ fontSize: "0.7rem", padding: "2px 5px" }}
                                          onClick={(e) => openExpiredConfirm(e.currentTarget, encodedEmail, modelName)}
                                          disabled={isFakeTimeEnabled || pending[`expired::${draftKey}`]}
                                          title={`Mark expired now (0%, renews in ${settings.renewalHours}h)`}
                                          data-testid={`btn-expired-now-${encodedEmail}-${modelName}`}
                                        >
                                          Expired Now
                                        </button>
                                      </div>
                                    ) : null}
                                  </div>
                                </td>
                              );
                            })}

                            <td style={{ display: compactMode ? "none" : undefined }}>
                              <div className="cf-action-buttons">
                                <button
                                  type="button"
                                  className="cf-btn cf-btn-secondary cf-btn-sm"
                                  onClick={() => {
                                    setEditingNoteKey(encodedEmail);
                                    setEditedNoteValue(acc.notes || "");
                                  }}
                                  title="Add or edit note for this account"
                                  data-testid={`button-note-account-${encodedEmail}`}
                                >
                                  Note
                                </button>
                                <button
                                  type="button"
                                  className="cf-btn cf-btn-secondary cf-btn-sm"
                                  onClick={() => {
                                    setEditingAccountKey(encodedEmail);
                                    setEditedEmailValue(rawEmail);
                                    setEditedDisabledValue(Boolean(acc.disabled));
                                    setEditAccountError(null);
                                  }}
                                  title="Edit account email, disabled state, or delete"
                                  data-testid={`button-edit-account-${encodedEmail}`}
                                >
                                  Edit
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td
                          colSpan={renderedColumnsCount}
                          style={{ textAlign: "center", padding: "2rem", color: "#64748b" }}
                          data-testid="cell-empty-table"
                        >
                          {hiddenDisabledCount > 0
                            ? `All accounts are disabled (${hiddenDisabledCount} hidden). Tick "Show disabled accounts" to see them.`
                            : "No Antigravity accounts registered yet. Use the form above to add an account."}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </main>

        {/* Set Model Quota Modal */}
        {activeQuotaModal ? (
          <div className="cf-modal-backdrop" data-testid="modal-set-model-quota">
            <div className="cf-modal-dialog">
              <div className="cf-modal-header">
                <h3>
                  Set Quota: {activeQuotaModal.modelName} ({maskEmail(decodeEmailKey(activeQuotaModal.encodedEmail))})
                </h3>
                <button
                  type="button"
                  className="cf-btn-close"
                  onClick={() => setActiveQuotaModal(null)}
                  data-testid="button-close-quota-modal"
                >
                  &times;
                </button>
              </div>

              <div className="cf-modal-body">
                <div className="cf-form-group">
                  <label htmlFor="modalModelPercentageInput">Model Available Percentage (0 - 100%)</label>
                  <input
                    id="modalModelPercentageInput"
                    type="number"
                    min="0"
                    max="100"
                    value={activeQuotaModal.percent}
                    onChange={(e) =>
                      setActiveQuotaModal({
                        ...activeQuotaModal,
                        percent: e.target.value,
                        error: undefined,
                      })
                    }
                    data-testid="input-modal-model-percent"
                  />
                  <span className="cf-help-text">
                    Specify current remaining capacity for this model (e.g. 0% if exhausted, 40% if partially used).
                  </span>
                </div>

                <div className="cf-form-group">
                  <label htmlFor="modalHoursRenewInput">In how many hours will quota renew? (Float allowed)</label>
                  <input
                    id="modalHoursRenewInput"
                    type="number"
                    step="0.1"
                    min="0"
                    value={activeQuotaModal.hoursUntilRenew}
                    onChange={(e) =>
                      setActiveQuotaModal({
                        ...activeQuotaModal,
                        hoursUntilRenew: e.target.value,
                        error: undefined,
                      })
                    }
                    data-testid="input-modal-hours-renew"
                  />
                  <span className="cf-help-text">
                    Calculates future renewsAt timestamp by adding these hours to current time.
                  </span>
                  {parseFloat(activeQuotaModal.hoursUntilRenew) === 0 ? (
                    <span className="cf-help-text" data-testid="hint-modal-hours-zero">
                      <strong>0h = renewed right away:</strong> the model will show 100%, the percentage above is
                      ignored.
                    </span>
                  ) : null}
                </div>
                {activeQuotaModal.error ? (
                  <div className="cf-form-error" role="alert" data-testid="error-quota-modal">
                    {activeQuotaModal.error}
                  </div>
                ) : null}
              </div>

              <div className="cf-modal-footer">
                <button
                  type="button"
                  className="cf-btn cf-btn-secondary"
                  onClick={() => setActiveQuotaModal(null)}
                  data-testid="button-cancel-quota-modal"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="cf-btn cf-btn-primary"
                  onClick={() => withPending("quota", handleSaveQuotaModal)}
                  disabled={pending["quota"]}
                  data-testid="button-save-quota-modal"
                >
                  Save Quota
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {/* Edit Account Modal */}
        {editingAccountKey ? (
          <div className="cf-modal-backdrop" data-testid="modal-edit-account">
            <div className="cf-modal-dialog">
              <div className="cf-modal-header">
                <h3>Edit Account: {maskEmail(decodeEmailKey(editingAccountKey))}</h3>
                <button
                  type="button"
                  className="cf-btn-close"
                  onClick={() => setEditingAccountKey(null)}
                  data-testid="button-close-edit-modal"
                >
                  &times;
                </button>
              </div>

              <div className="cf-modal-body">
                <div className="cf-form-group">
                  <label htmlFor="editEmailInput">Email Address</label>
                  <input
                    id="editEmailInput"
                    type="email"
                    value={editedEmailValue}
                    onChange={(e) => {
                      setEditedEmailValue(e.target.value);
                      setEditAccountError(null);
                    }}
                    required
                    data-testid="input-edit-account-email"
                  />
                  <span className="cf-help-text">
                    Renaming the email address will transfer usage and percentages to the new key.
                  </span>
                  {editAccountError ? (
                    <div className="cf-form-error" role="alert" data-testid="error-edit-account">
                      {editAccountError}
                    </div>
                  ) : null}
                </div>

                <div className="cf-form-group" style={{ marginTop: "0.5rem" }}>
                  <label
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "0.5rem",
                      cursor: "pointer",
                      fontSize: "0.9rem",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={editedDisabledValue}
                      onChange={(e) => setEditedDisabledValue(e.target.checked)}
                      data-testid="checkbox-edit-account-disabled"
                    />
                    Mark account as disabled
                  </label>
                  <span className="cf-help-text">
                    Disabled accounts are hidden from view unless "Show disabled accounts" is checked.
                  </span>
                </div>

                {/* Two-stage explanation notice */}
                <div
                  style={{
                    backgroundColor: "#f8fafc",
                    border: "1px solid #e2e8f0",
                    borderRadius: "4px",
                    padding: "0.75rem",
                    fontSize: "0.8rem",
                    color: "#475569",
                    lineHeight: 1.4,
                  }}
                  data-testid="notice-two-stage-process"
                >
                  <strong>Two-Stage Deletion Process:</strong>
                  <br />
                  1. Active accounts must first be marked as <em>Disabled</em>.
                  <br />
                  2. Permanent <em>Delete</em> is available only after an account has been disabled.
                </div>
              </div>

              <div className="cf-modal-footer" style={{ display: "flex", justifyContent: "space-between" }}>
                <div>
                  {editedDisabledValue ? (
                    <button
                      type="button"
                      className="cf-btn cf-btn-danger"
                      onClick={() => {
                        setConfirmDialog({
                          accountKey: editingAccountKey,
                          action: "delete",
                        });
                      }}
                      title="Permanently remove account"
                      data-testid="button-delete-from-modal"
                    >
                      Delete Account
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="cf-btn cf-btn-secondary"
                      style={{ color: "#d97706", borderColor: "#fde68a", backgroundColor: "#fffbeb" }}
                      onClick={() => {
                        setConfirmDialog({
                          accountKey: editingAccountKey,
                          action: "disable",
                        });
                      }}
                      title="Disable this account"
                      data-testid="button-disable-from-modal"
                    >
                      Disable Account
                    </button>
                  )}
                </div>

                <div style={{ display: "flex", gap: "0.5rem" }}>
                  <button
                    type="button"
                    className="cf-btn cf-btn-secondary"
                    onClick={() => setEditingAccountKey(null)}
                    data-testid="button-cancel-edit-modal"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="cf-btn cf-btn-primary"
                    onClick={() => withPending("edit-account", handleSaveEditedAccount)}
                    disabled={pending["edit-account"]}
                    data-testid="button-save-edit-modal"
                  >
                    Save Changes
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {/* Confirmation Modal for Two-Stage Disabling & Deletion */}
        {confirmDialog ? (
          <div className="cf-modal-backdrop" style={{ zIndex: 1100 }} data-testid="modal-confirm-action">
            <div className="cf-modal-dialog" style={{ maxWidth: "420px" }}>
              <div className="cf-modal-header">
                <h3>
                  {confirmDialog.action === "delete" ? "Confirm Permanent Deletion" : "Confirm Account Disabling"}
                </h3>
                <button
                  type="button"
                  className="cf-btn-close"
                  onClick={() => setConfirmDialog(null)}
                  data-testid="button-close-confirm-modal"
                >
                  &times;
                </button>
              </div>

              <div className="cf-modal-body" style={{ fontSize: "0.9rem", color: "#334155" }}>
                {confirmDialog.action === "delete" ? (
                  <p>
                    Are you sure you want to permanently delete account{" "}
                    <strong>{maskEmail(decodeEmailKey(confirmDialog.accountKey))}</strong>? This operation cannot be undone.
                  </p>
                ) : (
                  <p>
                    Are you sure you want to disable account{" "}
                    <strong>{maskEmail(decodeEmailKey(confirmDialog.accountKey))}</strong>
                    ? It will be hidden from the default view until you enable "Show disabled accounts".
                  </p>
                )}
              </div>

              <div className="cf-modal-footer">
                <button
                  type="button"
                  className="cf-btn cf-btn-secondary"
                  onClick={() => setConfirmDialog(null)}
                  data-testid="button-cancel-confirm"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className={confirmDialog.action === "delete" ? "cf-btn cf-btn-danger" : "cf-btn cf-btn-primary"}
                  disabled={pending["confirm"]}
                  onClick={() => withPending("confirm", async () => {
                    const targetKey = confirmDialog.accountKey;
                    if (confirmDialog.action === "delete") {
                      await handleDeleteAccount(targetKey);
                      setConfirmDialog(null);
                      setEditingAccountKey(null);
                    } else {
                      // Mark account as disabled
                      setEditedDisabledValue(true);
                      const targetAccount = accounts[targetKey] || {};
                      const updatedAccount: AccountUsage = {
                        ...targetAccount,
                        disabled: true,
                      };
                      try {
                        await set({
                          key: ["list", targetKey],
                          data: updatedAccount,
                        });
                        setAccounts((prev) => ({
                          ...prev,
                          [targetKey]: updatedAccount,
                        }));
                      } catch (err) {
                        reportError("Failed to disable account", err);
                      }
                      setConfirmDialog(null);
                    }
                  })}
                  data-testid="button-confirm-action"
                >
                  {confirmDialog.action === "delete" ? "Yes, Permanently Delete" : "Yes, Disable Account"}
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {/* Note Modal */}
        {editingNoteKey ? (
          <div className="cf-modal-backdrop" data-testid="modal-edit-note">
            <div className="cf-modal-dialog">
              <div className="cf-modal-header">
                <h3>Account Note: {maskEmail(decodeEmailKey(editingNoteKey))}</h3>
                <button
                  type="button"
                  className="cf-btn-close"
                  onClick={() => setEditingNoteKey(null)}
                  data-testid="button-close-note-modal"
                >
                  &times;
                </button>
              </div>

              <div className="cf-modal-body">
                <div className="cf-form-group">
                  <label htmlFor="editNoteTextarea">Note</label>
                  <textarea
                    id="editNoteTextarea"
                    rows={5}
                    value={editedNoteValue}
                    onChange={(e) => setEditedNoteValue(e.target.value)}
                    placeholder="Enter any notes, credentials reminder, or usage details..."
                    style={{
                      width: "100%",
                      padding: "0.5rem",
                      fontSize: "0.9rem",
                      border: "1px solid #cbd5e1",
                      borderRadius: "4px",
                      boxSizing: "border-box",
                      fontFamily: "inherit",
                    }}
                    data-testid="textarea-account-note"
                  />
                  <span className="cf-help-text">
                    When note is not empty, a 📝 icon will appear in the table column.
                  </span>
                </div>
              </div>

              <div className="cf-modal-footer">
                <button
                  type="button"
                  className="cf-btn cf-btn-secondary"
                  onClick={() => setEditedNoteValue("")}
                  title="Clear note text"
                  data-testid="button-clear-note-modal"
                >
                  Clear
                </button>
                <button
                  type="button"
                  className="cf-btn cf-btn-secondary"
                  onClick={() => setEditingNoteKey(null)}
                  data-testid="button-cancel-note-modal"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="cf-btn cf-btn-primary"
                  onClick={() => withPending("note", handleSaveAccountNote)}
                  disabled={pending["note"]}
                  data-testid="button-save-note-modal"
                >
                  Save Note
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {/* Errors reported by reportError() - <alert-box> web component is loaded in index.html (alert-box.js) */}
        {reportedErrors.length > 0 ? (
          <div className="cf-error-stack" data-testid="error-stack">
            {reportedErrors.map((item) =>
              // createElement: custom element is not known to JSX types
              React.createElement(
                "alert-box",
                { key: item.id, type: "caution", alert: "Error", role: "alert", "data-testid": `error-${item.id}` },
                <div>{item.message}</div>,
                item.detail ? <div className="cf-error-detail">{item.detail}</div> : null,
                <button
                  type="button"
                  className="cf-btn cf-btn-secondary cf-btn-sm"
                  onClick={() => dismissError(item.id)}
                  data-testid={`button-dismiss-error-${item.id}`}
                >
                  Dismiss
                </button>,
              ),
            )}
          </div>
        ) : null}

        {/* Confirmation of "Expired Now", see openExpiredConfirm. Spread: "popover" is not in types of react 18 */}
        <div
          ref={expiredConfirmRef}
          {...{ popover: "auto" }}
          data-popover
          className="top cf-popconfirm"
          data-testid="popconfirm-expired-now"
        >
          {expiredTarget ? (
            <p>
              Mark <strong>{expiredTarget.modelName}</strong> of{" "}
              <strong>{maskEmail(decodeEmailKey(expiredTarget.encodedEmail))}</strong> as expired?
              <br />
              Sets 0% and renewal in {settings.renewalHours}h, current values are lost.
            </p>
          ) : null}
          <div className="cf-popconfirm-buttons">
            <button
              ref={expiredConfirmNoRef}
              type="button"
              className="cf-btn cf-btn-secondary cf-btn-sm"
              onClick={closeExpiredConfirm}
              data-testid="button-expired-now-no"
            >
              No
            </button>
            <button
              type="button"
              className="cf-btn cf-btn-danger cf-btn-sm"
              onClick={handleExpiredConfirmed}
              data-testid="button-expired-now-yes"
            >
              Yes, expired
            </button>
          </div>
        </div>

        {/* Footer with Firebase console dashboard link - straight to the data of this page */}
        {consoleUrl ? (
          <footer className="cf-footer" data-testid="footer-container">
            <a href={consoleUrl} target="_blank" rel="noopener noreferrer" data-testid="link-firebase-dashboard">
              Data of this page in Firebase Console
            </a>
          </footer>
        ) : null}
      </div>
    );
  } else {
    return (
      <div className="cf-app-container">
        {/* shared "not ready" screen with "Sign in" button - the only way back in after "Sign out" (ready: false) */}
        <div data-testid="connecting-screen">
          <CustomStateGate ready={ready} error={error} signIn={signIn} />
        </div>
      </div>
    );
  }
}

/**
 * Last line of defence: an exception thrown during render unmounts the whole React tree, which without
 * a boundary leaves an empty white page. Here the user gets the message and a "Reload" button instead.
 */
class AntigravityErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("Antigravity tracker crashed:", error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="cf-app-container" data-testid="crash-screen">
          <div className="cf-crash-screen">
            <h1>Something went wrong</h1>
            <p>{this.state.error.message}</p>
            <button
              type="button"
              className="cf-btn cf-btn-primary"
              onClick={() => window.location.reload()}
              data-testid="button-reload-after-crash"
            >
              Reload
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

const rootElement = document.getElementById("root");
if (rootElement) {
  const root = ReactDOM.createRoot(rootElement);
  root.render(
    <AntigravityErrorBoundary>
      <AntigravityTracker />
    </AntigravityErrorBoundary>,
  );
}

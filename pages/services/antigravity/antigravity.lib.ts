/**
 * Antigravity tracker - types of the stored data and pure functions (no React, no storage).
 *
 * Purpose: rules of the tracker (keys in the database, when a quota is renewed, defaults) in one place, used by the
 * hook with data (useAntigravityData.ts) and by the views, possible to test without a browser.
 */

/**
 * Settings data structure for Antigravity AI tracking
 */
export interface AntigravitySettings {
  renewalHours: number;
  models: string[];
  current?: string;
}

/**
 * Single model state per account:
 * modelPercentage: number (0-100)
 * renewsAt: ISO string timestamp / date representation
 */
export interface ModelUsageData {
  modelPercentage: number;
  renewsAt: string;
}

/**
 * Single account usage tracking structure
 */
export interface AccountUsage {
  models?: Record<string, ModelUsageData>;
  notes?: string;
  disabled?: boolean;
}

// key: email encoded with encodeEmailKey()
export type Accounts = Record<string, AccountUsage>;

/**
 * Firebase Realtime Database schema under section 'antigravity_cli'
 */
export interface AntigravityDatabaseData {
  settings?: AntigravitySettings;
  list?: Accounts;
}

// name of the section in the custom state, the data lives under users/<userId>/<SECTION>
export const SECTION = "antigravity_cli";

// used before the data is loaded and for every field missing in the database
export const DEFAULT_SETTINGS: AntigravitySettings = {
  renewalHours: 24,
  models: ["gemini-2.5-pro", "gemini-2.5-flash", "claude-3-7-sonnet"],
};

export const HOUR_MS = 60 * 60 * 1000;

/**
 * Settings from the database completed with defaults
 */
export function normalizeSettings(stored: Partial<AntigravitySettings>): AntigravitySettings {
  const settings: AntigravitySettings = {
    renewalHours: typeof stored.renewalHours === "number" ? stored.renewalHours : DEFAULT_SETTINGS.renewalHours,
    models: Array.isArray(stored.models) ? stored.models : DEFAULT_SETTINGS.models,
  };
  // key 'current' is added only when there is a value - object with 'current: undefined' is rejected by Firebase on write
  if (typeof stored.current === "string") {
    settings.current = stored.current;
  }
  return settings;
}

/**
 * Escapes email address to be safe as a Firebase Realtime Database key.
 * Firebase disallows: '.', '#', '$', '/', '[', ']'
 */
export function encodeEmailKey(email: string): string {
  return email.trim().replace(/\./g, ",");
}

/**
 * Decodes email key from Firebase representation back to standard email
 */
export function decodeEmailKey(key: string): string {
  return key.replace(/,/g, ".");
}

/**
 * Escapes arbitrary model name string (which can contain '.', '/', '$', etc. like 'Gemini 3.8 Flash')
 * to be safe as a Firebase Realtime Database child key.
 */
export function encodeModelKey(modelName: string): string {
  return encodeURIComponent(modelName).replace(/\./g, "%2E");
}

/**
 * Masks the username part of an email address with stars.
 * e.g. "user@gmail.com" -> "****@gmail.com"
 */
export function maskEmail(email: string): string {
  const atIdx = email.indexOf("@");
  if (atIdx <= 0) return email;
  return "*".repeat(atIdx) + email.slice(atIdx);
}

/**
 * Helper to format duration in remaining hours and minutes
 */
export function formatTimeLeft(remainingMs: number): string {
  const totalMinutes = Math.floor(remainingMs / (1000 * 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours}h ${minutes}m left`;
}

export function clampPercent(percent: number): number {
  return Math.max(0, Math.min(100, percent));
}

export interface ModelStatus {
  isRenewed: boolean;
  percentage: number;
  // formatted date, "Unset" when there is no data
  renewsAt: string;
  // 0 when renewed
  remainingMs: number;
}

/**
 * Helper to inspect model status for a given account at the given time.
 * If now >= renewsAt: account model quota is renewed -> 100% available
 * Otherwise: model is in cooldown -> displays stored modelPercentage and time left.
 */
export function getModelStatus(account: AccountUsage, modelName: string, now: number): ModelStatus {
  const modelKey = encodeModelKey(modelName);
  const modelData = account.models ? account.models[modelKey] : undefined;

  if (modelData) {
    const renewsAtMs = new Date(modelData.renewsAt).getTime();
    const remainingMs = renewsAtMs - now;
    const renewsAt = new Date(renewsAtMs).toLocaleString();

    if (remainingMs > 0) {
      return { isRenewed: false, percentage: modelData.modelPercentage, renewsAt, remainingMs };
    } else {
      return { isRenewed: true, percentage: 100, renewsAt, remainingMs: 0 };
    }
  } else {
    return { isRenewed: true, percentage: 100, renewsAt: "Unset", remainingMs: 0 };
  }
}

// Table sorting: can sort by account email, or any model's percentage or renewsAt
export type SortType = "email" | "percentage" | "renewsAt";
export interface SortConfig {
  modelName?: string;
  type: SortType;
  direction: "asc" | "desc";
}

/**
 * 3-mode header sort click: unsorted -> asc -> desc -> unsorted
 */
export function nextSort(current: SortConfig | null, type: SortType, modelName?: string): SortConfig | null {
  if (current && current.type === type && current.modelName === modelName) {
    return current.direction === "asc" ? { type, modelName, direction: "desc" } : null;
  } else {
    return { type, modelName, direction: "asc" };
  }
}

/**
 * Sorts accounts: if an account is marked 'current', it stays on top.
 */
export function sortAccounts(
  entries: [string, AccountUsage][],
  sort: SortConfig | null,
  current: string | undefined,
  now: number,
): [string, AccountUsage][] {
  // value of every account computed once, not on every comparison
  const values = new Map<string, number>();
  if (sort && sort.type !== "email" && sort.modelName) {
    for (const [encodedEmail, account] of entries) {
      const status = getModelStatus(account, sort.modelName, now);
      // time left, not the timestamp: renewed models and models without data are all 0 (equal),
      // timestamp from the past or 0 would order them by something what means nothing
      values.set(encodedEmail, sort.type === "percentage" ? status.percentage : status.remainingMs);
    }
  }

  return [...entries].sort(([a], [b]) => {
    if (a === current) return -1;
    if (b === current) return 1;
    if (!sort) return 0;

    const order =
      sort.type === "email"
        ? decodeEmailKey(a).localeCompare(decodeEmailKey(b))
        : (values.get(a) ?? 0) - (values.get(b) ?? 0);
    return sort.direction === "asc" ? order : -order;
  });
}

/**
 * Link to the data of this page in the Firebase console, built from env exposed in /public/preprocessed.js.
 * Format: /project/<project id>/database/<database instance>/data/~2Fusers~2F...
 * ("~2F" is "/" - the console encodes the path as an url component with "~" in place of "%").
 * Returns undefined when env is not available - then no link is rendered.
 */
export function firebaseConsoleUrl(userId: string | undefined): string | undefined {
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

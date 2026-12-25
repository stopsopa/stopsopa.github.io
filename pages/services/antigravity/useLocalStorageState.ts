/**
 * React state which survives reload of the page (localStorage, stored as JSON).
 *
 *   const [compact, setCompact] = useLocalStorageState("antigravity_compact_mode", false, Boolean);
 *
 * - parse: gets the stored value (JSON.parse of it), returns a valid one - content of localStorage is not trusted
 * - save: state + localStorage
 * - setTemporary (third element): only the state, for values changing many times per second (dragging), end with save
 *
 * Storage not available / full / broken JSON: works like normal state.
 */
import { useState } from "react";

export default function useLocalStorageState<T>(key: string, initial: T, parse: (stored: unknown) => T) {
  const [value, setTemporary] = useState<T>(() => {
    try {
      const stored = localStorage.getItem(key);
      return stored === null ? initial : parse(JSON.parse(stored));
    } catch {
      return initial;
    }
  });

  function save(next: T) {
    setTemporary(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // ignore
    }
  }

  return [value, save, setTemporary] as const;
}

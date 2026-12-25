/**
 * Pending state of actions writing to the database, by name of the action.
 *
 *   const { pending, withPending } = usePending();
 *   <button disabled={pending["note"]} onClick={() => withPending("note", save)}>Save</button>
 *
 * - withPending(name, fn) ignores the call when the same action is still running (double click = one write)
 * - pending[name] is used to disable the button for that time
 * The ref is the real guard (synchronous), the state is only for rendering.
 */
import { useRef, useState } from "react";

export default function usePending() {
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const pendingRef = useRef<Record<string, boolean>>({});

  async function withPending(name: string, fn: () => Promise<unknown>) {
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

  return { pending, withPending };
}

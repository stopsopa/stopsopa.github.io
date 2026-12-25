/**
 * Resizable columns of the accounts table, widths are kept in localStorage.
 * Model and fixed utility columns have explicit pixel widths.
 * "account" is excluded so it takes all remaining horizontal space.
 */
import { useEffect, useRef } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { encodeModelKey } from "./antigravity.lib.ts";
import useLocalStorageState from "./useLocalStorageState.ts";

type Widths = Record<string, number>;

const DEFAULT_WIDTHS: Widths = {
  current: 60,
  note: 60,
  actions: 120,
};
const DEFAULT_MODEL_WIDTH = 460;
const MIN_WIDTH = 50;

export const modelColumn = (modelName: string) => `model_${encodeModelKey(modelName)}`;

// only finite positive numbers are taken
function parseWidths(stored: unknown): Widths {
  const widths = { ...DEFAULT_WIDTHS };
  Object.entries(stored || {}).forEach(([column, width]) => {
    if (typeof width === "number" && Number.isFinite(width) && width > 0) {
      widths[column] = width;
    }
  });
  return widths;
}

export default function useColumnWidths(models: string[]) {
  const [widths, saveWidths, setWidths] = useLocalStorageState<Widths>(
    "antigravity_table_col_widths_v2",
    DEFAULT_WIDTHS,
    parseWidths,
  );

  // Forgets widths of columns of models removed from settings, otherwise they stay in localStorage forever
  const previousModels = useRef(models);
  useEffect(() => {
    const removed = previousModels.current.filter((model) => !models.includes(model));
    previousModels.current = models;
    if (removed.some((model) => modelColumn(model) in widths)) {
      const next = { ...widths };
      removed.forEach((model) => {
        delete next[modelColumn(model)];
      });
      saveWidths(next);
    }
  }, [models]);

  function widthOf(column: string): string {
    return `${widths[column] ?? DEFAULT_MODEL_WIDTH}px`;
  }

  /**
   * Starts dragging column resizer handle (mouse and touch).
   * Pointer is captured by the handle, so all events of the drag come to it also when the pointer is outside.
   * Moves change only the state, localStorage is written once - at the end of the drag.
   */
  function startResize(e: ReactPointerEvent<HTMLElement>, column: string) {
    if (e.button !== 0) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget;
    const pointerId = e.pointerId;
    const th = handle.closest("th");
    const startX = e.clientX;
    const startWidth = th ? th.getBoundingClientRect().width : widths[column] || 150;
    let lastWidth: number | null = null;

    function handlePointerMove(moveEv: PointerEvent) {
      if (moveEv.pointerId === pointerId) {
        const newWidth = Math.max(MIN_WIDTH, Math.round(startWidth + moveEv.clientX - startX));
        lastWidth = newWidth;
        setWidths((prev) => ({ ...prev, [column]: newWidth }));
      }
    }

    function handlePointerEnd(endEv: PointerEvent) {
      if (endEv.pointerId === pointerId) {
        handle.removeEventListener("pointermove", handlePointerMove);
        handle.removeEventListener("pointerup", handlePointerEnd);
        handle.removeEventListener("pointercancel", handlePointerEnd);
        if (lastWidth !== null) {
          saveWidths({ ...widths, [column]: lastWidth });
        }
      }
    }

    handle.setPointerCapture(pointerId);
    handle.addEventListener("pointermove", handlePointerMove);
    handle.addEventListener("pointerup", handlePointerEnd);
    handle.addEventListener("pointercancel", handlePointerEnd);
  }

  return { widthOf, startResize };
}

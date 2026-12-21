/**
 * React hook to resize a floating panel which is anchored to one corner of the viewport (position: fixed),
 * by dragging a handle placed in the opposite corner of the panel.
 *
 * Why: native css "resize" has its handle always in the bottom right corner. For a panel pinned to the bottom right
 * (RecordedSteps.jsx) or top right (StepPlayer.jsx) corner of the viewport that handle is in the wrong place:
 * the panel has to grow in the direction away from the corner it is pinned to.
 *
 * Size can be remembered in localStorage (storageKey): saved when dragging ends, restored on the next visit.
 *
 * Usage:
 *   const { size, handleProps } = useCornerResize({
 *     initial: { width: 420, height: 250 },
 *     storageKey: "macro_steps_size", // optional, without it the size is forgotten after reload
 *     horizontal: "left", // moving the handle to the left makes the panel wider ("right" - the opposite)
 *     vertical: "up",     // moving the handle up makes the panel taller ("down" - the opposite)
 *   });
 *
 *   <div style={{ width: `${size.width}px`, height: `${size.height}px` }}>
 *     <div className="handle" {...handleProps} />
 *   </div>
 */
import { useRef, useState } from "react";

const defaultMin = { width: 200, height: 100 };

const viewportMargin = 20; // 10px from the edge panel is pinned to (css) + 10px from the opposite one

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Size saved earlier under the key or undefined (nothing saved, broken value, localStorage not available)
 */
function restore(storageKey) {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));

    if (Number.isFinite(saved.width) && Number.isFinite(saved.height)) {
      return { width: saved.width, height: saved.height };
    }
  } catch (e) {}
}

function save(storageKey, size) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(size));
  } catch (e) {
    console.log("useCornerResize.js error: can't save the size: ", e);
  }
}

export default function useCornerResize({
  initial,
  min = defaultMin,
  horizontal = "left",
  vertical = "up",
  storageKey,
}) {
  const [size, setSize] = useState(() => (storageKey && restore(storageKey)) || initial);

  const sizeRef = useRef(size); // the newest size for onPointerEnd, state there might be one render behind

  const dragRef = useRef(null); // { x, y, width, height } from the moment when dragging started

  function onPointerDown(e) {
    e.preventDefault();

    e.currentTarget.setPointerCapture(e.pointerId);

    dragRef.current = { x: e.clientX, y: e.clientY, width: size.width, height: size.height };
  }

  function onPointerMove(e) {
    const start = dragRef.current;

    if (start) {
      const dx = horizontal === "left" ? start.x - e.clientX : e.clientX - start.x;

      const dy = vertical === "up" ? start.y - e.clientY : e.clientY - start.y;

      const next = {
        width: clamp(start.width + dx, min.width, window.innerWidth - viewportMargin),
        height: clamp(start.height + dy, min.height, window.innerHeight - viewportMargin),
      };

      sizeRef.current = next;

      setSize(next);
    }
  }

  function onPointerEnd() {
    if (dragRef.current && storageKey) {
      save(storageKey, sizeRef.current);
    }

    dragRef.current = null;
  }

  return {
    size,
    handleProps: {
      onPointerDown,
      onPointerMove,
      onPointerUp: onPointerEnd,
      onPointerCancel: onPointerEnd,
    },
  };
}

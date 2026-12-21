/**
 * React hook to resize a floating panel which is anchored to one corner of the viewport (position: fixed),
 * by dragging a handle placed in the opposite corner of the panel.
 *
 * Why: native css "resize" has its handle always in the bottom right corner. For a panel pinned to the bottom right
 * (RecordedSteps.jsx) or top right (StepPlayer.jsx) corner of the viewport that handle is in the wrong place:
 * the panel has to grow in the direction away from the corner it is pinned to.
 *
 * Usage:
 *   const { size, handleProps } = useCornerResize({
 *     initial: { width: 420, height: 250 },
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

export default function useCornerResize({ initial, min = defaultMin, horizontal = "left", vertical = "up" }) {
  const [size, setSize] = useState(initial);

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

      setSize({
        width: clamp(start.width + dx, min.width, window.innerWidth - viewportMargin),
        height: clamp(start.height + dy, min.height, window.innerHeight - viewportMargin),
      });
    }
  }

  function onPointerEnd() {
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

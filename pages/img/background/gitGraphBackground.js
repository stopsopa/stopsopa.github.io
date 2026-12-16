/**
 * Endless, animated version of /img/tree-top.crf15.avif (git graph drawn as a page background, see css/main.css).
 *
 * Static image has an end and can only be repeated. Here the graph is generated row by row and drawn on canvas,
 * so branches keep growing from bottom to top, forking and joining, for as long as the page is open.
 *
 * How it fills the document (graph is attached to the document, so it scrolls together with the content):
 *   1. graph starts at the very bottom of the document and grows fast through the part below the viewport
 *   2. from the bottom of the viewport it grows with normal `speed`, up to the top (or `topOffset` px below it)
 *   3. head stays there, and new rows push everything what is below down
 *   4. after scrolling down the head moves down with the top of the viewport: rows stay where they are in the document,
 *      only those above the head are hidden
 *   5. after scrolling up the head stays where it was and grows from there: fast when it is below the viewport,
 *      with normal speed when it is visible
 *   6. when the document gets higher there are only straight lines in the new part, they are pushed down like in 3.
 *      After scrolling there graph starts to grow from the top of the viewport.
 *
 * How it is drawn:
 *   - rows just above the head are generated: each one adds dots (commits) and edges (merges, forks)
 *   - everything is drawn clipped to the head, this is what gives the impression of growing
 *   - rows pushed below the bottom of the document are forgotten, so memory depends only on the height of the document,
 *     not on the time. Only visible rows are visited in each frame, so its cost doesn't depend even on the height.
 *   - animation is stopped when the container is not visible (display: none)
 *   - canvas with the height of the whole document would exceed limits of browsers, so it covers only the viewport
 *     and one more above and below it. It is moved along the container, which is never visible because parts of
 *     the document next to the viewport are already painted when browser scrolls to them.
 *
 * Random vs loop: with `loopRows: 0` the pattern never repeats. With `loopRows: n` random generator is restarted
 * with the same seed every n rows, and lanes never end, so the end of one cycle always fits the start of the next.
 *
 * Canvas stays transparent, control its visibility with css `opacity`.
 *
 * Usage (container has to cover the whole height of the document, see background.html):
 *   import gitGraphBackground from "/pages/img/background/gitGraphBackground.js";
 *
 *   const graph = gitGraphBackground(document.querySelector(".container"), { speed: 3 });
 *   graph.set({ speed: 10 });     // change speed, without restart
 *   graph.set({ loopRows: 40 });  // change pattern, starts growing from the bottom of the document again
 *   graph.destroy();
 */

const defaults = {
  // rows per second
  speed: 3,
  // 0 - random without end, n - the same pattern every n rows
  loopRows: 0,
  seed: 1,
  // how many px below the top of the viewport the head stops, for pages with something covering the top
  topOffset: 0,
  // max number of lanes counting from the left, less when container is too narrow for them
  maxLanes: 5,
  // distance between lanes and between rows in px
  laneGap: 22,
  rowGap: 26,
  lineWidth: 4,
  dotRadius: 7,
  // the same colors and order as in tree-top image
  colors: ["#008da6", "#bf2600", "#ff8b00", "#006644", "#403294", "#0065ff", "#0747a6"],
};

// options which can change without generating the graph from scratch
const liveOptions = ["speed", "topOffset"];

// tips of lanes are up to that many rows below the head (see tipOf)
const HEAD_ROWS = 4;

// growth below the viewport: at least that many px per second, or that part of the missing distance per second,
// so it takes about a second or two no matter how long the document is
const FAST_PIXELS = 3000;
const FAST_PART = 4;

// one action per row for a group of that many lanes
const GROUP = 7;

// rows a branch has to live before it can end, and rows before its lane can be used again
const MIN_LIFE = 6;
const MIN_GAP = 3;

// small seeded random generator (mulberry32), Math.random() can't be restarted and loop needs that
function createRandom(seed) {
  let a = seed >>> 0;

  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (value) => Math.min(1, Math.max(0, value));

// grows slightly over 1 and comes back
function easeOutBack(t) {
  return 1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2);
}

export default function gitGraphBackground(container, options = {}) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  let opt = { ...defaults, ...options };
  // size of the container
  let width = 0;
  let height = 0;
  // position of the viewport and of the canvas, relative to the top of the container
  let viewTop = 0;
  let viewBottom = 0;
  let canvasTop = 0;
  let canvasHeight = 0;
  let frame = 0;
  let lastTime = 0;

  let random;
  // (fractional) number of the row up to which the graph has grown
  let tip;
  // where the tip is, in px from the top of the container
  let headY;
  let nextRow;
  // below this row there are only straight lines
  let baseRow;
  // lanes[i]: { segment, endedAt }, segment is null when there is no branch on the lane at the moment
  let lanes;
  let segments;
  // rows[0] is baseRow, each one: { dots: Set of lanes, edges: [{ from, to, row, color }] }
  let rows;
  let destroyed = false;

  function reset() {
    random = createRandom(opt.seed);
    tip = 0;
    headY = height;
    nextRow = 0;
    baseRow = 0;
    lanes = [];
    segments = [];
    rows = [];
    addLanes();
  }

  function startSegment(lane, from, parent) {
    const segment = { lane, from, to: Infinity, parent };
    segments.push(segment);
    lanes[lane].segment = segment;
  }

  function rowAt(row) {
    while (rows.length <= row - baseRow) {
      rows.push({ dots: new Set(), edges: [] });
    }

    return rows[row - baseRow];
  }

  // container can get wider at any time, narrower one just keeps lanes which are not visible
  function addLanes() {
    const count = Math.max(1, Math.min(opt.maxLanes, Math.floor(width / opt.laneGap)));

    while (lanes.length < count) {
      const lane = lanes.length;
      lanes.push({ segment: null, endedAt: -Infinity });
      startSegment(lane, -Infinity, null);
    }
  }

  function nearestAlive(lane, start, end) {
    let found = -1;

    for (let i = start; i < end; i += 1) {
      const alive = i !== lane && lanes[i].segment;

      if (alive && (found < 0 || Math.abs(i - lane) < Math.abs(found - lane))) {
        found = i;
      }
    }

    return found;
  }

  function generateGroup(row, start, end) {
    const lane = start + Math.floor(random() * (end - start));
    const action = random();
    const distant = start + Math.floor(random() * (end - start));
    const { segment, endedAt } = lanes[lane];

    if (segment) {
      const other = distant !== lane && lanes[distant].segment ? distant : nearestAlive(lane, start, end);

      rowAt(row).dots.add(lane);

      if (other < 0 || action < 0.3) {
        return;
      }

      // merge: "lane" joins "other"
      rowAt(row).edges.push({ from: lane, to: other, row, color: lane });
      rowAt(row + 1).dots.add(other);

      if (opt.loopRows === 0 && action > 0.7 && row - segment.from >= MIN_LIFE) {
        segment.to = row;
        lanes[lane] = { segment: null, endedAt: row };
      }

      return;
    }

    const parent = nearestAlive(lane, start, end);

    if (row - endedAt < MIN_GAP) {
      return;
    }

    if (parent < 0) {
      rowAt(row).dots.add(lane);
      startSegment(lane, row, null);
      return;
    }

    // fork: new branch on "lane" starts from "parent"
    rowAt(row).dots.add(parent);
    rowAt(row).edges.push({ from: parent, to: lane, row, color: lane });
    startSegment(lane, row + 1, parent);
  }

  function generateRow(row) {
    if (opt.loopRows > 0 && row % opt.loopRows === 0) {
      random = createRandom(opt.seed);
    }

    // edge takes exactly one row and stays within its group, so two edges never cross each other.
    // Groups are shifted randomly in each row, otherwise they would never join with neighbours.
    const shift = Math.floor(random() * GROUP);

    for (let start = -shift; start < lanes.length; start += GROUP) {
      const from = Math.max(0, start);
      const to = Math.min(lanes.length, start + GROUP);

      if (to > from) {
        generateGroup(row, from, to);
      }
    }
  }

  // removes rows pushed below the bottom of the document, from time to time because it doesn't have to be exact
  function forget() {
    // never above the head, also when the document got so short that the head is below its bottom
    const bottomRow = Math.floor(tip - Math.max(0, height - headY) / opt.rowGap) - 2;

    if (bottomRow < baseRow + 20) {
      return;
    }

    rows.splice(0, bottomRow - baseRow);
    baseRow = bottomRow;
    segments = segments.filter((segment) => segment.to >= baseRow);
  }

  // each lane grows with slightly different pace, otherwise all tips would form a straight horizontal line.
  // Amplitudes multiplied by tempo have to sum up to less than 1, or branches would shrink from time to time.
  function tipOf(lane) {
    return tip - 2 + 1.2 * Math.sin(lane * 1.7 + tip * 0.35) + 0.8 * Math.sin(lane * 0.6 - tip * 0.2);
  }

  function draw() {
    const { laneGap, rowGap, lineWidth, dotRadius, colors } = opt;
    const x = (lane) => (lane + 0.5) * laneGap;
    const y = (row) => headY + (tip - row) * rowGap - canvasTop;
    const color = (lane) => colors[lane % colors.length];
    const edgeTip = (edge) => Math.min(tipOf(edge.from), tipOf(edge.to));

    const ratio = window.devicePixelRatio || 1;

    // rows outside of the canvas don't have to be drawn
    const margin = rowGap + dotRadius * 2;
    const rowOf = (position) => tip - (position + canvasTop - headY) / rowGap;
    const firstRow = Math.max(baseRow, Math.floor(rowOf(canvasHeight + margin)));
    const lastRow = Math.min(baseRow + rows.length - 1, Math.ceil(rowOf(-margin)), Math.ceil(tip));
    const visibleEdges = [];

    for (let row = firstRow; row <= lastRow; row += 1) {
      visibleEdges.push(...rows[row - baseRow].edges);
    }

    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, canvasHeight);
    ctx.lineCap = "round";
    ctx.lineWidth = lineWidth;

    for (const { lane, from, to, parent } of segments) {
      let top = Math.min(to, tipOf(lane));

      // not for branches older than the base, their edge is already forgotten
      if (parent !== null && from > baseRow) {
        // forked branch can't be visible before the edge reaches it, after that it catches up with its own tip
        const reached = Math.min(tipOf(parent), tipOf(lane));
        top = Math.min(top, from + 2 * (reached - from));
      }

      // branches older than the base are the straight lines: they go to the very bottom of the document
      const y1 = from <= baseRow ? canvasHeight + margin : Math.min(canvasHeight + margin, y(from));
      const y2 = Math.max(-margin, y(top));

      if ((top > from || from <= baseRow) && y1 > y2) {
        ctx.strokeStyle = color(lane);
        ctx.beginPath();
        ctx.moveTo(x(lane), y1);
        ctx.lineTo(x(lane), y2);
        ctx.stroke();
      }
    }

    const strokeEdge = (edge, start, end) => {
      const x1 = x(edge.from);
      const y1 = y(edge.row);
      const dx = x(edge.to) - x1;
      const dy = y(edge.row + 1) - y1;

      ctx.beginPath();
      ctx.moveTo(x1 + dx * start, y1 + dy * start);
      ctx.lineTo(x1 + dx * end, y1 + dy * end);
      ctx.stroke();
    };

    // gap around edges where they cross other lanes: erased instead of painted to keep canvas transparent
    ctx.globalCompositeOperation = "destination-out";
    ctx.lineCap = "butt";
    ctx.lineWidth = lineWidth * 2.5;

    for (const edge of visibleEdges) {
      const start = 0.5 / Math.abs(edge.to - edge.from);
      const end = Math.min(1 - start, edgeTip(edge) - edge.row);

      if (end > start) {
        strokeEdge(edge, start, end);
      }
    }

    ctx.globalCompositeOperation = "source-over";
    ctx.lineCap = "round";
    ctx.lineWidth = lineWidth;

    for (const edge of visibleEdges) {
      const end = clamp01(edgeTip(edge) - edge.row);

      if (end > 0) {
        ctx.strokeStyle = color(edge.color);
        strokeEdge(edge, 0, end);
      }
    }

    for (let row = firstRow; row <= lastRow; row += 1) {
      for (const lane of rows[row - baseRow].dots) {
        const progress = clamp01((tipOf(lane) - row) / 0.8);

        if (progress > 0) {
          ctx.fillStyle = color(lane);
          ctx.beginPath();
          ctx.arc(x(lane), y(row), dotRadius * Math.max(0, easeOutBack(progress)), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  function advance(rows) {
    tip += rows;

    while (nextRow <= tip + 1) {
      generateRow(nextRow);
      nextRow += 1;
    }
  }

  // reads where the viewport is and moves canvas there
  function measure() {
    const ratio = window.devicePixelRatio || 1;
    const viewHeight = window.innerHeight;

    width = container.clientWidth;
    height = container.clientHeight;
    viewTop = Math.max(0, -container.getBoundingClientRect().top);
    viewBottom = Math.min(height, viewTop + viewHeight);

    canvasHeight = Math.min(height, viewHeight * 3);
    canvasTop = Math.round(Math.min(height - canvasHeight, Math.max(0, viewTop - viewHeight)));

    const pixelWidth = Math.round(width * ratio);
    const pixelHeight = Math.round(canvasHeight * ratio);

    // assigning size, even the same one, is expensive
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${canvasHeight}px`;
    }

    canvas.style.transform = `translateY(${canvasTop}px)`;
  }

  // where the head should stop
  function targetY() {
    return viewTop + opt.topOffset;
  }

  // head is never above the top of the viewport. Rows don't change their position in the document.
  function followViewport() {
    const hidden = targetY() - headY;

    if (hidden > 0) {
      advance(-hidden / opt.rowGap);
      headY = targetY();

      // below the base there is nothing to show, so the base is moved up to the head
      tip = Math.max(tip, baseRow);
    }
  }

  function grow(seconds) {
    const { speed, rowGap } = opt;
    const missing = Math.max(0, headY - viewBottom);
    const fast = Math.min(missing, seconds * Math.max(FAST_PIXELS, missing * FAST_PART));
    const pixels = Math.max(fast, seconds * speed * rowGap);

    // head goes up only to the top of the viewport, the rest of the growth pushes older rows down
    headY -= Math.min(pixels, Math.max(0, headY - targetY()));
    advance(pixels / rowGap);
  }

  function tick(time) {
    // browser stops frames in hidden tab, without the limit the graph would jump after coming back
    const seconds = Math.min(0.1, Math.max(0, time - lastTime) / 1000);
    lastTime = time;

    measure();

    // container is hidden: don't animate in the background, ResizeObserver starts it again
    if (width === 0 || height === 0) {
      frame = 0;
      return;
    }

    addLanes();
    followViewport();
    grow(seconds);
    forget();
    draw();
    frame = requestAnimationFrame(tick);
  }

  // for prefers-reduced-motion: graph which already filled the whole document
  function drawStatic() {
    measure();
    addLanes();
    headY = opt.topOffset;
    advance(Math.max(0, height / opt.rowGap + HEAD_ROWS * 2 - tip));
    draw();
  }

  function start() {
    cancelAnimationFrame(frame);
    frame = 0;

    if (destroyed) {
      return;
    }

    if (reducedMotion.matches) {
      drawStatic();
      return;
    }

    lastTime = performance.now();
    frame = requestAnimationFrame(tick);
  }

  // animation reads the position in each frame, so it only has to be started again if it was stopped
  function onViewportChange() {
    if (reducedMotion.matches) {
      drawStatic();
      return;
    }

    if (frame === 0) {
      start();
    }
  }

  canvas.style.display = "block";
  container.append(canvas);
  measure();
  reset();
  start();

  const observer = new ResizeObserver(onViewportChange);
  observer.observe(container);
  window.addEventListener("scroll", onViewportChange, { passive: true });
  window.addEventListener("resize", onViewportChange);
  reducedMotion.addEventListener("change", start);

  return {
    set(changes) {
      opt = { ...opt, ...changes };

      if (Object.keys(changes).some((key) => !liveOptions.includes(key))) {
        measure();
        reset();
      }

      start();
    },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", onViewportChange);
      window.removeEventListener("resize", onViewportChange);
      reducedMotion.removeEventListener("change", start);
      canvas.remove();
    },
  };
}

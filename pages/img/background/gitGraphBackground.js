/**
 * Endless, animated version of /img/tree-top.crf15.avif (git graph drawn as a page background, see css/main.css).
 *
 * Static image has an end and can only be repeated. Here the graph is generated row by row and drawn on canvas,
 * so branches keep growing from bottom to top, forking and joining, for as long as the page is open.
 *
 * How it works:
 *   1. time moves "tip" - (fractional) number of the row up to which the graph has grown
 *   2. rows just above the tip are generated: each one adds dots (commits) and edges (merges, forks)
 *   3. everything is drawn clipped to the tip, this is what gives the impression of growing
 *   4. when the tip gets close to the top of the canvas, camera follows it: older rows slide down
 *   5. rows which left the canvas at the bottom are forgotten, so memory usage is constant
 *
 * Random vs loop: with `loopRows: 0` the pattern never repeats. With `loopRows: n` random generator is restarted
 * with the same seed every n rows, and lanes never end, so the end of one cycle always fits the start of the next.
 *
 * Canvas stays transparent, control its visibility with css `opacity`.
 *
 * Usage:
 *   import gitGraphBackground from "/pages/img/background/gitGraphBackground.js";
 *
 *   const graph = gitGraphBackground(document.querySelector("canvas"), { speed: 1.5 });
 *   graph.set({ speed: 3 });      // change speed, without restart
 *   graph.set({ loopRows: 40 });  // change pattern, starts growing from the bottom again
 *   graph.destroy();
 */

const defaults = {
  // rows per second
  speed: 1.5,
  // 0 - random without end, n - the same pattern every n rows
  loopRows: 0,
  seed: 1,
  // max number of lanes counting from the left, less when canvas is too narrow for them
  maxLanes: 5,
  // distance between lanes and between rows in px
  laneGap: 22,
  rowGap: 26,
  lineWidth: 4,
  dotRadius: 7,
  // part of the height left empty above the growing tips
  headroom: 0.1,
  // the same colors and order as in tree-top image
  colors: ["#008da6", "#bf2600", "#ff8b00", "#006644", "#403294", "#0065ff", "#0747a6"],
};

// options which can change without generating the graph from scratch
const liveOptions = ["speed", "headroom"];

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

export default function gitGraphBackground(canvas, options = {}) {
  const ctx = canvas.getContext("2d");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  let opt = { ...defaults, ...options };
  let width = 0;
  let height = 0;
  let frame = 0;
  let lastTime = 0;

  let random;
  let tip;
  let nextRow;
  // lanes[i]: { segment, endedAt }, segment is null when there is no branch on the lane at the moment
  let lanes;
  let segments;
  let edges;
  let dots;

  function reset() {
    random = createRandom(opt.seed);
    tip = 0;
    nextRow = 0;
    lanes = [];
    segments = [];
    edges = [];
    dots = [];
    addLanes();
  }

  function startSegment(lane, from, parent) {
    const segment = { lane, from, to: Infinity, parent };
    segments.push(segment);
    lanes[lane].segment = segment;
  }

  // canvas can get wider at any time, narrower one just keeps lanes which are not visible
  function addLanes() {
    const count = Math.max(1, Math.min(opt.maxLanes, Math.floor(width / opt.laneGap)));

    while (lanes.length < count) {
      const lane = lanes.length;
      lanes.push({ segment: null, endedAt: -Infinity });

      // in random mode most of the lanes start empty, to see how they fork from the first ones
      if (opt.loopRows > 0 || lane % 3 === 0) {
        startSegment(lane, 0, null);
      }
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

      dots.push({ lane, row });

      if (other < 0 || action < 0.3) {
        return;
      }

      // merge: "lane" joins "other"
      edges.push({ from: lane, to: other, row, color: lane });
      dots.push({ lane: other, row: row + 1 });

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
      dots.push({ lane, row });
      startSegment(lane, row, null);
      return;
    }

    // fork: new branch on "lane" starts from "parent"
    dots.push({ lane: parent, row });
    edges.push({ from: parent, to: lane, row, color: lane });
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

  function forget(bottomRow) {
    segments = segments.filter((segment) => segment.to >= bottomRow);
    edges = edges.filter((edge) => edge.row + 1 >= bottomRow);
    dots = dots.filter((dot) => dot.row + 1 >= bottomRow);
  }

  // each lane grows with slightly different pace, otherwise all tips would form a straight horizontal line.
  // Amplitudes multiplied by tempo have to sum up to less than 1, or branches would shrink from time to time.
  function tipOf(lane) {
    return tip - 2 + 1.2 * Math.sin(lane * 1.7 + tip * 0.35) + 0.8 * Math.sin(lane * 0.6 - tip * 0.2);
  }

  function draw() {
    const { laneGap, rowGap, lineWidth, dotRadius, colors } = opt;
    const camera = Math.max(0, tip * rowGap - height * (1 - opt.headroom));
    const x = (lane) => (lane + 0.5) * laneGap;
    const y = (row) => height + camera - row * rowGap;
    const color = (lane) => colors[lane % colors.length];
    const edgeTip = (edge) => Math.min(tipOf(edge.from), tipOf(edge.to));

    forget(camera / rowGap - 1);

    ctx.clearRect(0, 0, width, height);
    ctx.lineCap = "round";
    ctx.lineWidth = lineWidth;

    for (const { lane, from, to, parent } of segments) {
      let top = Math.min(to, tipOf(lane));

      if (parent !== null) {
        // forked branch can't be visible before the edge reaches it, after that it catches up with its own tip
        const reached = Math.min(tipOf(parent), tipOf(lane));
        top = Math.min(top, from + 2 * (reached - from));
      }

      if (top > from) {
        ctx.strokeStyle = color(lane);
        ctx.beginPath();
        ctx.moveTo(x(lane), y(from));
        ctx.lineTo(x(lane), y(top));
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

    for (const edge of edges) {
      const margin = 0.5 / Math.abs(edge.to - edge.from);
      const end = Math.min(1 - margin, edgeTip(edge) - edge.row);

      if (end > margin) {
        strokeEdge(edge, margin, end);
      }
    }

    ctx.globalCompositeOperation = "source-over";
    ctx.lineCap = "round";
    ctx.lineWidth = lineWidth;

    for (const edge of edges) {
      const end = clamp01(edgeTip(edge) - edge.row);

      if (end > 0) {
        ctx.strokeStyle = color(edge.color);
        strokeEdge(edge, 0, end);
      }
    }

    for (const { lane, row } of dots) {
      const progress = clamp01((tipOf(lane) - row) / 0.8);

      if (progress > 0) {
        ctx.fillStyle = color(lane);
        ctx.beginPath();
        ctx.arc(x(lane), y(row), dotRadius * Math.max(0, easeOutBack(progress)), 0, Math.PI * 2);
        ctx.fill();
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

  function tick(time) {
    // browser stops frames in hidden tab, without the limit the graph would jump after coming back
    const seconds = Math.min(0.1, (time - lastTime) / 1000);
    lastTime = time;

    advance(seconds * opt.speed);
    draw();
    frame = requestAnimationFrame(tick);
  }

  function start() {
    cancelAnimationFrame(frame);

    if (reducedMotion.matches) {
      // static picture: graph which already filled the whole canvas
      advance(Math.max(0, height / opt.rowGap + 4 - tip));
      draw();
      return;
    }

    lastTime = performance.now();
    frame = requestAnimationFrame(tick);
  }

  function resize() {
    const ratio = window.devicePixelRatio || 1;

    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

    addLanes();
    start();
  }

  reset();
  resize();

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  reducedMotion.addEventListener("change", start);

  return {
    set(changes) {
      opt = { ...opt, ...changes };

      if (Object.keys(changes).some((key) => !liveOptions.includes(key))) {
        reset();
      }

      start();
    },
    destroy() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      reducedMotion.removeEventListener("change", start);
    },
  };
}

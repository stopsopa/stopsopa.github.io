/**
 * List of snippets of one md file: which are on the list ("snippets": [] of the json of the project), which were
 * found in the md file, which overlap each other. Only presentation: it gets rows, derives everything visible from
 * them and reports what the user did - it fetches nothing and changes nothing itself.
 *
 * Why it exists: the list in the box "Matching snippets" (MdFileSnippets.tsx) grew into rows of 2-3 lines with all
 * information of the same weight. Here one row = one line, and things are shown in this order of importance:
 *   1. excluded   - not in use, ignored: faded, hatched grey, no sync badge
 *   2. differs    - text in the md file is not the body of the snippet, needs review: orange badge at the very left
 *   3. groups     - snippets connected through shared lines: bracket in the right margin (colour = state of the group)
 *   4. overlaps   - map on the left: one bar per snippet on the scale of the lines of the md file, bars which share
 *                   lines stand side by side (lanes). a-b and b-c overlapping, a and c not: a and c in one lane, b next
 *                   to them. Hover over a row or a bar: that one and the ones overlapping it stay, the rest fades.
 *
 * Tested in isolation in the tab "Rows lab" (SnippetRowsLab.tsx) - every state can be produced there by hand.
 *
 *   <SnippetRows
 *     rows={[
 *       { snippet: "node_js/tsx.md", listed: true, start: 1, end: 8, similarity: 100, sync: true },
 *       { snippet: "node_js/ts/big.md", listed: false, start: 5, end: 14, similarity: 87, sync: false },
 *       { snippet: "css/nesting.md", listed: true, start: null, end: null, similarity: null, sync: null },
 *     ]}
 *     lines={120}                                   // lines of the md file: scale of the map (default: last "end")
 *     busy={false}                                  // true: buttons disabled
 *     active="node_js/tsx.md"                       // marked like a hovered row, pointed from outside (e.g. the
 *                                                   // cursor of the editor is in its lines). Own hover wins
 *     legend={false}                                // no legend above the rows (default: shown)
 *     onAction={(action, row) => { ... }}           // button of a row pressed, see RowAction
 *     onHover={(row) => { ... }}                    // pointer over a row / bar (row.start - row.end: lines to mark
 *                                                   // in the editor), null: left
 *     getBody={async (snippet) => "text"}           // body of a snippet for the tooltip on the left of its name
 *   />
 *
 * State of a row is derived (stateOf()), nothing about overlapping is given from outside:
 *   listed      on the list, found in the md file                                   diff, remove
 *   not_listed  found, not on the list, no listed snippet overlaps it               add (alone) / pick (in a group)
 *   excluded    found, not on the list, a listed snippet overlaps it: ignored       swap
 *   conflict    on the list, another listed snippet overlaps it                     keep
 *   missing     on the list, not found in the md file                               insert, remove
 *   removed     not on the list, not found (removed, not saved yet)                 undo
 *
 * "in sync" and "differs" are one flag (sync: true / false) - only for rows found in the md file, null otherwise.
 *
 * Tooltips: "popover-react-tooltip" skill (popover.css + popover.js loaded in agents_md.entry.tsx). One shared for
 * the bodies (left of the name), one shared for the buttons (short label on the button, explanation in the tooltip).
 */
import React, { useId, useRef, useState } from "react";

import "./SnippetRows.css";

export type SnippetRow = {
  // path of the snippet in the library
  snippet: string;
  // on "snippets": [] of the md file (as it would be saved now)
  listed: boolean;
  // lines of the match in the md file, 1-based, inclusive. Both null: not found in the md file
  start: number | null;
  end: number | null;
  // percent, null: not found
  similarity: number | null;
  // text in the md file === body of the snippet. false: "differs". null: not found
  sync: boolean | null;
  // "listed" differs from the json on the disk: "Save" needed
  unsaved?: boolean;
};

export type RowState = "listed" | "not_listed" | "excluded" | "conflict" | "missing" | "removed";

export type RowAction = "add" | "pick" | "swap" | "keep" | "diff" | "insert" | "remove" | "undo";

type Props = {
  rows: SnippetRow[];
  lines?: number;
  busy?: boolean;
  // snippet to mark as if the pointer was over its row (something outside points at it), null: none
  active?: string | null;
  // legend of colours / patterns / symbols above the rows, default true
  legend?: boolean;
  onAction: (action: RowAction, row: SnippetRow) => void;
  onHover?: (row: SnippetRow | null) => void;
  getBody?: (snippet: string) => Promise<string>;
};

// found in the md file
const found = (row: SnippetRow) => row.start !== null && row.end !== null;

// file name of a path: "node_js/ts/big.md" -> "big.md"
const base = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/**
 * Two rows overlap: both found in the md file and their lines share at least one line.
 * The same rule as in ../matcher/src/projects.rs.
 */
export function overlap(a: SnippetRow, b: SnippetRow): boolean {
  return (
    a.snippet !== b.snippet &&
    found(a) &&
    found(b) &&
    (a.start as number) <= (b.end as number) &&
    (b.start as number) <= (a.end as number)
  );
}

// listed rows overlapping the given one: the ones which exclude it / are in conflict with it
export function listedOver(row: SnippetRow, rows: SnippetRow[]): SnippetRow[] {
  return rows.filter((other) => other.listed && overlap(row, other));
}

// state of a row, see the top comment
export function stateOf(row: SnippetRow, rows: SnippetRow[]): RowState {
  if (!found(row)) {
    return row.listed ? "missing" : "removed";
  }

  const over = listedOver(row, rows).length > 0;

  if (row.listed) {
    return over ? "conflict" : "listed";
  }

  return over ? "excluded" : "not_listed";
}

/**
 * Rows in the order they are drawn, split into groups: found rows by their first line, rows connected through
 * overlaps in one group (also when not every one overlaps every other), then rows not found - each on its own.
 *
 *   a: 1-7, b: 5-11, c: 9-16, d: 30-40, e: not found   ->   [[a, b, c], [d], [e]]
 */
export function groupsOf(rows: SnippetRow[]): SnippetRow[][] {
  const sorted = rows.filter(found).sort((a, b) => (a.start as number) - (b.start as number) || a.snippet.localeCompare(b.snippet));

  const groups: SnippetRow[][] = [];

  // last line covered by the group being built
  let last = 0;

  for (const row of sorted) {
    if (groups.length > 0 && (row.start as number) <= last) {
      groups[groups.length - 1].push(row);

      last = Math.max(last, row.end as number);
    } else {
      groups.push([row]);

      last = row.end as number;
    }
  }

  return [...groups, ...rows.filter((row) => !found(row)).map((row) => [row])];
}

/**
 * Lane (column, from 0) of every found row on the map: a row takes the first lane free at its first line, so rows
 * sharing lines never share a lane, and rows which don't overlap reuse lanes.
 *
 *   a: 1-7, b: 5-11, c: 9-16   ->   a: 0, b: 1, c: 0
 */
export function lanesOf(rows: SnippetRow[]): Map<string, number> {
  const lanes = new Map<string, number>();

  // last line taken in every lane
  const ends: number[] = [];

  for (const row of groupsOf(rows).flat().filter(found)) {
    let lane = ends.findIndex((end) => end < (row.start as number));

    if (lane === -1) {
      lane = ends.length;
    }

    ends[lane] = row.end as number;

    lanes.set(row.snippet, lane);
  }

  return lanes;
}

// state of a whole overlap group: colour of its bracket
function groupState(group: SnippetRow[], rows: SnippetRow[]): "conflict" | "open" | "resolved" {
  const states = group.map((row) => stateOf(row, rows));

  if (states.includes("conflict")) {
    return "conflict";
  }

  return states.includes("not_listed") ? "open" : "resolved";
}

/**
 * State of the whole list: what still needs attention, [] when nothing does (the md file is in sync).
 *   decide  - found in the md file, not listed, nothing listed overlaps it (add / pick)
 *   conflict - listed snippets sharing lines (keep one)
 *   missing - listed, not found in the md file (insert / remove)
 *   differs - listed and found, but the text in the md file is not the body of the snippet (diff)
 *   unsaved - the list differs from the json on the disk (Save)
 * The first three are what cmd "projects" of matcher reports as not "in_sync" (extra, conflicts, missing).
 * "differs" and "unsaved" are checked only here.
 *
 *   attention(rows) -> [{ kind: "decide", count: 1, label: "1 to decide" }, { kind: "differs", count: 2, label: "2 differ" }]
 */
export function attention(rows: SnippetRow[]): { kind: string; count: number; label: string }[] {
  const states = rows.map((row) => stateOf(row, rows));

  const count = (state: RowState) => states.filter((other) => other === state).length;

  return [
    { kind: "decide", count: count("not_listed"), label: "to decide" },
    { kind: "conflict", count: count("conflict"), label: "in conflict" },
    { kind: "missing", count: count("missing"), label: "not in md file" },
    // text of an excluded / not listed snippet doesn't matter
    {
      kind: "differs",
      count: rows.filter((row, i) => row.sync === false && (states[i] === "listed" || states[i] === "conflict")).length,
      label: "differ",
    },
    { kind: "unsaved", count: rows.filter((row) => row.unsaved).length, label: "not saved" },
  ]
    .filter((item) => item.count > 0)
    .map((item) => ({ ...item, label: `${item.count} ${item.label}` }));
}

const LABEL: Record<RowState, string> = {
  listed: "listed",
  not_listed: "not listed",
  excluded: "excluded",
  conflict: "conflict",
  missing: "not in file",
  removed: "removed",
};

const GROUP_TITLE = {
  resolved: "overlap group, resolved: every snippet is listed or excluded by a listed one",
  open: `overlap group, needs decision: "pick" one of the not listed snippets`,
  conflict: `overlap group, conflict: two listed snippets share lines - "keep" one of them`,
};

// texts of tooltips used in more than one place
const NEEDS_DECISION = `row of an overlap group still waiting for a decision: "pick" it, or "pick" / "swap" a snippet overlapping it`;

const NOT_SAVED = `"listed" was changed and is not saved to the json yet - press Save`;

// width of one lane of the map in px (bar + gap)
const LANE = 9;

export default function SnippetRows({
  rows,
  lines,
  busy = false,
  active = null,
  legend = true,
  onAction,
  onHover,
  getBody,
}: Props) {
  const id = useId();

  // ids of the two shared tooltips
  const bodyTipId = `${id}-body`;

  const hintId = `${id}-hint`;

  // snippet of the row / bar the pointer is over
  const [hover, setHover] = useState<string | null>(null);

  // body tooltip: text null = still loading
  const [tip, setTip] = useState<{ snippet: string; text: string | null } | null>(null);

  // text of the tooltip of the hovered button
  const [hint, setHint] = useState("");

  // the whole component: its left edge is where the body tooltip stands
  const root = useRef<HTMLDivElement | null>(null);

  // distance of the body tooltip from the hovered name in px (--popover-offset), see showBody()
  const [offset, setOffset] = useState(6);

  const groups = groupsOf(rows);

  // what still needs attention, [] = the whole list is in sync
  const todo = attention(rows);

  const lanes = lanesOf(rows);

  const laneCount = Math.max(0, ...lanes.values()) + 1;

  // scale of the map: lines of the md file, never less than the last line of a match
  const total = Math.max(lines ?? 0, 1, ...rows.map((row) => row.end ?? 0));

  // own hover wins, otherwise the snippet pointed from outside (prop "active")
  const hovered = rows.find((row) => row.snippet === (hover ?? active)) ?? null;

  function enter(row: SnippetRow) {
    setHover(row.snippet);

    onHover?.(row);
  }

  function leave() {
    setHover(null);

    onHover?.(null);
  }

  // pointer over a row: its body goes to the shared tooltip (shown / placed by popover.js)
  async function showBody(snippet: string, anchor: HTMLElement) {
    if (getBody) {
      /**
       * The tooltip is anchored to the row (popover.css, class "left"), but the row starts after the map: with the
       * regular offset the tooltip would lie on the map. Its distance is set to reach the left edge of the whole
       * component, so it stands beside it, covering nothing of it.
       */
      const edge = root.current?.getBoundingClientRect().left ?? anchor.getBoundingClientRect().left;

      setOffset(Math.max(anchor.getBoundingClientRect().left - edge, 0) + 6);

      setTip({ snippet, text: null });

      let text: string;

      try {
        text = await getBody(snippet);
      } catch (e) {
        text = (e as Error).message;
      }

      setTip((current) => (current?.snippet === snippet ? { snippet, text } : current));
    }
  }

  /**
   * Attributes which give an element a tooltip with the given text: the one dark tooltip shared by everything in
   * the component ("popover-react-tooltip" skill). No "title" attribute is used anywhere here.
   * Shown on hover / focus by popover.js (data-popover-hover), a click only shows it (popovertargetaction).
   *
   *   <span {...tipOf("explanation")}>label</span>
   */
  const tipOf = (text: string) => ({
    popovertarget: hintId,
    popovertargetaction: "show",
    "data-popover-hover": "",
    "aria-describedby": hintId,
    tabIndex: 0,
    onMouseEnter: () => setHint(text),
    onFocus: () => setHint(text),
  });

  // class of a row / bar while something is hovered: the hovered one, the ones overlapping it, the rest
  function mark(row: SnippetRow): string {
    if (hovered === null) {
      return "";
    }

    if (row.snippet === hovered.snippet) {
      return " hovered";
    }

    return overlap(row, hovered) ? " related" : " dimmed";
  }

  return (
    <div ref={root} className="agents_md_rows no-gcp-css" data-testid="agents-md-rows">
      {/*
        State of the whole list in one line: green "in sync" only when nothing needs attention - everything found
        is listed or excluded, nothing listed is missing or in conflict, no text differs, the list is saved.
      */}
      <p
        className={`status${todo.length === 0 ? " ok" : ""}`}
        data-in-sync={todo.length === 0}
        data-testid="agents-md-rows-status"
      >
        {todo.length === 0 ? (
          <b>✓ in sync - nothing needs attention</b>
        ) : (
          <>
            <b>✕ needs attention:</b>
            {todo.map((item) => (
              <span key={item.kind} className={item.kind} data-testid={`agents-md-rows-status-${item.kind}`}>
                {item.label}
              </span>
            ))}
          </>
        )}
      </p>

      {/*
        Legend, compact: what the colours, patterns and symbols mean. Colour of a row answers two questions at once:
        is the snippet on "snippets": [] of the md file, and was its text found in the md file.
      */}
      {legend && (
        <div className="legend" data-testid="agents-md-rows-legend">
          {/* sample + a few words, the explanation in the dark tooltip (tipOf()) */}
          <span {...tipOf(`on "snippets": [] of this md file, and its text was found in the md file`)}>
            <i className="listed" /> listed in "snippets": [] + in md file
          </span>
          <span {...tipOf(`its text was found in the md file, but it is not on "snippets": [] - add / pick it, or remove the text`)}>
            <i className="not_listed" /> in md file, not listed
          </span>
          <span
            {...tipOf(
              `on "snippets": [], but its text is not in the md file (insert it or remove it from the list). Also: conflict - two listed snippets share lines`
            )}
          >
            <i className="missing" /> listed, not in md file / conflict
          </span>
          <span
            {...tipOf(
              `in the md file, not listed, and a listed snippet shares its lines: ignored, not counted as out of sync. Also: removed, not saved yet`
            )}
          >
            <i className="excluded" /> excluded: ignored
          </span>
          <span {...tipOf(NEEDS_DECISION)}>
            <b className="bulb" /> needs decision
          </span>
          <span {...tipOf("text in the md file is not the same as the body of the snippet: open diff and review")}>
            <em className="differs">≠ differs</em> md text ≠ snippet
          </span>
          <span {...tipOf("text in the md file is exactly the body of the snippet")}>
            <em className="ok">✓</em> same text
          </span>
          <span {...tipOf(NOT_SAVED)}>
            <b className="unsaved">•</b> not saved
          </span>
          <span
            {...tipOf(
              "rows joined by a bracket share lines of the md file: only one of two overlapping snippets can be listed. Colour: green resolved, amber needs decision, red conflict"
            )}
          >
            <b className="fork">⊐</b> overlap group
          </span>
          <span
            {...tipOf(
              "map on the left: one bar per snippet found in the md file, top to bottom = lines of the md file. Bars side by side share lines"
            )}
          >
            <b className="bar" /> map: lines in md file
          </span>
        </div>
      )}

      <div className="body">
      {/*
        Map: lines of the md file top to bottom, one bar per found snippet in the colour of its state.
        Bars sharing lines stand side by side, so what overlaps what is visible without reading numbers.
      */}
      <div className="map" style={{ width: laneCount * LANE + 5 }} data-testid="agents-md-rows-map">
        {rows.filter(found).map((row) => (
          <i
            key={row.snippet}
            className={`${stateOf(row, rows)}${mark(row)}`}
            style={{
              top: `${(((row.start as number) - 1) / total) * 100}%`,
              height: `${(((row.end as number) - (row.start as number) + 1) / total) * 100}%`,
              left: 3 + (lanes.get(row.snippet) ?? 0) * LANE,
            }}
            {...tipOf(`${row.snippet} · lines ${row.start}-${row.end}`)}
            tabIndex={undefined}
            onMouseEnter={() => {
              enter(row);

              setHint(`${row.snippet} · lines ${row.start}-${row.end}`);
            }}
            onMouseLeave={leave}
            data-testid={`agents-md-rows-bar-${row.snippet}`}
          />
        ))}
      </div>

      <ul>
        {rows.length === 0 && <li className="empty">no snippets</li>}

        {groups.map((group) =>
          group.map((row, index) => {
            const state = stateOf(row, rows);

            const grouped = group.length > 1;

            // listed snippets sharing lines with this one, for the tooltips of "swap" / "keep"
            const over = listedOver(row, rows)
              .map((other) => base(other.snippet))
              .join(", ");

            const cut = row.snippet.lastIndexOf("/") + 1;

            // one button: short label = the action, the explanation in the shared tooltip
            const button = (action: RowAction, text: string) => (
              <button
                key={action}
                type="button"
                disabled={busy}
                onClick={() => onAction(action, row)}
                onMouseEnter={() => setHint(text)}
                onFocus={() => setHint(text)}
                aria-describedby={hintId}
                data-testid={`agents-md-rows-${action}-${row.snippet}`}
                {...{ popovertarget: hintId, popovertargetaction: "show", "data-popover-hover": "" }}
              >
                {action}
              </button>
            );

            return (
              <li
                key={row.snippet}
                className={`${state}${row.sync === false && state !== "excluded" ? " differs" : ""}${mark(row)}`}
                data-state={state}
                data-sync={row.sync ?? undefined}
                // hover anywhere over the row: body of the snippet in the tooltip on the left of the component
                // popovertargetaction "show": a click in the row (also on its buttons) never hides the tooltip by toggling
                {...(getBody
                  ? { popovertarget: bodyTipId, popovertargetaction: "show", "data-popover-hover": "", "aria-describedby": bodyTipId }
                  : {})}
                onMouseEnter={(e) => {
                  enter(row);

                  showBody(row.snippet, e.currentTarget);
                }}
                onMouseLeave={leave}
                data-testid={`agents-md-rows-row-${row.snippet}`}
              >
                {/* 2. differs: the loudest thing of a row in use. Excluded rows: no badge, their text doesn't matter */}
                <span className="sync">
                  {state !== "excluded" && row.sync === false && <em className="differs">≠ differs</em>}
                  {state !== "excluded" && row.sync === true && <em className="ok">✓</em>}
                </span>

                <span className="name" data-testid={`agents-md-rows-name-${row.snippet}`}>
                  <small>{row.snippet.slice(0, cut)}</small>
                  <b>{row.snippet.slice(cut)}</b>
                  {row.unsaved && (
                    <i className="unsaved" {...tipOf(NOT_SAVED)} tabIndex={undefined}>
                      {" "}
                      •
                    </i>
                  )}
                </span>

                {/* row of an overlap group waiting for a decision: no words, a small red bulb */}
                {state === "not_listed" && grouped ? (
                  <span
                    className="bulb"
                    {...tipOf(NEEDS_DECISION)}
                    tabIndex={undefined}
                    aria-label="needs decision"
                    data-testid={`agents-md-rows-bulb-${row.snippet}`}
                  />
                ) : (
                  <span className="chip">{LABEL[state]}</span>
                )}

                <span className="meta">
                  {found(row) && (
                    <>
                      {row.similarity}% · {row.start}-{row.end}
                    </>
                  )}
                </span>

                <span className="actions">
                  {state === "not_listed" &&
                    !grouped &&
                    button("add", `Adds it to "snippets": [] of the md file (saved with "Save").`)}
                  {state === "not_listed" &&
                    grouped &&
                    button("pick", `Adds it to "snippets": []. Snippets overlapping it become excluded: shown, ignored.`)}
                  {state === "excluded" &&
                    button("swap", `Use this one instead of: ${over}. They go off "snippets": [], this one goes on it.`)}
                  {state === "conflict" &&
                    button("keep", `Listed together with: ${over} - the same lines. Keeps this one, takes the other(s) off the list.`)}
                  {found(row) && button("diff", "Opens the diff: text in the md file against the body of the snippet.")}
                  {state === "missing" && button("insert", "Puts the body of the snippet into the md file, above the line of the cursor.")}
                  {state === "removed" && button("undo", "Back on the list as it was.")}
                  {state !== "removed" && button("remove", "Takes it off the list and cuts its text out of the md file.")}
                </span>

                {/* 3. groups: bracket in the right margin joining the rows of one overlap group */}
                <span
                  className={grouped ? `bracket ${groupState(group, rows)} ${index === 0 ? "first" : index === group.length - 1 ? "last" : "mid"}` : "bracket"}
                  {...(grouped ? { ...tipOf(GROUP_TITLE[groupState(group, rows)]), tabIndex: undefined } : {})}
                />
              </li>
            );
          })
        )}
      </ul>
      </div>

      {/* shared tooltip with the body of the hovered snippet. Size: .agents_md_snippet_tip of SearchTab.css (max 50vw) */}
      <div
        id={bodyTipId}
        data-popover
        className={`left agents_md_snippet_tip${tip?.text == null ? " loading" : ""}`}
        // inline: wins with --popover-offset of the class
        style={{ "--popover-offset": `${offset}px` } as React.CSSProperties}
        data-testid="agents-md-rows-body-tip"
        {...{ popover: "hint" }}
      >
        <pre>{tip?.text == null ? "loading..." : tip.text}</pre>
      </div>

      {/* shared tooltip of the buttons */}
      <span id={hintId} data-popover className="top agents_md_rows_hint" {...{ popover: "hint" }}>
        {hint}
      </span>
    </div>
  );
}

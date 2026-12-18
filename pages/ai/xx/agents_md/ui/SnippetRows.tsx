/**
 * List of snippets of one md file: which are on the list ("snippets": [] of the json of the project), which were
 * found in the md file, which overlap each other. Only presentation: it gets rows, derives everything visible from
 * them and reports what the user did - it fetches nothing and changes nothing itself.
 *
 * Why it exists: the list in the box "Matching snippets" (MdFileSnippets.tsx) grew into rows of 2-3 lines with all
 * information of the same weight. Here one row = one line, and every kind of information has its own channel
 * (one channel = one meaning, never two facts mixed into one colour):
 *   background   does the row count: plain - yes, grey hatched + faded - ignored (excluded / removed)
 *   left edge    verdict: green fine, red needs action, grey ignored
 *   two lights   two independent facts, each in its own column ("list", "*.md"): on "snippets": []? text found in
 *                the md file? Full = yes, empty = no. Both full: a short line joins them
 *   floppy disk  column "save": place of the row on the list saved to the json: green yes, red no (row.unsaved)
 *   orange "≠"   text in the md file is not the body of the snippet, needs review (green "✓": the same)
 *   bracket      in the right margin: rows of one overlap group, forking to each of them
 *   map          on the left: one bar per snippet on the scale of the lines of the md file, bars which share
 *                lines stand side by side (lanes). a-b and b-c overlapping, a and c not: a and c in one lane, b next
 *                to them. Hover over a row or a bar: that one and the ones overlapping it stay, the rest fades.
 * Above the rows:
 *   status bar   state of the whole list, always derived from the rows (attention()): green "in sync" when nothing
 *                needs attention, otherwise red with one chip per reason - to decide, in conflict, not in md file,
 *                differ, not saved (+ reasons of the prop "extra"). Hover over a chip lights the rows it is about.
 *                There is no prop to set the verdict: it can't contradict the rows. busy: shown faded.
 *   legend       compact, every colour / pattern / symbol with a sample (prop "legend")
 * Under the rows: button "+ add snippet" on the right (only with the prop onAdd), on the left of it in the same line
 * whatever the parent gives in the prop addStart (options of the list).
 *
 * Used by the box "Matching snippets" (MdFileSnippets.tsx: it builds the rows from the match and does what is
 * reported here). Tried in isolation in the tab "Rows lab" (SnippetRowsLab.tsx) - every state can be produced there
 * by hand.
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
 *     extra={["md file not saved"]}                 // the bar "in sync / needs attention" is derived from the rows
 *                                                   // only. This adds reasons the rows can't know: one chip each,
 *                                                   // the bar is red while there is any. No way to force "in sync"
 *     onAction={(action, row, button) => { ... }}   // button of a row pressed, see RowAction. "button": the pressed
 *                                                   // element (to open a popconfirm next to it)
 *     onAdd={() => { ... }}                         // button "+ add snippet" under the rows pressed (a snippet which
 *                                                   // is not among the rows: the parent opens its picker).
 *                                                   // Not given: the button is not rendered
 *     addStart={<>...</>}                           // rendered in the line of "+ add snippet", on the left
 *     onHover={(row) => { ... }}                    // pointer over a row / bar (row.start - row.end: lines to mark
 *                                                   // in the editor), null: left
 *     gaps={[{ start: 8, end: 9 }]}                 // lines of the md file which are in no snippet (uncovered() of
 *                                                   // cutMd.ts): one inert line each, between the rows, with
 *                                                   // line numbers and "highlight" only. Not counted by the status bar
 *     onGap={(gap) => { ... }}                      // "highlight" of such a line pressed
 *     getBody={async (snippet) => "text"}           // body of a snippet for the tooltip shown while the pointer is
 *                                                   // over its row. Not given: no such tooltip
 *   />
 *
 * State of a row is derived (stateOf()), nothing about overlapping is given from outside. Buttons follow the state,
 * each reported with onAction(action, row):
 *   listed      on the list, found in the md file                                   diff, remove
 *   every row also has "edit": asks (popconfirm), then goes to the form "edit" of the snippet in the tab "Snippets"
 *   every row found in the md file also has "highlight": the parent marks its lines in the editor (again: unmarks)
 *   not_listed  found, not on the list, no listed snippet overlaps it               add (alone) / pick (in a group),
 *                                                                                   diff, remove
 *   excluded    found, not on the list, a listed snippet overlaps it: ignored       swap, diff, remove
 *   conflict    on the list, another listed snippet overlaps it                     keep, diff, remove
 *   missing     on the list, not found in the md file                               insert, remove
 *   removed     not on the list, not found (removed, not saved yet)                 undo
 *   row.gone    missing, and the snippet is not in the library anymore: nothing to  delete (only off the list)
 *               insert, edit or compare with, marked "not in library"
 * Prop "deleting" (delete mode of a project, ProjectDelete.tsx): only "remove" and "highlight", no "edit", and the status
 * bar says how many snippets are left in the md file instead of "in sync".
 * The component changes nothing: what "pick" / "swap" / "keep" mean (the snippet goes on the list, listed ones
 * overlapping it - listedOver() - go off) is done by the parent, see action() of SnippetRowsLab.tsx.
 *
 * "in sync" and "differs" are one flag (sync: true / false) - only for rows found in the md file, null otherwise.
 * It is shown ("≠" / "✓") and counted only for rows on the list: text of a not listed / excluded snippet
 * doesn't matter.
 *
 * Paths of snippets have to be unique among the rows (they are the keys).
 *
 * Exported for the parent: overlap(), listedOver(), stateOf(), groupsOf(), lanesOf(), attention() - the same rules
 * the component draws with.
 *
 * Tooltips: "popover-react-tooltip" skill (popover.css + popover.js loaded in agents_md.entry.tsx), dark.
 * No "title" attribute anywhere. Two shared ones:
 *   body of a snippet   pointer anywhere over its row, placed on the left of the whole component (showBody())
 *   everything else     buttons (short label on the button, explanation in the tooltip), lights, disk, "≠" / "✓",
 *                       bracket, bars of the map, items of the legend - tipOf()
 */
import React, { useId, useRef, useState } from "react";

import SyncX from "./SyncX.tsx";

import type { LineRange } from "./cutMd.ts";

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
  /**
   * The snippet is not exactly the same in every md file of every project which lists it (syncText() of
   * SnippetSync.tsx): text of the tooltip of the "X" in the first column. Not set: in sync / not known.
   */
  not_in_sync?: string;
  // on the list, but there is no such snippet in the library anymore
  gone?: boolean;
};

export type RowState = "listed" | "not_listed" | "excluded" | "conflict" | "missing" | "removed";

export type RowAction = "add" | "pick" | "swap" | "keep" | "diff" | "insert" | "remove" | "delete" | "undo" | "highlight";

type Props = {
  rows: SnippetRow[];
  lines?: number;
  busy?: boolean;
  // snippet to mark as if the pointer was over its row (something outside points at it), null: none
  active?: string | null;
  // legend of colours / patterns / symbols above the rows, default true
  legend?: boolean;
  // reasons for "needs attention" which are not in the rows (e.g. "md file not saved"): added to the derived ones
  extra?: string[];
  // button of a row pressed. "button": the pressed element, e.g. to open a popconfirm next to it
  onAction: (action: RowAction, row: SnippetRow, button: HTMLElement) => void;
  // button "+ add snippet" under the rows pressed. Not given: no button
  onAdd?: () => void;
  // rendered in the line of "+ add snippet", on the left (the button stays on the right)
  addStart?: React.ReactNode;
  onHover?: (row: SnippetRow | null) => void;
  // lines of the md file which belong to no snippet, sorted: inert lines between the rows
  gaps?: LineRange[];
  // "highlight" of such a line pressed
  onGap?: (gap: LineRange) => void;
  getBody?: (snippet: string) => Promise<string>;
  // delete mode of the project: see the top comment
  deleting?: boolean;
  // true: "highlight" buttons (of rows and of gaps) are not rendered - nothing to mark lines in
  noHighlight?: boolean;
};

// found in the md file
const found = (row: SnippetRow) => row.start !== null && row.end !== null;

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
  const sorted = rows
    .filter(found)
    .sort((a, b) => (a.start as number) - (b.start as number) || a.snippet.localeCompare(b.snippet));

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
export function attention(rows: SnippetRow[]): { kind: string; count: number; label: string; snippets: string[] }[] {
  const states = rows.map((row) => stateOf(row, rows));

  // paths of the rows which pass the test: the rows a reason is about (lit when its chip is hovered)
  const of = (test: (row: SnippetRow, state: RowState) => boolean) =>
    rows.filter((row, i) => test(row, states[i])).map((row) => row.snippet);

  return [
    { label: "to decide", kind: "decide", snippets: of((row, state) => state === "not_listed") },
    { label: "in conflict", kind: "conflict", snippets: of((row, state) => state === "conflict") },
    { label: "not in md file", kind: "missing", snippets: of((row, state) => state === "missing") },
    // text of an excluded / not listed snippet doesn't matter
    {
      label: "differ",
      kind: "differs",
      snippets: of((row, state) => row.sync === false && (state === "listed" || state === "conflict")),
    },
    { label: "not saved", kind: "unsaved", snippets: of((row) => row.unsaved === true) },
  ]
    .filter((item) => item.snippets.length > 0)
    .map((item) => ({ ...item, count: item.snippets.length, label: `${item.snippets.length} ${item.label}` }));
}

/**
 * Verdict of a row - the one thing its left edge (and its bar on the map) says:
 *   ok  - fine, nothing to do with its place on the list            green
 *   bad - needs action: decide, resolve a conflict, insert / remove  red
 *   off - ignored: excluded by a listed snippet, or removed          grey, hatched background
 */
const VERDICT: Record<RowState, "ok" | "bad" | "off"> = {
  listed: "ok",
  not_listed: "bad",
  conflict: "bad",
  missing: "bad",
  excluded: "off",
  removed: "off",
};

/**
 * Small floppy disk: is the place of the row on the list saved to the json of the project.
 * Colour comes from css (currentColor): green saved, red not saved.
 */
function Disk() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
      <path d="M2 1h10l3 3v10a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1z" fill="currentColor" />
      <rect x="4" y="1" width="7" height="4" fill="#fff" />
      <rect x="8.4" y="1.7" width="1.6" height="2.6" fill="currentColor" />
      <rect x="3.5" y="9" width="9" height="5" rx="0.5" fill="#fff" />
    </svg>
  );
}

const GROUP_TITLE = {
  resolved: "overlap group, resolved: every snippet is listed or excluded by a listed one",
  open: `overlap group, needs decision: "pick" one of the not listed snippets`,
  conflict: `overlap group, conflict: two listed snippets share lines - "keep" one of them`,
};

// texts of tooltips used in more than one place
const NOT_SAVED = `"listed" was changed and is not saved to the json yet - press Save`;

// width of one lane of the map in px (bar + gap)
const LANE = 9;

export default function SnippetRows({
  rows,
  lines,
  busy = false,
  active = null,
  legend = true,
  extra = [],
  onAction,
  onAdd,
  addStart,
  onHover,
  gaps = [],
  onGap,
  getBody,
  deleting = false,
  noHighlight = false,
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

  // "edit" of a row: one popconfirm for all rows ("popover-react-popconfirm" skill), opened next to the pressed
  // button. Leaving the page can lose not saved changes, so it asks first. editing: snippet of the pressed row
  const editConfirmId = `${id}-edit-confirm`;
  const editConfirm = useRef<HTMLDivElement | null>(null);
  const [editing, setEditing] = useState("");

  // the whole component: its left edge is where the body tooltip stands
  const root = useRef<HTMLDivElement | null>(null);

  // distance of the body tooltip from the hovered name in px (--popover-offset), see showBody()
  const [offset, setOffset] = useState(6);

  const groups = groupsOf(rows);

  // first line of a group in the md file, Infinity: not found there (those groups are drawn after all the gaps)
  const firstLine = (group?: SnippetRow[]) => group?.[0].start ?? Infinity;

  // inert lines standing directly above the group of the given index. Index after the last group: the rest
  const gapsAbove = (index: number) =>
    gaps
      .filter(
        (gap) =>
          gap.start < firstLine(groups[index]) && (index === 0 || gap.start >= firstLine(groups[index - 1]))
      )
      .map((gap) => (
        <li
          key={`gap-${gap.start}`}
          className="snippets_gap"
          data-testid={`agents-md-rows-gap-${gap.start}-${gap.end}`}
        >
          <span className="snippets_gap_label">
            {gap.start === gap.end ? `line ${gap.start}` : `lines ${gap.start}-${gap.end}`} · not in any snippet
          </span>
          {!noHighlight && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onGap?.(gap)}
            aria-label={`highlight lines ${gap.start}-${gap.end}, not in any snippet`}
            data-testid={`agents-md-rows-gap-highlight-${gap.start}-${gap.end}`}
          >
            highlight
          </button>
          )}
        </li>
      ));

  /**
   * What still needs attention, [] = in sync. Always derived from the rows - there is no way to set the verdict
   * from outside, so the bar can never contradict the rows under it. The parent can only add reasons the rows
   * can't know about (prop "extra"): each is one more chip, and makes the bar red.
   */
  const todo = [
    ...attention(rows),
    ...extra.map((label, i) => ({ kind: `extra-${i}`, count: 1, label, snippets: [] as string[] })),
  ];

  // chip of the status bar the pointer is over: the rows it is about are lit, the rest steps back. null: none
  const [lit, setLit] = useState<string[] | null>(null);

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
    // "as const": the attribute is typed as "hide" | "show" | "toggle" (lib/popover/popover-react.d.ts), not string
    popovertargetaction: "show" as const,
    "data-popover-hover": "",
    "aria-describedby": hintId,
    tabIndex: 0,
    onMouseEnter: () => setHint(text),
    onFocus: () => setHint(text),
  });

  // class of a row / bar while something is hovered: the hovered one, the ones overlapping it, the rest
  function mark(row: SnippetRow): string {
    // a chip of the status bar is hovered: its rows are lit, the others step back
    if (lit !== null) {
      return lit.includes(row.snippet) ? " snippets_lit" : " snippets_dimmed";
    }

    if (hovered === null) {
      return "";
    }

    if (row.snippet === hovered.snippet) {
      return " snippets_hovered";
    }

    return overlap(row, hovered) ? " snippets_related" : " snippets_dimmed";
  }

  return (
    // every class of the component has the prefix "snippets_": short common names ("body", "map", "ok" ...) are
    // styled by pages around and by scripts of the page
    <div ref={root} className="snippets_rows no-gcp-css" data-testid="agents-md-rows">
      {/*
        State of the whole list in one line: green "in sync" only when nothing needs attention - everything found
        is listed or excluded, nothing listed is missing or in conflict, no text differs, the list is saved.
      */}
      {deleting ? (
        <p
          className={`snippets_status${rows.length === 0 ? " snippets_ok" : ""}${busy ? " snippets_busy" : ""}`}
          data-testid="agents-md-rows-status"
        >
          <b>
            {rows.length === 0
              ? "✓ no text of snippets left in this md file"
              : `text of ${rows.length} snippet(s) is still in this md file`}
          </b>
        </p>
      ) : (
      <p
        // busy: the rows are being checked again, the verdict is about to change - shown faded
        className={`snippets_status${todo.length === 0 ? " snippets_ok" : ""}${busy ? " snippets_busy" : ""}`}
        data-in-sync={todo.length === 0}
        data-testid="agents-md-rows-status"
      >
        {todo.length === 0 ? (
          <b>✓ in sync - nothing needs attention</b>
        ) : (
          <>
            <b>✕ needs attention:</b>
            {todo.map((item) => (
              <span
                key={item.kind}
                className={`snippets_${item.kind}`}
                // hover: the rows (and bars of the map) this reason is about are lit
                // (a reason from prop "extra" is about no row: nothing changes)
                onMouseEnter={() => setLit(item.snippets.length > 0 ? item.snippets : null)}
                onMouseLeave={() => setLit(null)}
                data-testid={`agents-md-rows-status-${item.kind}`}
              >
                {item.label}
              </span>
            ))}
          </>
        )}
      </p>
      )}

      {/*
        Legend, compact: what the colours, patterns and symbols mean. Colour of a row answers two questions at once:
        is the snippet on "snippets": [] of the md file, and was its text found in the md file.
      */}
      {legend && (
        <div className="snippets_legend" data-testid="agents-md-rows-legend">
          {/* sample + a few words, the explanation in the dark tooltip (tipOf()) */}
          <span
            {...tipOf(`column "list": is the snippet on "snippets": [] of this md file. Full light: yes, empty: no`)}
          >
            <i className="snippets_light snippets_on" />
            <i className="snippets_light" /> list: in "snippets": []
          </span>
          <span
            {...tipOf(`column "*.md": was the text of the snippet found in the md file. Full light: yes, empty: no`)}
          >
            <i className="snippets_light snippets_on" />
            <i className="snippets_light" /> *.md: text in md file
          </span>
          <span
            {...tipOf(
              `both lights full, joined with a short line: on "snippets": [] and found in the md file - the two agree`
            )}
          >
            <b className="snippets_pair">
              <i className="snippets_light snippets_on snippets_linked" />
              <i className="snippets_light snippets_on" />
            </b>{" "}
            listed + in md file
          </span>
          <span
            {...tipOf(
              `column "save": is the place of the snippet on the list saved to the json of the project. Green: saved. Red: changed, press Save`
            )}
          >
            <b className="snippets_disk snippets_saved">
              <Disk />
            </b>
            <b className="snippets_disk snippets_unsaved">
              <Disk />
            </b>{" "}
            saved / not saved
          </span>
          <span
            {...tipOf(
              `left edge of a row = verdict. Green: fine. Red: needs action (not listed and nothing listed overlaps it, listed but not in the md file, conflict). Grey: ignored`
            )}
          >
            <i className="snippets_stripe snippets_ok" />
            <i className="snippets_stripe snippets_bad" />
            <i className="snippets_stripe snippets_off" /> fine / needs action / ignored
          </span>
          <span
            {...tipOf(
              `hatched grey, faded row: does not count. Excluded - in the md file, not listed, a listed snippet shares its lines. Or removed, not saved yet`
            )}
          >
            <i className="snippets_hatch" /> excluded: ignored
          </span>
          <span {...tipOf("text in the md file is not the same as the body of the snippet: open diff and review")}>
            <em className="snippets_differs">≠</em> md text differs from snippet
          </span>
          <span {...tipOf("text in the md file is exactly the body of the snippet")}>
            <em className="snippets_same">✓</em> same text
          </span>
          <span
            {...tipOf(
              "rows joined by a bracket share lines of the md file: only one of two overlapping snippets can be listed. Colour: green resolved, amber needs decision, red conflict"
            )}
          >
            <b className="snippets_fork">⊐</b> overlap group
          </span>
          <span
            {...tipOf(
              "map on the left: one bar per snippet found in the md file, top to bottom = lines of the md file. Bars side by side share lines"
            )}
          >
            <b className="snippets_bar" /> map: lines in md file
          </span>
        </div>
      )}

      <div className="snippets_main">
        {/*
        Map: lines of the md file top to bottom, one bar per found snippet in the colour of its state.
        Bars sharing lines stand side by side, so what overlaps what is visible without reading numbers.
      */}
        <div className="snippets_map" style={{ width: laneCount * LANE + 5 }} data-testid="agents-md-rows-map">
          {rows.filter(found).map((row) => (
            <i
              key={row.snippet}
              className={`snippets_${VERDICT[stateOf(row, rows)]}${mark(row)}`}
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
          {rows.length === 0 && <li className="snippets_empty">no snippets</li>}

          {/* names of the fixed columns on the left of every row */}
          {rows.length > 0 && (
            <li className="snippets_head">
              <span />
              <span>list</span>
              <span>*.md</span>
              <span>save</span>
              <span>snippet</span>
            </li>
          )}

          {groups.map((group, groupIndex) => [
            ...gapsAbove(groupIndex),
            ...group.map((row, index) => {
              const state = stateOf(row, rows);

              const grouped = group.length > 1;

              const cut = row.snippet.lastIndexOf("/") + 1;

              // one button: short label = the action. No tooltip on purpose (it got in the way of the next button)
              const button = (action: RowAction) => (
                <button
                  key={action}
                  type="button"
                  disabled={busy}
                  onClick={(e) => onAction(action, row, e.currentTarget)}
                  data-testid={`agents-md-rows-${action}-${row.snippet}`}
                >
                  {action}
                </button>
              );

              return (
                <li
                  key={row.snippet}
                  className={`snippets_${VERDICT[state]}${mark(row)}`}
                  data-state={state}
                  data-sync={row.sync ?? undefined}
                  // hover anywhere over the row: body of the snippet in the tooltip on the left of the component
                  // popovertargetaction "show": a click in the row (also on its buttons) never hides the tooltip by toggling
                  {...(getBody
                    ? {
                        popovertarget: bodyTipId,
                        popovertargetaction: "show",
                        "data-popover-hover": "",
                        "aria-describedby": bodyTipId,
                      }
                    : {})}
                  onMouseEnter={(e) => {
                    enter(row);

                    showBody(row.snippet, e.currentTarget);
                  }}
                  onMouseLeave={leave}
                  data-testid={`agents-md-rows-row-${row.snippet}`}
                >
                  {/*
                  First column: ≠ / ✓ - text in the md file against the body of the snippet, only for rows on the
                  list (text of a not listed / excluded snippet doesn't matter).
                  "Needs a decision" has no mark of its own: the red left edge of the row already says it.
                */}
                  <span className="snippets_sync">
                    {(state === "listed" || state === "conflict") && row.sync === false && (
                      <em
                        className="snippets_differs"
                        {...tipOf(
                          "text in the md file is not the same as the body of the snippet: open diff and review"
                        )}
                        tabIndex={undefined}
                      >
                        ≠
                      </em>
                    )}
                    {(state === "listed" || state === "conflict") && row.sync === true && (
                      <em
                        className="snippets_same"
                        {...tipOf("text in the md file is exactly the body of the snippet")}
                        tabIndex={undefined}
                      >
                        ✓
                      </em>
                    )}
                    {/* about all projects: not the same in some md file which lists this snippet */}
                    {row.not_in_sync && (
                      <em
                        className="snippets_elsewhere"
                        {...tipOf(row.not_in_sync)}
                        tabIndex={undefined}
                        data-testid={`agents-md-rows-not-in-sync-${row.snippet}`}
                      >
                        <SyncX />
                      </em>
                    )}
                  </span>

                  {/* the two facts, each in its own column: on "snippets": []? text found in the md file? */}
                  <i
                    // "linked": on the list AND found in the md file - a short line joins the two lights (css)
                    className={`snippets_light${row.listed ? " snippets_on" : ""}${
                      row.listed && found(row) ? " snippets_linked" : ""
                    }`}
                    {...tipOf(row.listed ? `on "snippets": [] of the md file` : `not on "snippets": [] of the md file`)}
                    tabIndex={undefined}
                    data-listed={row.listed}
                  />
                  <i
                    className={`snippets_light${found(row) ? " snippets_on" : ""}`}
                    {...tipOf(
                      found(row) ? "its text was found in the md file" : "its text was not found in the md file"
                    )}
                    tabIndex={undefined}
                    data-found={found(row)}
                  />

                  {/* is the place of this row on the list saved to the json */}
                  <span
                    className={`snippets_disk ${row.unsaved ? "snippets_unsaved" : "snippets_saved"}`}
                    {...tipOf(row.unsaved ? NOT_SAVED : "saved: the same as in the json of the project")}
                    tabIndex={undefined}
                    data-saved={!row.unsaved}
                  >
                    <Disk />
                  </span>

                  <span className="snippets_name" data-testid={`agents-md-rows-name-${row.snippet}`}>
                    <small>{row.snippet.slice(0, cut)}</small>
                    <b>{row.snippet.slice(cut)}</b>
                  </span>

                  {/* the only state with a word: rare, and the lights alone don't say it */}
                  <span className={state === "conflict" || row.gone ? "snippets_chip" : ""}>
                    {state === "conflict" && "conflict"}
                    {row.gone && "not in library"}
                  </span>

                  <span className="snippets_meta">
                    {found(row) && (
                      <>
                        {row.similarity}% · {row.start}-{row.end}
                      </>
                    )}
                  </span>

                  <span className="snippets_actions">
                    {!deleting && (
                      <>
                        {state === "not_listed" && !grouped && button("add")}
                        {state === "not_listed" && grouped && button("pick")}
                        {state === "excluded" && button("swap")}
                        {state === "conflict" && button("keep")}
                        {found(row) && button("diff")}
                        {state === "missing" && !row.gone && button("insert")}
                        {state === "removed" && button("undo")}
                      </>
                    )}
                    {state !== "removed" && button(row.gone ? "delete" : "remove")}
                    {/* the form "edit" of this snippet in the tab "Snippets": asks first (popconfirm below), then goes there */}
                    {!deleting && !row.gone && (
                      <button
                        type="button"
                        onClick={(e) => {
                          setEditing(row.snippet);
                          (editConfirm.current as any)?.showPopover({ source: e.currentTarget });
                        }}
                        data-testid={`agents-md-rows-edit-${row.snippet}`}
                      >
                        edit
                      </button>
                    )}
                    {found(row) && !noHighlight && button("highlight")}
                  </span>

                  {/* 3. groups: bracket in the right margin joining the rows of one overlap group */}
                  <span
                    className={
                      grouped
                        ? `snippets_bracket snippets_${groupState(group, rows)} snippets_${
                            index === 0 ? "first" : index === group.length - 1 ? "last" : "mid"
                          }`
                        : "snippets_bracket"
                    }
                    {...(grouped ? { ...tipOf(GROUP_TITLE[groupState(group, rows)]), tabIndex: undefined } : {})}
                  />
                </li>
              );
            }),
          ])}

          {gapsAbove(groups.length)}
        </ul>
      </div>

      {/*
        "add snippet": a snippet which is not among the rows yet. The component only reports the press (onAdd) -
        choosing which snippet (a picker, a search) belongs to the parent. Not the same as "add" of a row, which
        puts a snippet already found in the md file on the list.
      */}
      {(onAdd || addStart) && (
        <div className="snippets_add">
          {addStart}
          {onAdd && (
            <button
              type="button"
              disabled={busy}
              onClick={onAdd}
              data-testid="agents-md-rows-add-snippet"
              {...tipOf(
                `Choose a snippet from the library and put it on "snippets": [] of the md file. It is not in the md file yet: "insert" puts it there.`
              )}
              tabIndex={undefined}
            >
              + add snippet
            </button>
          )}
        </div>
      )}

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

      {/* popconfirm of "edit" of a row: "yes" is a plain link (same browser tab) to the form "edit" of the snippet */}
      <div
        ref={editConfirm}
        id={editConfirmId}
        popover="auto"
        data-popover
        className="bottom-right snippets_edit_confirm"
        data-testid="agents-md-rows-edit-confirm"
      >
        <p>
          Leave this page and edit <b>{editing}</b>?<br />
          Changes which are not saved will be lost.
        </p>
        <button
          type="button"
          autoFocus
          {...{ popovertarget: editConfirmId, popovertargetaction: "hide" }}
          data-testid="agents-md-rows-edit-confirm-no"
        >
          No
        </button>
        <a
          href={`${location.pathname}?${new URLSearchParams({ t: "snippets", e: editing })}`}
          data-testid="agents-md-rows-edit-confirm-yes"
        >
          Yes, edit
        </a>
      </div>

      {/* shared tooltip of the buttons */}
      <span id={hintId} data-popover className="top snippets_hint" {...{ popover: "hint" }}>
        {hint}
      </span>
    </div>
  );
}

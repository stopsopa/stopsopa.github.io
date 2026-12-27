/**
 * Tab "Lab": playground for <SnippetRows> (SnippetRows.tsx) - the list of snippets of an md file.
 * Nothing here talks to the server: rows are made by hand, to drive the component into every state it can have
 * in the box "Matching snippets", without preparing real snippets and md files for each case.
 *
 * State of the left column (and positions of the bars) is kept in the url: ?t=lab&w=...&n=...&y=... (useLabParams
 * of urlState.ts) - a case can be reloaded and shared as a link.
 *
 * Three columns over the whole width of the screen:
 *   1. left   - rows: name of the snippet (with suggestions), listed, found in the md file, lines, similarity,
 *               in sync / differs, not saved. Presets fill the list with typical cases. State of a row
 *               (excluded, conflict ...) is NOT set here: the component derives it from "listed" and from what
 *               overlaps what - shown read only, to see what came out.
 *   2. middle - board: the md file as a tall rectangle, one line = LINE px. Every row found in the md file is a bar:
 *                 top edge / bottom edge dragged up and down  - first / last line of the match (independently)
 *                 middle dragged left and right              - only moves the bar aside, by pixel, so bars don't
 *                                                              cover each other. It changes nothing in the data.
 *                 middle dragged up and down                 - the whole range moves, its length stays
 *               Bars sharing lines overlap = one group in the component. The amber band: lines the component asks
 *               to mark in the editor (onHover) - what the Ace editor would highlight.
 *   3. right  - the component, and a log of what it reported (onAction, onHover).
 *
 * Buttons of the component work like in the real box, on the rows of the lab:
 *   add / pick / swap / keep - listed, overlapping listed ones off the list      diff   - in sync
 *   remove - off the list and not in the md file anymore                         insert - found, in sync
 *            (a row the json doesn't have - never saved - is gone at once,
 *            otherwise it stays as "removed" until "simulate Save")
 *   undo   - back on the list
 * "not saved" follows "listed": it means "listed differs from the json", so it flips with every change of "listed".
 * "simulate Save" (right column): all rows saved, rows "removed" disappear.
 */
import React, { useId, useMemo, useRef, useState } from "react";

import SnippetNameSelect from "./SnippetNameSelect.tsx";

import SnippetRows, { listedOver, stateOf, type RowAction, type SnippetRow } from "./SnippetRows.tsx";

import { useLabParams, type LabRow } from "./urlState.ts";

import "./SnippetRowsLab.css";

// row of the lab as it is kept in the url (LabRow of urlState.ts) + its index on the list, as id
type Item = LabRow & { id: number };

// height of one line of the md file on the board, px
const LINE = 14;

// names to choose from in the field "snippet"
const NAMES = [
  "CLAUDE.md",
  "context/grug.md",
  "node_js/tsx.md",
  "node_js/typestripping.md",
  "node_js/ts/mysnippet.md",
  "node_js/typescript/tsconfig.md",
  "esbuild/esbuild.md",
  "css/nesting.md",
  "stopsopa/github/readme/toc.md",
  "stopsopa/popover/overlap/a.md",
  "stopsopa/popover/overlap/b.md",
  "stopsopa/popover/overlap/c.md",
  "AGENTS.md",
  "README.md",
  "context/attention_control.md",
  "context/no_summary.md",
  "context/allowed_commands.md",
  "node_js/esm.md",
  "node_js/native_tests.md",
  "node_js/ts/big.md",
  "node_js/ts/small.md",
  "node_js/typescript/new_file.md",
  "node_js/typescript/strict.md",
  "react/no_use_callback.md",
  "react/components.md",
  "react/testid.md",
  "css/no_scss.md",
  "css/local_styles.md",
  "bash/scripting.md",
  "bash/colours.md",
  "git/commit_message.md",
  "git/branches.md",
  "docker/compose.md",
  "docker/coding_style.md",
  "testing/playwright.md",
  "testing/vitest.md",
  "testing/e2e_testid.md",
  "package_manager/pnpm.md",
  "package_manager/asdf.md",
  "comments/keep_existing.md",
  "comments/create_description.md",
  "stopsopa/github/project_features.md",
  "stopsopa/github/project_overview.md",
  "a/very/deep/directory/structure/of/the/library/with/a_long_file_name.md",
];

let nextId = 1;

// one row of the lab: defaults + what is given. Bars are spread to the right one after another
function item(snippet: string, from: number, to: number, patch: Partial<Item> = {}): Item {
  const id = nextId++;

  return {
    id,
    snippet,
    listed: false,
    found: true,
    from,
    to,
    similarity: 100,
    sync: true,
    unsaved: false,
    x: 30 + ((id - 1) % 6) * 44,
    ...patch,
  };
}

// typical cases, to fill the list with one click
const PRESETS: Record<string, () => Item[]> = {
  "chain a-b-c (a and c don't overlap)": () => [
    item("stopsopa/popover/overlap/a.md", 1, 7),
    item("stopsopa/popover/overlap/b.md", 5, 11, { similarity: 87, sync: false }),
    item("stopsopa/popover/overlap/c.md", 9, 16),
  ],
  "one line snippet inside bigger ones": () => [
    item("stopsopa/popover/overlap/a.md", 1, 8, { sync: false }),
    item("stopsopa/popover/overlap/b.md", 8, 14, { similarity: 87, sync: false }),
    item("CLAUDE.md", 13, 13, { listed: true }),
    item("stopsopa/popover/overlap/c.md", 13, 21, { sync: false }),
  ],
  "bigger and smaller over the same lines": () => [
    item("node_js/ts/big.md", 4, 20, { listed: true, similarity: 83, sync: false }),
    item("node_js/ts/small.md", 12, 20),
  ],
  "conflict: two listed overlap": () => [
    item("node_js/tsx.md", 3, 12, { listed: true }),
    item("node_js/typestripping.md", 10, 18, { listed: true, sync: false }),
  ],
  "no overlaps, every state": () => [
    item("context/grug.md", 1, 3, { listed: true }),
    item("node_js/tsx.md", 6, 12, { listed: true, sync: false, similarity: 91 }),
    item("esbuild/esbuild.md", 15, 22, { unsaved: true }),
    item("css/nesting.md", 1, 5, { listed: true, found: false }),
    item("node_js/typescript/tsconfig.md", 1, 5, { found: false }),
  ],
  "many: two groups and singles": () => [
    item("context/grug.md", 1, 2, { listed: true }),
    item("stopsopa/popover/overlap/a.md", 4, 10, { listed: true }),
    item("stopsopa/popover/overlap/b.md", 8, 14, { similarity: 87, sync: false }),
    item("stopsopa/popover/overlap/c.md", 12, 18),
    item("node_js/tsx.md", 21, 26, { listed: true, sync: false }),
    item("node_js/ts/big.md", 29, 40, { similarity: 80, sync: false }),
    item("node_js/ts/small.md", 34, 38),
    item("css/nesting.md", 1, 5, { listed: true, found: false }),
  ],
};

// row of the lab -> row of the component
const toRow = ({ snippet, listed, found, from, to, similarity, sync, unsaved }: Item): SnippetRow => ({
  snippet,
  listed,
  start: found ? from : null,
  end: found ? to : null,
  similarity: found ? similarity : null,
  sync: found ? sync : null,
  unsaved,
});

export default function SnippetRowsLab() {
  /**
   * Everything set in the left column lives in the url (useLabParams of urlState.ts, "queryparams-react" skill):
   * reload and a shared link restore the case. No copy in useState - the url is the state.
   */
  const { params, setParam, setParams } = useLabParams();

  // id of a row = its index on the list
  const items: Item[] = params.rows.map((row, id) => ({ ...row, id }));

  // the same way of calling as a setter of useState: new list, or a function of the current one
  const setItems = (next: Item[] | ((items: Item[]) => Item[])) =>
    setParam(
      "rows",
      (typeof next === "function" ? next(items) : next).map(({ id, ...row }) => row)
    );

  // number of lines of the simulated md file: height of the board, scale of the map of the component
  const lines = params.lines;

  const setLines = (value: number) => setParam("lines", value);

  const busy = params.busy;

  const setBusy = (value: boolean) => setParam("busy", value);

  // last things the component reported, the newest first
  const [log, setLog] = useState<string[]>([]);

  /**
   * Snippet the pointer is over - in any of the three columns: its row of the form, its bar on the board, its row /
   * bar in the component (onHover). The same snippet is marked in all three.
   */
  const [active, setActive] = useState<string | null>(null);

  // bar being dragged: which one, what part of it, where the pointer and the bar were when it started
  const drag = useRef<{ id: number; part: "top" | "bottom" | "move"; x: number; y: number; start: Item } | null>(null);

  // one dark tooltip shared by everything in the lab ("popover-react-tooltip" skill), no "title" attributes
  const hintId = useId();

  const [hint, setHint] = useState("");

  /**
   * Attributes which give an element a tooltip with the given text (the same idea as tipOf() of SnippetRows.tsx).
   *
   *   <label {...tipOf("explanation")}>...</label>
   */
  const tipOf = (text: string) => ({
    popovertarget: hintId,
    // "as const": the attribute is typed as "hide" | "show" | "toggle" (lib/popover/popover-react.d.ts), not string
    popovertargetaction: "show" as const,
    "data-popover-hover": "",
    "aria-describedby": hintId,
    onMouseEnter: () => setHint(text),
    onFocus: () => setHint(text),
  });

  const rows = items.map(toRow);

  // names offered in the field "snippet": the examples + names typed in the rows. The same array until they change
  const used = items.map((row) => row.snippet).join(",");

  const names = useMemo(() => [...new Set([...NAMES, ...used.split(",").filter(Boolean)])], [used]);

  // its lines get the amber band on the board: what the Ace editor would highlight
  const shown = rows.find((row) => row.snippet === active) ?? null;

  const update = (id: number, patch: Partial<Item>) =>
    setItems((items) => items.map((row) => (row.id === id ? { ...row, ...patch } : row)));

  const say = (line: string) => setLog((log) => [line, ...log].slice(0, 12));

  // buttons of the component: the same effect on the rows as in the real box, see the top comment
  function action(name: RowAction, row: SnippetRow) {
    say(`onAction("${name}", ${row.snippet})`);

    // listed snippets which share lines with the row: they go off the list when it is picked
    const out = listedOver(row, rows).map((other) => other.snippet);

    /**
     * "listed" of a row set to a value. "unsaved" means "listed differs from the json", so it flips together with
     * "listed": putting back what the json has makes the row saved again.
     */
    const list = (entry: Item, listed: boolean): Item =>
      entry.listed === listed ? entry : { ...entry, listed, unsaved: !entry.unsaved };

    setItems((items) =>
      items
        .filter((entry) => {
          /**
           * "remove": off the list and its text out of the md file. What is left to show depends on the json:
           *   the json has the snippet (listed and saved, or taken off the list and not saved) - the row stays as
           *     "removed" (undo), until "Save"
           *   the json doesn't have it (just added, never saved, or never listed) - nothing is left of it: the row
           *     is gone at once
           */
          const inJson = entry.listed !== entry.unsaved;

          return !(name === "remove" && entry.snippet === row.snippet && !inJson);
        })
        .map((entry) => {
          if (entry.snippet !== row.snippet) {
            return ["add", "pick", "swap", "keep"].includes(name) && out.includes(entry.snippet)
              ? list(entry, false)
              : entry;
          }

          switch (name) {
            case "diff":
              return { ...entry, sync: true, similarity: 100 };
            case "insert":
              return { ...entry, found: true, sync: true, similarity: 100 };
            case "remove":
              return { ...list(entry, false), found: false };
            default:
              // add, pick, swap, keep, undo
              return list(entry, true);
          }
        })
    );
  }

  // pointer pressed on a part of a bar: dragging starts, the pressed element gets all moves of the pointer
  function down(e: React.PointerEvent<HTMLElement>, start: Item, part: "top" | "bottom" | "move") {
    drag.current = { id: start.id, part, x: e.clientX, y: e.clientY, start };

    e.currentTarget.setPointerCapture(e.pointerId);

    e.preventDefault();
  }

  // edges move by whole lines, each on its own. The middle moves the whole bar: aside by pixel, up / down by lines
  function move(e: React.PointerEvent<HTMLElement>) {
    const current = drag.current;

    if (current === null) {
      return;
    }

    const { id, part, start } = current;

    const moved = Math.round((e.clientY - current.y) / LINE);

    if (part === "top") {
      update(id, { from: Math.min(Math.max(start.from + moved, 1), start.to) });
    } else if (part === "bottom") {
      update(id, { to: Math.max(Math.min(start.to + moved, lines), start.from) });
    } else {
      // the whole bar: aside by pixel, up / down by whole lines with its length kept (stops at the edges of the file)
      const shift = Math.min(Math.max(moved, 1 - start.from), lines - start.to);

      update(id, { x: Math.max(start.x + e.clientX - current.x, 0), from: start.from + shift, to: start.to + shift });
    }
  }

  return (
    <div className="agents_md_lab no-gcp-css" data-testid="agents-md-lab">
      {/* 1. rows */}
      <div className="rows">
        <h3>Rows</h3>

        <p className="tools">
          <select
            value=""
            onChange={(e) => e.target.value && setItems(PRESETS[e.target.value]())}
            data-testid="agents-md-lab-preset"
          >
            <option value="">load preset ...</option>
            {Object.keys(PRESETS).map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setItems((items) => [...items, item(NAMES[items.length % NAMES.length], 1, 5)])}
            data-testid="agents-md-lab-add"
          >
            + row
          </button>
          <button type="button" onClick={() => setItems([])} data-testid="agents-md-lab-clear">
            clear
          </button>
          {/* everything of the lab back to its defaults (null): rows, lines, busy - their keys leave the url */}
          <button
            type="button"
            onClick={() => setParams({ rows: null, lines: null, busy: null })}
            {...tipOf("back to the defaults: chain a-b-c, 40 lines, not busy")}
            data-testid="agents-md-lab-reset"
          >
            reset
          </button>
          <label>
            lines of md file{" "}
            <input
              type="number"
              min={5}
              max={400}
              value={lines}
              onChange={(e) => setLines(Math.max(Number(e.target.value) || 5, 5))}
              data-testid="agents-md-lab-lines"
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={busy}
              onChange={(e) => setBusy(e.target.checked)}
              data-testid="agents-md-lab-busy"
            />{" "}
            busy
          </label>
        </p>

        {items.map((row) => (
          <fieldset
            key={row.id}
            className={row.snippet === active ? "active" : ""}
            onMouseEnter={() => setActive(row.snippet)}
            onMouseLeave={() => setActive(null)}
            data-testid={`agents-md-lab-row-${row.id}`}
          >
            <p>
              {/* choose from the known names, or type a new one ("+ use ...") */}
              <SnippetNameSelect
                value={row.snippet}
                names={names}
                onChange={(snippet) => update(row.id, { snippet })}
                testid={`agents-md-lab-snippet-${row.id}`}
              />
              <button
                type="button"
                onClick={() => setItems((items) => items.filter((other) => other.id !== row.id))}
                {...tipOf("delete this row")}
                data-testid={`agents-md-lab-delete-${row.id}`}
              >
                ✕
              </button>
            </p>
            <p>
              <label {...tipOf(`on "snippets": [] of the md file`)}>
                <input
                  type="checkbox"
                  checked={row.listed}
                  onChange={(e) => update(row.id, { listed: e.target.checked })}
                  data-testid={`agents-md-lab-listed-${row.id}`}
                />{" "}
                listed
              </label>
              <label {...tipOf("its text was found in the md file")}>
                <input
                  type="checkbox"
                  checked={row.found}
                  onChange={(e) => update(row.id, { found: e.target.checked })}
                  data-testid={`agents-md-lab-found-${row.id}`}
                />{" "}
                in md file
              </label>
              <label {...tipOf(`"listed" differs from the json on the disk`)}>
                <input
                  type="checkbox"
                  checked={row.unsaved}
                  onChange={(e) => update(row.id, { unsaved: e.target.checked })}
                  data-testid={`agents-md-lab-unsaved-${row.id}`}
                />{" "}
                not saved
              </label>
            </p>
            {/* only for a row found in the md file */}
            <p className={row.found ? "" : "off"}>
              <label>
                lines{" "}
                <input
                  type="number"
                  min={1}
                  max={row.to}
                  value={row.from}
                  disabled={!row.found}
                  onChange={(e) => update(row.id, { from: Math.min(Math.max(Number(e.target.value) || 1, 1), row.to) })}
                  data-testid={`agents-md-lab-from-${row.id}`}
                />
                {" - "}
                <input
                  type="number"
                  min={row.from}
                  max={lines}
                  value={row.to}
                  disabled={!row.found}
                  onChange={(e) =>
                    update(row.id, { to: Math.max(Math.min(Number(e.target.value) || 1, lines), row.from) })
                  }
                  data-testid={`agents-md-lab-to-${row.id}`}
                />
              </label>
              <label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={row.similarity}
                  disabled={!row.found}
                  onChange={(e) =>
                    update(row.id, { similarity: Math.min(Math.max(Number(e.target.value) || 0, 0), 100) })
                  }
                  data-testid={`agents-md-lab-similarity-${row.id}`}
                />
                %
              </label>
              {/* one flag: in sync is the opposite of differs */}
              <label>
                <input
                  type="radio"
                  name={`agents-md-lab-sync-${row.id}`}
                  checked={row.sync}
                  disabled={!row.found}
                  onChange={() => update(row.id, { sync: true })}
                  data-testid={`agents-md-lab-sync-${row.id}`}
                />{" "}
                in sync
              </label>
              <label>
                <input
                  type="radio"
                  name={`agents-md-lab-sync-${row.id}`}
                  checked={!row.sync}
                  disabled={!row.found}
                  onChange={() => update(row.id, { sync: false })}
                  data-testid={`agents-md-lab-differs-${row.id}`}
                />{" "}
                differs
              </label>
            </p>
            <p className="state">
              derived state: <b>{stateOf(toRow(row), rows)}</b>
            </p>
          </fieldset>
        ))}
      </div>

      {/* 2. board: the md file, bars = matches */}
      <div className="board_column">
        <h3>Md file: lines of the matches</h3>

        <p className="tools">
          drag top / bottom edge of a bar: first / last line. Drag its middle: move the whole bar, any direction.
        </p>

        <div className="board" style={{ height: lines * LINE }} data-testid="agents-md-lab-board">
          {/* numbers of lines, every fifth */}
          {Array.from({ length: Math.floor(lines / 5) }, (unused, i) => (i + 1) * 5).map((line) => (
            <span key={line} className="line" style={{ top: (line - 1) * LINE }}>
              {line}
            </span>
          ))}

          {/* lines the component asked to mark in the editor */}
          {shown && shown.start !== null && shown.end !== null && (
            <div
              className="shown"
              style={{ top: (shown.start - 1) * LINE, height: (shown.end - shown.start + 1) * LINE }}
              data-testid="agents-md-lab-shown"
            />
          )}

          {items
            .filter((row) => row.found)
            .map((row) => (
              <div
                key={row.id}
                className={`bar ${stateOf(toRow(row), rows)}${row.snippet === active ? " active" : ""}`}
                {...tipOf(`${row.snippet} · lines ${row.from}-${row.to}`)}
                onMouseEnter={() => {
                  setActive(row.snippet);

                  setHint(`${row.snippet} · lines ${row.from}-${row.to}`);
                }}
                onMouseLeave={() => setActive(null)}
                style={{ top: (row.from - 1) * LINE, height: (row.to - row.from + 1) * LINE, left: row.x }}
                data-testid={`agents-md-lab-bar-${row.id}`}
              >
                <i
                  className="top"
                  onPointerDown={(e) => down(e, row, "top")}
                  onPointerMove={move}
                  onPointerUp={() => (drag.current = null)}
                  data-testid={`agents-md-lab-bar-top-${row.id}`}
                />
                <span
                  onPointerDown={(e) => down(e, row, "move")}
                  onPointerMove={move}
                  onPointerUp={() => (drag.current = null)}
                  data-testid={`agents-md-lab-bar-move-${row.id}`}
                >
                  {row.snippet.slice(row.snippet.lastIndexOf("/") + 1)}
                </span>
                <i
                  className="bottom"
                  onPointerDown={(e) => down(e, row, "bottom")}
                  onPointerMove={move}
                  onPointerUp={() => (drag.current = null)}
                  data-testid={`agents-md-lab-bar-bottom-${row.id}`}
                />
              </div>
            ))}
        </div>
      </div>

      {/* 3. the component + what it reported */}
      <div className="component">
        <h3>&lt;SnippetRows&gt;</h3>

        <div className="frame">
          <SnippetRows
            rows={rows}
            lines={lines}
            busy={busy}
            // pointer over a row of the form / a bar of the board: the component marks that snippet too
            active={active}
            onAction={action}
            // the real box opens the picker of the library here. The lab: a new row, listed, not in the md file
            onAdd={() => {
              say("onAdd()");

              const free =
                names.find((name) => !items.some((row) => row.snippet === name)) ?? `new/snippet_${items.length}.md`;

              setItems((items) => [...items, item(free, 1, 5, { listed: true, found: false, unsaved: true })]);
            }}
            onHover={(row) => {
              setActive(row ? row.snippet : null);

              say(row ? `onHover(${row.snippet}, lines ${row.start}-${row.end})` : "onHover(null)");
            }}
            // no library here: the tooltip shows a made up body
            getBody={async (snippet) =>
              `# body of ${snippet}\n\nMade up text of the lab.\nIn the real box: body of the snippet from the library.`
            }
          />
        </div>

        {/*
          What "Save" of the real box does to the list: everything is saved (no row "not saved"), and rows with
          nothing left - not on the list and not in the md file ("removed") - disappear.
        */}
        <p className="tools">
          <button
            type="button"
            onClick={() => {
              say("simulated Save");

              setItems((items) =>
                items.filter((row) => row.listed || row.found).map((row) => ({ ...row, unsaved: false }))
              );
            }}
            data-testid="agents-md-lab-save"
            {...tipOf(
              `What "Save" does to the list: every row becomes saved, rows "removed" (not on the list, not in the md file) disappear.`
            )}
          >
            simulate Save
          </button>
        </p>

        <h3>Events</h3>

        <pre className="log" data-testid="agents-md-lab-log">
          {log.join("\n") || "nothing yet: hover a row, press a button"}
        </pre>
      </div>

      {/* shared dark tooltip of the lab (look: .snippets_hint of SnippetRows.css) */}
      <span id={hintId} data-popover className="top snippets_hint" {...{ popover: "hint" }}>
        {hint}
      </span>
    </div>
  );
}

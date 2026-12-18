/**
 * Floating box (right side of the screen, can be dragged by the handle in its header) shown next to the editor of
 * an md file (MdFileEditor.tsx): list of snippets of the library which MATCH the content of the editor.
 * Purpose: go through the snippets found in the md file one by one and bring the md file and the snippet in sync.
 *
 *   <MdFileSnippets
 *     md_file="AGENTS.md"                         // only a label in the diff
 *     reload={file}                              // new value = new file loaded: match again
 *     edited={edits}                              // new value = the user typed in the editor: match again (debounced)
 *     getContent={() => editor.current?.value}    // content of the editor now
 *     onApply={(content) => { ... }}              // new content of the whole md file, to put in the editor
 *     stored={["css/nesting.md"]}                 // "snippets" of the md file from the json of the project
 *     onSnippets={(snippets) => { ... }}          // the list as it would be saved now, after every change of it
 *     getLine={() => 42}                          // line of the cursor in the editor (1-based), for "insert"
 *     onReveal={() => { ... }}                    // optional: scroll the page to that cursor ("insert" with the
 *                                                 // checkbox "insert now" calls it, waits 0.2 sec and only then
 *                                                 // puts the snippet there. Not used with the diff modal)
 *     onShow={(range) => { ... }}                 // "highlight" of a row: [first, last] line of its match, null: unmark
 *   />
 *
 * How it works:
 *   1. match: POST /agents_md/matcher { content } - content of the editor (not the file on the disk), so the line
 *      numbers are always the ones of what the user sees. Run on load, after every applied diff, with "Refresh",
 *      and before opening a diff when the editor was edited in the meantime.
 *   2. matching = matcher found a position and similarity >= similarity_threshold_percentage of ../config.json
 *      (loaded live with every match, ./config.ts). Only matching snippets are listed.
 *   3. click on a row: modal on top with <MonacoDiff resolve>:
 *        left  - part of the md file: 5 lines above + chunk + 5 lines below (cutMd() of ./cutMd.ts, chunk =
 *                lines similarity_start - similarity_end, see range())
 *        right - the same 5 lines above + body of the snippet (GET /agents_md/snippet) + the same 5 lines below
 *      The user makes both sides the same.
 *   4. "Apply" (active when both sides are the same):
 *        - resolved text without the context differs from the body of the snippet: the snippet is saved the same
 *          way the form of a snippet saves it (SnippetEditor.tsx, ../CHANGE_SNIPPET_CONTENT.md "Save in two steps"),
 *          description and tags kept:
 *            a. dry run (PUT /agents_md/snippet, "propagate": "dryrun"), nothing is written
 *            b. always: the diff is replaced with the list of md files of projects which list the snippet
 *               (<SnippetPropagate>, can be empty), "Proceed"
 *               sends the real run ("propagate": true): snippet saved, md files of other projects updated, report
 *               written. The list of what really happened stays in the modal until "Close"
 *        - the part of the md file is replaced with the resolved text IN MEMORY (onApply) - the md file itself is
 *          saved later, the regular way ("Save" of MdFileEditor.tsx, with its save sequence)
 *   5. every row found in the md file says if the snippet is IN SYNC with the content of the editor as it is now. Not by similarity:
 *      body of the snippet is fetched and compared with === against the chunk of the md file (center piece of
 *      cutMd()) - the same two texts the diff shows. Equal - green "in sync", not - orange "differs". It is always current: the match is run again after every applied diff
 *      and after every edit in the editor ("edited", debounced).
 *   6. the list is also what is saved as "snippets" of the md file in the json of the project. Kept only in memory
 *      here, reported to the parent with onSnippets() after every change - MdFileEditor.tsx saves it together with
 *      the md file ("Save"). List = "stored" (snippets from the json) + added - removed. Matching alone does NOT put
 *      a snippet on the list (that is what the project X of ProjectsTab.tsx / ProjectTab.tsx checks). States of a row:
 *        listed (green)      - on the list, found in the md file           diff, remove
 *        not listed (amber)  - found in the md file, not on the list       "add", diff, remove
 *        not in md file (red)- on the list, not found in the md file       insert, remove
 *        removed (grey)      - removed, not saved yet                      undo (only the list, cut text stays cut)
 *      "•" after the name: state on the list differs from the json on the disk ("Save" needed).
 *        - "remove" in every row (after popconfirm, "popover-react-popconfirm" skill): the chunk of the snippet is cut
 *          out of the md file IN MEMORY (onApply) and the row stays, marked as removed (not in the saved list)
 *        - "Add snippet": popup with the search of the library (SnippetPicker.tsx), "add" puts the snippet on the
 *          list. It is not in the md file yet: row "not in md file"
 *        - "insert" in a row "not in md file": the user puts the cursor in the editor where the snippet should go
 *          (getLine), the diff modal of point 3 opens with the body of the snippet put above that line (insert()).
 *          Checkbox "insert now" (under the rows, off by default, remembered in localStorage): no diff modal, the body goes to the editor at once
 *        - button "highlight" of a row: marks the lines of its match in the editor (onShow), pressed again: unmarks.
 *          (It used to be a checkbox + hover over a row - impractical: the marks followed the pointer)
 *        - rows "not in md file" also: snippets from the json which matcher doesn't find in the md file anymore
 *      New "stored" (file loaded / saved): added and removed are forgotten.
 *   7. overlapping snippets (two versions of the same text, or a bigger and a smaller one over the same lines):
 *      matching snippets whose lines share at least one line are drawn as one group (groupsOf() of SnippetRows.tsx). Only one of
 *      two overlapping snippets can be on the list - the other one is "excluded": still shown, not counted by
 *      "in sync" (the same rule in ../matcher/src/projects.rs). Buttons with short labels + tooltips
 *      ("popover-react-tooltip" skill): "pick" / "swap" / "keep" - all three are choose(): the snippet goes on the list,
 *      listed ones overlapping it go off. Header of the group says: resolved / N need decision / conflict.
 *
 *   8. listed snippets which are not in the library anymore ("gone", e.g. deleted while the project was deleted): the row
 *      has only "delete", which takes the path off the list. Saved with "Save", like every change of the list.
 *
 * DELETE MODE of the project (prop onRemoveNow given, ProjectDelete.tsx): only snippets found in the md file are shown,
 * with "remove" and "highlight" only. "remove" doesn't change the list: the md file without the text of the snippet is
 * given to onRemoveNow, which saves it at once, without the popconfirm. No "+ add snippet", no checkbox "insert now".
 *
 * HOW THE LIST LOOKS is not here anymore: rows, colours, overlap groups, map of overlaps, legend, status of the
 * whole list, tooltips, button "+ add snippet" are <SnippetRows> (SnippetRows.tsx, described there; tried by hand
 * in the tab "Rows lab"). This file gives it "rows" (built from the match + the list) and does what it reports:
 * action() for the buttons of a row, the picker for "+ add snippet", onShow for the hovered row. Where the points
 * above describe looks of rows (colours, labels, "•") they describe the meaning - the drawing is the component's.
 *
 * Box: <Modal backdrop={false}> ("popover-react-non-modal-dialog" skill), diff: <Modal> + <MonacoDiff>
 * ("popover-react-modal-dialog" + "monaco-wc-react" skills). Copy of the project: lib/popover/PopoverModal.tsx.
 */
import React, { useEffect, useId, useRef, useState } from "react";

import SnippetPicker from "./SnippetPicker.tsx";

import SnippetRows, { listedOver, type RowAction, type SnippetRow } from "./SnippetRows.tsx";

import { MonacoDiff } from "composite-monaco-diff/react";

import { Modal } from "../../../../../lib/popover/PopoverModal.tsx";

import { api, type ApiError, type PropagateResponse, type Snippet, type SnippetSync } from "./api.ts";

import SnippetPropagate from "./SnippetPropagate.tsx";

import { syncText } from "./SnippetSync.tsx";

import { CONFIG_URL, loadConfig } from "./config.ts";

import { snippetsListUrl, useSearchParams, useTabParams } from "./urlState.ts";

import { cutMd, splitLines, trimEmptyLines, uncovered, type Cut } from "./cutMd.ts";

import "./MdFileSnippets.css";

// localStorage: state of the checkbox "insert now", shared by all projects ("1" / "0")
const STORAGE_INSERT_NOW = "agents_md_md_file_snippets_insert_now";

// one element of "list" of POST /agents_md/matcher
type MatchItem = SnippetSync & {
  snippet: string;
  similarity: number;
  similarity_start: number | null;
  similarity_end: number | null;
  description: string | null;
  // added here (match()): chunk of the md file === body of the snippet
  sync?: boolean;
};

// result of one match: line numbers of "list" index lines of "content"
type Matched = {
  // value of the prop "reload" the match was made for: result for a previous file is not reported (onSnippets)
  of: unknown;
  content: string;
  threshold: number;
  list: MatchItem[];
  // on the list, but not in the library anymore
  gone: string[];
};

// diff of one snippet opened in the modal. "left" and "right" change while the user resolves it
type Diff = {
  item: MatchItem;
  snippet: Snippet;
  cut: Cut;
  left: string;
  right: string;
  // set for "insert" of a snippet which is not in the md file: line of the md file it is put above
  insert?: number;
};

type Props = {
  // name of the md file, for the label of the left side of the diff
  md_file: string;
  // changes when a file was loaded into the editor (null: no file)
  reload: unknown;
  // changes with every edit of the user in the editor
  edited: number;
  // content of the editor, undefined when the editor is not ready
  getContent: () => string | undefined;
  // new content of the whole md file after a diff was applied. line (1-based): where to put the cursor of the editor
  // (given after "insert": the place for the next snippet), not given: the cursor is not touched
  onApply: (content: string, line?: number) => void;
  // "snippets" of the md file as stored in the json of the project. New array = loaded / saved: start again from it
  stored: string[];
  // paths of snippets which would be saved now: stored + added - removed
  onSnippets: (snippets: string[]) => void;
  // line (1-based) of the cursor in the editor, undefined: not known - where "insert" puts a snippet
  getLine: () => number | undefined;
  // hover over a row: lines of the md file (1-based, inclusive) where the snippet was matched, null: nothing to show
  onShow: (range: [number, number] | null) => void;
  // optional: scrolls the page so the cursor of the editor is on the screen. Called by "insert" with the checkbox
  // "insert now" before the snippet is put there, so the user sees where it goes
  onReveal?: () => void;
  // given = delete mode: saves this content of the md file to the disk at once. false: not saved, nothing is changed
  onRemoveNow?: (content: string) => Promise<boolean>;
  // true: no "highlight" buttons in rows (the editor is not visible: tab "preview" of MdFileEditor.tsx)
  noHighlight?: boolean;
};

// range of lines of the md file shown in the diff: exactly what matcher matched
function range(item: MatchItem): [number, number] {
  return [item.similarity_start as number, item.similarity_end as number];
}

/**
 * cutMd() for a match, with empty lines at the edges of the chunk moved out of it, to the context.
 * Why: a range reported by matcher can have an empty line at its edge, but body of a
 * snippet is always compared / saved without empty lines around (trimEmptyLines()) - with that line in the chunk
 * the snippet could never be "in sync" and the diff could never be resolved for good.
 *
 *   lines 450 - 457 where 457 is empty -> chunk = lines 450 - 456, line 457 is the first line of "below"
 */
function cutItem(content: string, item: MatchItem): Cut {
  const lines = splitLines(content);

  const empty = (line: number) => (lines[line - 1] ?? "x").trim() === "";

  let [start, end] = range(item);

  while (start < end && empty(start)) {
    start += 1;
  }

  while (end > start && empty(end)) {
    end -= 1;
  }

  return cutMd(content, start, end);
}

/**
 * Line (1-based) for the cursor of the editor after "insert" of a snippet: "head" is the new content of the md file
 * up to the end of the inserted snippet, "tail" the rest. One empty line under the snippet is skipped, so the next
 * "insert" (it puts a snippet above the line of the cursor) lands under this one, separated with that empty line.
 *
 *   snippet ends in line 20, line 21 empty -> 22
 *   snippet ends in line 20, line 21 is the last (empty) line of the file -> 21
 */
function lineAfter(head: string, tail: string): number {
  const line = splitLines(head).length + 1;

  const [first, ...rest] = splitLines(tail);

  return first !== undefined && first.trim() === "" && (rest.length > 0 || first.endsWith("\n")) ? line + 1 : line;
}

/**
 * Body of a snippet as it should stand in the place of the chunk of the md file: without empty lines around,
 * ending with a new line when the chunk ends with one. The center piece of the right side of the diff, and
 * what the chunk is compared with (===) to say "in sync".
 */
function inPlace(body: string, cut: Cut): string {
  return trimEmptyLines(body) + (cut.chunk.endsWith("\n") ? "\n" : "");
}

/**
 * Body of the snippet from the resolved text of the diff: the text without the context wrapped around it.
 * The context was edited in the diff (it is not at the edges anymore): the same number of lines is cut off.
 */
function bodyOf(text: string, cut: Cut): string {
  if (text.length >= cut.above.length + cut.below.length && text.startsWith(cut.above) && text.endsWith(cut.below)) {
    return trimEmptyLines(text.slice(cut.above.length, text.length - cut.below.length));
  }

  const lines = splitLines(text);

  return trimEmptyLines(
    lines.slice(splitLines(cut.above).length, lines.length - splitLines(cut.below).length).join("")
  );
}

// "insert": how long the page stays on the place of the cursor before the snippet is put there
const INSERT_DELAY_MS = 200;

export default function MdFileSnippets({
  md_file,
  reload,
  edited,
  getContent,
  onApply,
  stored,
  onSnippets,
  getLine,
  onShow,
  onReveal,
  onRemoveNow,
  noHighlight = false,
}: Props) {
  // delete mode of the project, see the top comment
  const deleting = onRemoveNow !== undefined;

  const [matched, setMatched] = useState<Matched | null>(null);

  // snippets picked in the popup "Add snippet" (SnippetPicker.tsx)
  const [added, setAdded] = useState<string[]>([]);

  // snippets removed with "remove" of a row: still shown, marked as removed, not saved
  const [removed, setRemoved] = useState<string[]>([]);

  const [pickerOpen, setPickerOpen] = useState(false);

  // button "highlight": what is marked in the editor now - path of the snippet, or "start-end" of lines which are
  // in no snippet. "" = nothing marked
  const [highlighted, setHighlighted] = useState("");

  // checkbox "insert now": "insert" of a row puts the snippet at the cursor of the editor without the diff modal
  const [insertNow, setInsertNow] = useState(() => localStorage.getItem(STORAGE_INSERT_NOW) === "1");

  // the checkbox is remembered: the same choice in every project / md file, also after reload
  useEffect(() => {
    localStorage.setItem(STORAGE_INSERT_NOW, insertNow ? "1" : "0");
  }, [insertNow]);

  // id of the checkbox "insert now" and of its tooltip
  const optionsId = useId();

  // one popconfirm for "remove" of all rows: the snippet it asks about
  const [removing, setRemoving] = useState<string | null>(null);

  const confirmId = useId();

  const confirm = useRef<HTMLDivElement | null>(null);

  // for the link to the tab "Snippets" in the footer of the box
  const { setParam: setTabParam } = useTabParams();

  const { setParams: setSearchParams } = useSearchParams();

  // match / loading of a snippet / saving of a snippet in progress
  const [busy, setBusy] = useState(false);

  const [error, setError] = useState<string | null>(null);

  const [diff, setDiff] = useState<Diff | null>(null);

  const [differences, setDifferences] = useState(0);

  // "Apply" with a changed body of the snippet, step 1: answer of the dry run - md files of projects which list the
  // snippet and what the save would do with them. Shown instead of the diff, waits for "Proceed"
  const [plan, setPlan] = useState<PropagateResponse | null>(null);

  // step 2: what the real save did with those md files. Shown (the diff is already applied and closed) until "Close"
  const [done, setDone] = useState<{ snippet: string; data: PropagateResponse } | null>(null);

  // position of the box: distance from the top and from the right edge of the screen (css variables)
  const [position, setPosition] = useState({ top: 80, right: 20 });

  // where the drag started, null: not dragging
  const drag = useRef<{ x: number; y: number; top: number; right: number } | null>(null);

  // number of the last match: answer of an older one is ignored
  const request = useRef(0);

  /**
   * Runs matcher against the content of the editor and keeps only matching snippets.
   * Returns the result (null on error / when a newer match was started).
   */
  async function match(): Promise<Matched | null> {
    const current = ++request.current;

    const content = getContent();

    setError(null);

    if (typeof content !== "string") {
      setError("editor is not ready");

      return null;
    }

    setBusy(true);

    let result: Matched | null = null;

    try {
      // empty editor (new md file, everything deleted): matcher refuses an empty md file - nothing can match anyway
      const [config, json] = await Promise.all([
        loadConfig(),
        content.trim() === ""
          ? { list: [] as MatchItem[] }
          : api<{ list: MatchItem[] }>("POST", "/matcher?sync=1", { content }),
      ]);

      const threshold = config.similarity_threshold_percentage;

      const list = json.list.filter((item) => item.similarity_start !== null && item.similarity >= threshold);

      /**
       * "in sync" is not taken from similarity (matcher ignores some whitespace): body of every matching snippet
       * is fetched and compared with === against the chunk of the md file it was found in (center piece of
       * cutMd()) - exactly the two texts the diff shows, so in sync = the diff has no differences.
       */
      await Promise.all(
        list.map(async (item) => {
          try {
            const snippet = await api<Snippet>("GET", `/snippet?file=${encodeURIComponent(item.snippet)}`);

            // fresh body for the tooltip of the row (getBody())
            bodies.current.set(item.snippet, snippet.body);

            const cut = cutItem(content, item);

            item.sync = cut.chunk === inPlace(snippet.body, cut);
          } catch (e) {
            item.sync = false;
          }
        })
      );

      // listed and not found in the md file: is there still such a snippet in the library?
      const absent = [...new Set([...stored, ...added])].filter(
        (snippet) => !list.some((item) => item.snippet === snippet)
      );

      const gone: string[] = [];

      if (!deleting) {
        await Promise.all(
          absent.map(async (snippet) => {
            try {
              const { body } = await api<Snippet>("GET", `/snippet?file=${encodeURIComponent(snippet)}`);

              bodies.current.set(snippet, body);
            } catch (e) {
              // 400: not even a path of a snippet. Any other error says nothing about the snippet
              if ([400, 404].includes((e as ApiError).status ?? 0)) {
                gone.push(snippet);
              }
            }
          })
        );
      }

      result = { of: reload, content, threshold, list, gone };
    } catch (e) {
      if (current === request.current) {
        setError((e as Error).message);
      }
    }

    if (current === request.current) {
      setMatched(result);

      setBusy(false);

      return result;
    }

    return null;
  }

  useEffect(() => {
    setMatched(null);
    closeDiff();

    if (reload) {
      match();
    }

    return () => {
      request.current += 1;
    };
  }, [reload]);

  /**
   * Back in the tab "Project" from another tab: nothing to do here - only the opened tab is mounted
   * (agents_md.entry.tsx), so the file is loaded and matched again (effect of "reload" above).
   */

  // the user typed in the editor: "in sync" of the rows has to follow, so match again when the typing stops
  useEffect(() => {
    if (reload && edited) {
      const timer = setTimeout(match, 700);

      return () => clearTimeout(timer);
    }
  }, [edited]);

  // file loaded / saved: the list starts again from what is in the json of the project
  useEffect(() => {
    setAdded([]);
    setRemoved([]);
  }, [stored]);

  const matching = matched?.list.map((item) => item.snippet) ?? [];

  // rows under the matching ones: on the list (or removed from it), but not found in the md file
  const extra = [...new Set([...stored, ...added, ...removed])].filter((snippet) => !matching.includes(snippet));

  // on the list as it would be saved now: from the json or added, not removed. Matching alone doesn't put it there
  const onList = (snippet: string) =>
    (stored.includes(snippet) || added.includes(snippet)) && !removed.includes(snippet);

  // first line of the match of a snippet in the md file, Infinity: not found there
  const firstLine = (snippet: string) =>
    matched?.list.find((item) => item.snippet === snippet)?.similarity_start ?? Infinity;

  /**
   * Order of "snippets" in the json has no meaning, so it is always saved in the order the snippets stand in the
   * md file (first line of the match). Not found in the md file: at the end. The same line / not found: by path.
   */
  const byLine = (a: string, b: string) => {
    const [lineA, lineB] = [firstLine(a), firstLine(b)];

    return lineA === lineB ? a.localeCompare(b) : lineA < lineB ? -1 : 1;
  };

  // what would be saved now: "stored" + added - removed. null: no match for the file of the editor yet
  const wanted =
    matched && matched.of === reload
      ? [...new Set([...stored, ...added])].filter((snippet) => onList(snippet)).sort(byLine)
      : null;

  useEffect(() => {
    if (wanted) {
      onSnippets(wanted);
    }
  }, [matched, reload, stored, added, removed]);

  // bodies for the tooltip of a row: snippet -> body. Matching ones are set by every match(), the rest on the first hover
  const bodies = useRef(new Map<string, string>());

  // body of a snippet for the tooltip of its row (prop getBody of <SnippetRows>)
  async function getBody(snippet: string): Promise<string> {
    const cached = bodies.current.get(snippet);

    if (cached !== undefined) {
      return cached;
    }

    const text = (await api<Snippet>("GET", `/snippet?file=${encodeURIComponent(snippet)}`)).body;

    bodies.current.set(snippet, text);

    return text;
  }

  // the state of one snippet on the list as <SnippetRows> needs it: listed? differs from the json?
  const listState = (snippet: string) => ({
    listed: onList(snippet),
    unsaved: onList(snippet) !== stored.includes(snippet),
  });

  /**
   * Rows of <SnippetRows>: everything it draws (states, overlap groups, map, status bar) is derived from them there.
   *   1. snippets found in the md file (matcher), with the lines of the match and "in sync" of match()
   *   2. snippets not found in the md file which are on the list ("not in md file": insert), or were on it in the
   *      json and are removed now ("removed": undo). Removed ones the json never had leave nothing to show.
   */
  const rows: SnippetRow[] = [
    ...(matched?.list ?? []).map((item) => ({
      snippet: item.snippet,
      ...listState(item.snippet),
      start: item.similarity_start,
      end: item.similarity_end,
      similarity: item.similarity,
      sync: item.sync === true,
      // not the same in md files of (other) projects which list it, ?sync=1 of /matcher
      not_in_sync: syncText(item),
    })),
    // delete mode: only what is still in the md file, the list itself stays as it is
    ...extra
      .filter((snippet) => !deleting && (onList(snippet) || stored.includes(snippet)))
      .map((snippet) => ({
        snippet,
        ...listState(snippet),
        start: null,
        end: null,
        similarity: null,
        sync: null,
        gone: matched?.gone.includes(snippet) ?? false,
      })),
  ];

  /**
   * "pick" / "swap" / "keep" of a row: the snippet goes on the list and every listed snippet overlapping it
   * (listedOver() of SnippetRows.tsx) goes off it, in one step - so the list never has two overlapping snippets
   * after a click. Snippets which don't overlap it are not touched (a and c of the chain a-b-c can be both in use).
   * Only the list changes, the md file in the editor stays as it is.
   */
  function choose(row: SnippetRow) {
    const out = listedOver(row, rows).map((other) => other.snippet);

    setAdded((added) => [...added.filter((path) => path !== row.snippet && !out.includes(path)), row.snippet]);

    setRemoved((removed) => [...removed.filter((path) => path !== row.snippet && !out.includes(path)), ...out]);
  }

  // button of a row of <SnippetRows> pressed. "button": the pressed element, the popconfirm of "remove" opens next to it
  function action(name: RowAction, row: SnippetRow, button: HTMLElement) {
    const item = matched?.list.find((other) => other.snippet === row.snippet);

    if (name === "add") {
      add(row.snippet);
    } else if (name === "pick" || name === "swap" || name === "keep") {
      choose(row);
    } else if (name === "diff" && item) {
      open(item);
    } else if (name === "insert") {
      insert(row.snippet);
    } else if (name === "remove" || name === "delete") {
      if (deleting) {
        // delete mode: no popconfirm, removed at once
        remove(row.snippet);
      } else {
        askRemove(row.snippet, button);
      }
    } else if (name === "undo") {
      undo(row.snippet);
    } else if (name === "highlight") {
      toggleHighlight(row.snippet, row.start, row.end);
    }
  }

  /**
   * "highlight" of a row: marks the lines of its match in the editor (onShow). The same row again: unmarks.
   * Also of the inert lines between the rows (lines which are in no snippet). "key": what is marked, see highlighted.
   * Only while the lines still index the content of the editor (it was not edited since the match) - otherwise
   * nothing is marked: wrong lines would be worse than none.
   */
  function toggleHighlight(key: string, start: number | null, end: number | null) {
    if (highlighted === key || start === null || end === null || matched?.content !== getContent()) {
      setHighlighted("");

      onShow(null);
    } else {
      setHighlighted(key);

      onShow([start, end]);
    }
  }

  /**
   * Pointer over "similarity >= N%": popup "Copy | Open link" of <link-popup> ("link-popup" skill) with the url of
   * config.json - the file the threshold comes from. "Open link" opens it in a new tab.
   *
   * The element is the one of the page (js/github.js -> js/mobileLinks/link-popup.js), taken from the DOM: importing
   * the module here would put a second copy of it in the bundle. show() reads attribute "target" of the element
   * when called, so it is set to "_blank" only for this call - other links of the page open as they did.
   */
  function showConfigLink(e: React.MouseEvent<HTMLElement>) {
    const popup = document.querySelector("link-popup") as any;

    if (typeof popup?.show !== "function") {
      return;
    }

    const target = popup.getAttribute("target");

    popup.setAttribute("target", "_blank");

    // "hover": the popup hides itself when the pointer leaves the text and the popup
    popup.show(new URL(CONFIG_URL, location.href).href, e.currentTarget.getBoundingClientRect(), e.clientX, "hover");

    if (target === null) {
      popup.removeAttribute("target");
    } else {
      popup.setAttribute("target", target);
    }
  }

  // "remove" of a row: the popconfirm is opened next to that button, nothing is removed yet
  function askRemove(snippet: string, button: HTMLElement) {
    setRemoving(snippet);

    (confirm.current as any)?.showPopover({ source: button });
  }

  // "undo" of a removed row: back on the list as it was. Text cut out of the editor stays cut (Cmd+Z in the editor)
  function undo(snippet: string) {
    setRemoved((removed) => removed.filter((row) => row !== snippet));
  }

  // "add" of the popup (not in the md file yet), and "add" of a row found in the md file but not listed
  function add(snippet: string) {
    setAdded((added) => [...added, snippet]);

    setRemoved((removed) => removed.filter((row) => row !== snippet));
  }

  /**
   * "Yes" of the popconfirm of "remove": the snippet is marked as removed, and when it is in the md file
   * its chunk is cut out of the content of the editor (in memory, saved later with "Save").
   */
  async function remove(snippet: string) {
    let current: Matched | null = matched;

    // the editor was edited since the match: line numbers are not valid anymore
    if (current === null || current.content !== getContent()) {
      current = await match();
    }

    if (current === null) {
      return;
    }

    const item = current.list.find((row) => row.snippet === snippet);

    // delete mode: the md file on the disk changes at once, the list doesn't change
    if (onRemoveNow) {
      if (item) {
        const { before, above, below, after } = cutItem(current.content, item);

        setBusy(true);

        if (await onRemoveNow(before + above + below + after)) {
          // the text is gone: mark of "highlight" would stay on lines of something else
          setHighlighted("");

          onShow(null);

          await match();
        }

        setBusy(false);
      }

      return;
    }

    setAdded((added) => added.filter((row) => row !== snippet));

    setRemoved((removed) => [...removed.filter((row) => row !== snippet), snippet]);

    if (item) {
      const cut = cutItem(current.content, item);

      onApply(cut.before + cut.above + cut.below + cut.after);

      // new content of the editor: new line numbers
      await match();
    }
  }

  // click on a row: both sides of the diff are prepared and the modal is opened
  async function open(item: MatchItem) {
    let current: Matched | null = matched;

    // the editor was edited since the match: line numbers are not valid anymore
    if (current === null || current.content !== getContent()) {
      current = await match();
    }

    const fresh = current?.list.find((row) => row.snippet === item.snippet);

    if (current && fresh) {
      setBusy(true);

      try {
        const snippet = await api<Snippet>("GET", `/snippet?file=${encodeURIComponent(fresh.snippet)}`);

        const cut = cutItem(current.content, fresh);

        setDifferences(0);

        setDiff({
          item: fresh,
          snippet,
          cut,
          left: cut.above + cut.chunk + cut.below,
          right: cut.above + inPlace(snippet.body, cut) + cut.below,
        });
      } catch (e) {
        setError((e as Error).message);
      }

      setBusy(false);
    } else if (current) {
      setError(`${item.snippet} doesn't match the content of the editor anymore`);
    }
  }

  /**
   * "insert" of a row "not in md file": the same diff modal as open(), but there is no chunk to compare with -
   * the body of the snippet is put above the line of the cursor of the editor (no cursor: at the end of the file).
   *   left  - 5 lines above that line + 5 lines from it down (the md file as it is)
   *   right - the same lines with the body of the snippet between them (separated with empty lines)
   * "Apply" is the regular apply(): resolved text replaces those lines in the editor, changed body saves the snippet.
   */
  async function insert(path: string) {
    const content = getContent();

    if (typeof content !== "string") {
      setError("editor is not ready");

      return;
    }

    /**
     * Checkbox "insert now" (the snippet goes straight to the editor): first show WHERE - the page is scrolled to
     * the cursor of the editor (the box "Matching snippets" stays on the screen while the editor can be scrolled
     * far away), and only 0.2 sec later the snippet is put there. Without it the text appeared somewhere out of
     * sight. Not with the diff modal: there the place is shown in the diff, nothing is scrolled and nothing waits.
     */
    if (insertNow) {
      onReveal?.();

      // buttons are locked already now: a second click during the wait must not insert the snippet twice
      setBusy(true);

      await new Promise((resolve) => setTimeout(resolve, INSERT_DELAY_MS));
    }

    const count = splitLines(content).length;

    /**
     * Cursor in the last line of the file which has text (file not ending with a new line): "above that line" would
     * put the snippet before the last line of the file. The user is at the very end: the snippet goes to the end.
     */
    const cursor = getLine() ?? Infinity;

    const line = Math.min(cursor >= count && !content.endsWith("\n") ? Infinity : cursor, count + 1);

    setBusy(true);
    setError(null);

    try {
      const snippet = await api<Snippet>("GET", `/snippet?file=${encodeURIComponent(path)}`);

      // end before start: empty chunk, "above" ends just before the line of the cursor
      const cut = cutMd(content, line, line - 1);

      // empty line between the snippet and a neighbour line with text
      const top = cut.above === "" || /(^|\n)[ \t]*\n$/.test(cut.above) ? "" : cut.above.endsWith("\n") ? "\n" : "\n\n";

      const bottom = cut.below === "" || /^[ \t]*(\n|$)/.test(cut.below) ? "" : "\n";

      // checkbox "insert now": no diff modal, the same text the right side of the diff would have goes to the editor
      if (insertNow) {
        const head = cut.before + cut.above + top + trimEmptyLines(snippet.body) + "\n";

        const tail = bottom + cut.below + cut.after;

        onApply(head + tail, lineAfter(head, tail));

        // new content of the editor: new line numbers
        await match();

        setBusy(false);

        return;
      }

      setDifferences(0);

      setDiff({
        item: {
          snippet: path,
          similarity: 0,
          similarity_start: line,
          similarity_end: line,
          description: snippet.meta.description,
        },
        snippet,
        cut,
        left: cut.above + cut.below,
        right: cut.above + top + trimEmptyLines(snippet.body) + "\n" + bottom + cut.below,
        insert: line,
      });
    } catch (e) {
      setError((e as Error).message);
    }

    setBusy(false);
  }

  const resolved = diff !== null && diff.left === diff.right;

  // what the diff modal shows: the diff, the list of the dry run, the list of the real save
  const step = done !== null ? "done" : plan !== null ? "plan" : "diff";

  // closes the diff modal in any of its steps (diff / list of the dry run / list of the real save)
  function closeDiff() {
    setDiff(null);
    setPlan(null);
    setDone(null);
  }

  // "Apply" of the diff modal (and "Proceed" under the list of the dry run), see point 4 of the top comment
  async function apply() {
    if (diff === null || diff.left !== diff.right) {
      return;
    }

    const { item, snippet, cut, left: text } = diff;

    const body = bodyOf(text, cut);

    const changed = body !== trimEmptyLines(snippet.body);

    setBusy(true);
    setError(null);

    try {
      if (changed) {
        // tags are not sent: kept. Snippet without description: PUT requires one, its path is used
        const request = {
          file: item.snippet,
          meta: { description: snippet.meta.description || item.snippet },
          body,
        };

        if (plan === null) {
          // step 1: dry run, nothing is written. Always shown and waits for "Proceed", also when no md file of any
          // project lists the snippet: a change of a snippet of the library is never saved without that step
          const dry = await api<PropagateResponse>("PUT", "/snippet", { ...request, propagate: "dryrun" });

          setPlan(dry);
          setBusy(false);

          return;
        }

        // step 2: snippet saved, md files updated, report written
        const saved = await api<PropagateResponse>("PUT", "/snippet", { ...request, propagate: true });

        setPlan(null);

        if (saved.md_files.length > 0 || saved.errors.length > 0) {
          setDone({ snippet: item.snippet, data: saved });
        }
      }

      if (diff.insert === undefined) {
        onApply(cut.before + text + cut.after);
      } else {
        // "insert": cursor under the inserted snippet. "below" (context under it) is the end of the resolved text
        const lines = splitLines(text);

        const split = Math.max(lines.length - splitLines(cut.below).length, 0);

        const head = cut.before + lines.slice(0, split).join("");

        const tail = lines.slice(split).join("") + cut.after;

        onApply(head + tail, lineAfter(head, tail));
      }

      setDiff(null);

      // new content of the editor (and maybe of the snippet): new line numbers
      await match();
    } catch (e) {
      setError((e as Error).message);

      setBusy(false);
    }
  }

  return (
    <>
      {/* Esc: not closed (onClose doesn't change anything) - the box lives as long as a file is in the editor */}
      <Modal
        open={Boolean(reload)}
        onClose={() => {}}
        backdrop={false}
        closeButton={false}
        width="690px"
        // "class", not className: react 18 sets className of a custom element as attribute "classname"
        {...{ class: "agents_md_snippets_box" }}
        style={{ "--box-top": `${position.top}px`, "--box-right": `${position.right}px` } as React.CSSProperties}
        data-testid="agents-md-md-file-snippets"
        header={
          <span
            className="agents_md_snippets_handle"
            aria-label="drag to move"
            data-testid="agents-md-md-file-snippets-handle"
            onPointerDown={(e) => {
              drag.current = { x: e.clientX, y: e.clientY, ...position };

              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              const start = drag.current;

              if (start) {
                setPosition({
                  top: Math.max(start.top + e.clientY - start.y, 0),
                  right: Math.max(start.right - (e.clientX - start.x), 0),
                });
              }
            }}
            onPointerUp={() => {
              drag.current = null;
            }}
          >
            ⠿ Matching snippets {matched && `(${matched.list.length})`}
          </span>
        }
        footer={
          <>
            {/*
              Tab "Snippets" with exactly the listed snippets (sub tab "list of paths"). Plain click: only the url
              params are changed (no reload, tabs stay mounted - not saved content of the editor survives).
              href: for "open in new tab" / copy link.
            */}
            {matched && matched.list.length > 0 && (
              <a
                href={snippetsListUrl(matched.list.map((item) => item.snippet))}
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey) {
                    e.preventDefault();

                    setSearchParams({ mode: "list", list: matched.list.map((item) => item.snippet).join(",") });

                    setTabParam("tab", "snippets");
                  }
                }}
                className="agents_md_snippets_link"
                data-testid="agents-md-md-file-snippets-link"
              >
                open these in "Snippets"
              </a>
            )}
            <button type="button" onClick={match} disabled={busy} data-testid="agents-md-md-file-snippets-refresh">
              {busy ? "..." : "Refresh"}
            </button>
          </>
        }
      >
        {error && diff === null && (
          <pre className="agents_md_error" data-testid="agents-md-md-file-snippets-error">
            {error}
          </pre>
        )}

        {/*
          Threshold of "matching" (config.json), on the right. Hover: popup "Copy | Open link" with the url of
          config.json (showConfigLink()). The legend is a part of <SnippetRows> below.
        */}
        {matched && (
          <div className="agents_md_snippets_legend">
            <span />
            <span
              className="agents_md_snippets_threshold"
              onMouseEnter={showConfigLink}
              data-testid="agents-md-md-file-snippets-threshold"
            >
              similarity &gt;= {matched.threshold}%
            </span>
          </div>
        )}

        {/*
          One popconfirm for "remove" of all rows, not used in delete mode ("popover-react-popconfirm" skill): opened next to the pressed
          button (showPopover({ source })), the snippet is in "removing". Click outside / Esc / "No" = no.
          Attributes lowercase in an object: react 18 types don't know them.
        */}
        <div
          ref={confirm}
          id={confirmId}
          data-popover
          className="left agents_md_snippets_popconfirm"
          data-testid="agents-md-md-file-snippets-remove-confirm"
          {...{ popover: "auto" }}
        >
          <p>
            Remove <b>{removing}</b>
            {removing !== null && onList(removing) && " from the list"}
            {removing !== null && onList(removing) && matching.includes(removing) && " and"}
            {removing !== null && matching.includes(removing) && " its text from the md file in the editor"}?
          </p>
          <button
            type="button"
            autoFocus
            data-testid="agents-md-md-file-snippets-remove-no"
            {...{ popovertarget: confirmId, popovertargetaction: "hide" }}
          >
            No
          </button>
          <button
            type="button"
            onClick={() => {
              confirm.current?.hidePopover();

              if (removing !== null) {
                remove(removing);
              }
            }}
            data-testid="agents-md-md-file-snippets-remove-yes"
          >
            Yes, remove
          </button>
        </div>

        {/*
          The list itself: <SnippetRows> (SnippetRows.tsx) - status of the whole list, legend, map of overlaps, rows.
          It only draws "rows" and reports what the user did, everything is done here:
            onAction - button of a row (action()): add / pick / swap / keep change the list, diff / insert open the
                       diff modal, remove asks in the popconfirm, undo puts a removed one back
            onAdd    - "+ add snippet": popup with the search of the library (SnippetPicker.tsx)
            addStart - checkbox "insert now" in the line of "+ add snippet", on the left
            getBody  - body of a snippet for the tooltip of its row
        */}
        {matched && (
          <SnippetRows
            rows={rows}
            lines={splitLines(matched.content).length}
            busy={busy}
            onAction={action}
            deleting={deleting}
            noHighlight={noHighlight}
            legend={!deleting}
            onAdd={deleting ? undefined : () => setPickerOpen(true)}
            getBody={getBody}
            // every matching snippet covers its lines, also a not listed / excluded one
            gaps={uncovered(
              matched.content,
              matched.list.map((item) => {
                const [start, end] = range(item);

                return { start, end };
              })
            )}
            onGap={({ start, end }) => toggleHighlight(`${start}-${end}`, start, end)}
            /*
              gcp-css checkboxes: flat .checkbox-wrapper, input first, label directly after it, one wrapper per
              checkbox (they stand side by side). Explanations: dark tooltips of the wrappers
              ("popover-react-tooltip" skill, popover.js: popovertarget + data-popover-hover), no "title".
            */
            addStart={deleting ? undefined : (
              <>
                <div
                  className="gcp-css checkbox-wrapper agents_md_snippets_option"
                  aria-describedby={`${optionsId}-insert-now-tip`}
                  {...{
                    popovertarget: `${optionsId}-insert-now-tip`,
                    popovertargetaction: "show",
                    "data-popover-hover": "",
                  }}
                >
                  <input
                    type="checkbox"
                    id={`${optionsId}-insert-now`}
                    checked={insertNow}
                    onChange={(e) => setInsertNow(e.target.checked)}
                    data-testid="agents-md-md-file-snippets-insert-now"
                  />
                  <label htmlFor={`${optionsId}-insert-now`}>insert now</label>
                </div>
                <span
                  id={`${optionsId}-insert-now-tip`}
                  data-popover
                  className="top agents_md_snippets_option_tip"
                  {...{ popover: "hint" }}
                >
                  Ticked: "insert" of a row puts the snippet at once above the line of the cursor of the editor (no
                  cursor: at the end of the file), without the diff. Not ticked: "insert" opens the diff first.
                </span>
              </>
            )}
          />
        )}
      </Modal>

      {/* opened after the box, so it is above it (top layer) */}
      <SnippetPicker open={pickerOpen} onClose={() => setPickerOpen(false)} listed={wanted ?? []} onAdd={add} />

      {/* opened after the box, so it is above it (top layer). Closing = nothing is changed */}
      <Modal
        open={diff !== null || done !== null}
        onClose={closeDiff}
        header={`Snippet: ${diff?.item.snippet ?? done?.snippet ?? ""}`}
        width="96vw"
        lightDismiss={false}
        animation="fade"
        {...{ class: "gcp-css" }}
        data-testid="agents-md-md-file-snippets-diff"
        footer={
          step === "done" ? (
            <button type="button" onClick={closeDiff} data-testid="agents-md-md-file-snippets-diff-close">
              Close
            </button>
          ) : step === "plan" ? (
            <>
              <button
                type="button"
                className="secondary"
                onClick={() => setPlan(null)}
                disabled={busy}
                data-testid="agents-md-md-file-snippets-diff-back"
              >
                Back to the diff
              </button>
              <button
                type="button"
                onClick={apply}
                disabled={busy}
                data-testid="agents-md-md-file-snippets-diff-proceed"
              >
                {busy
                  ? "Saving..."
                  : `Proceed: save snippet and update ${
                      plan?.md_files.filter((row) => row.result === "replaced").length ?? 0
                    } md file(s)`}
              </button>
            </>
          ) : (
            <>
              <span className="agents_md_snippets_diff_status" data-testid="agents-md-md-file-snippets-diff-status">
                {resolved ? "Resolved - both sides are the same" : `${differences} differences left`}
              </span>
              <button
                type="button"
                className="secondary"
                onClick={closeDiff}
                data-testid="agents-md-md-file-snippets-diff-cancel"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={apply}
                disabled={!resolved || busy}
                data-testid="agents-md-md-file-snippets-diff-apply"
              >
                {busy ? "Applying..." : "Apply"}
              </button>
            </>
          )
        }
      >
        {/*
          steps of the save of a changed snippet (CHANGE_SNIPPET_CONTENT.md): md files of projects which list it,
          shown instead of the diff. plan - what would happen (nothing written yet), done - what happened
        */}
        {step === "plan" && (
          <p data-testid="agents-md-md-file-snippets-diff-plan">
            The body of the snippet <b>{diff?.item.snippet}</b> was changed in the diff. Nothing is saved yet.{" "}
            {(plan?.md_files.length ?? 0) > 0
              ? 'These md files of projects list that snippet: "Proceed" saves the snippet and updates them, then the diff is applied to the editor.'
              : 'No md file of any project lists that snippet (a snippet added here counts after "Save" of this md file): "Proceed" saves only the snippet, then the diff is applied to the editor.'}
          </p>
        )}

        {step === "done" && (
          <p data-testid="agents-md-md-file-snippets-diff-done">
            Snippet saved, the diff is applied to the editor. What happened with md files of projects which list it:
          </p>
        )}

        {step !== "diff" && <SnippetPropagate data={(done?.data ?? plan) as PropagateResponse} />}

        {step === "diff" && (
          <p>
            Make both sides the same (arrows in the margins, typing), then "Apply". The first and the last 5 lines on
            both sides are the same lines of the md file - only context, to see where the snippet sits.
          </p>
        )}

        {/* what is on each side: two halves above the two halves of the diff */}
        {diff && step === "diff" && (
          <div className="agents_md_snippets_diff_sides">
            <div className="side_md" data-testid="agents-md-md-file-snippets-diff-left">
              <b>LEFT: md file - {md_file}</b>
              <span>
                {diff.insert === undefined
                  ? `lines ${range(diff.item).join(" - ")} of the editor, as they are now.`
                  : `the snippet is not in the md file: it goes above line ${diff.insert} of the editor (line of the cursor).`}{" "}
                After "Apply" this part of the md file is replaced in the editor (saved later with "Save").
              </span>
            </div>
            <div className="side_snippet" data-testid="agents-md-md-file-snippets-diff-right">
              <b>RIGHT: snippet - {diff.item.snippet}</b>
              <span>
                body of the snippet from the library, put in the place of those lines. Changed here: "Apply" saves the
                snippet file and updates md files of other projects which list it (their list is shown first).
              </span>
            </div>
          </div>
        )}

        {error && (diff !== null || done !== null) && (
          <pre className="agents_md_error" data-testid="agents-md-md-file-snippets-diff-error">
            {error}
          </pre>
        )}

        {/* MonacoDiff fills its parent: the parent has the height. Rendered only while a diff is opened */}
        <div className="agents_md_snippets_diff no-gcp-css" hidden={step !== "diff"}>
          {diff !== null && step === "diff" && (
            <MonacoDiff
              resolve
              language="markdown"
              original={diff.left}
              modified={diff.right}
              onChange={({ original, modified }) =>
                setDiff((diff) => (diff ? { ...diff, left: original, right: modified } : diff))
              }
              onChangesUpdate={({ changes }) => setDifferences(changes.length)}
            />
          )}
        </div>
      </Modal>
    </>
  );
}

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
 *     onShow={(range) => { ... }}                 // hover over a row: [first, last] line of its match, null on leave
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
 *                md_section_start - md_section_end, or similarity_start - similarity_end when those are null)
 *        right - the same 5 lines above + body of the snippet (GET /agents_md/snippet) + the same 5 lines below
 *      The user makes both sides the same.
 *   4. "Apply" (active when both sides are the same):
 *        - resolved text without the context differs from the body of the snippet: the snippet is saved at once
 *          (PUT /agents_md/snippet, description and tags kept)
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
 *          (getLine), the diff modal of point 3 opens with the body of the snippet put above that line (insert())
 *        - rows "not in md file" also: snippets from the json which matcher doesn't find in the md file anymore
 *      New "stored" (file loaded / saved): added and removed are forgotten.
 *   7. overlapping snippets (two versions of the same text, or a bigger and a smaller one over the same lines):
 *      matching snippets whose lines share at least one line are drawn as one group (overlapGroups()). Only one of
 *      two overlapping snippets can be on the list - the other one is "excluded": still shown, not counted by
 *      "in sync" (the same rule in ../matcher/src/projects.rs). Buttons with short labels + tooltips
 *      ("popover-react-tooltip" skill): "pick" / "swap" / "keep" - all three are choose(): the snippet goes on the list,
 *      listed ones overlapping it go off. Header of the group says: resolved / N need decision / conflict.
 *
 * Box: <Modal backdrop={false}> ("popover-react-non-modal-dialog" skill), diff: <Modal> + <MonacoDiff>
 * ("popover-react-modal-dialog" + "monaco-wc-react" skills). Copy of the project: lib/popover/PopoverModal.tsx.
 */
import React, { useEffect, useId, useRef, useState } from "react";

import SnippetPicker from "./SnippetPicker.tsx";

import { MonacoDiff } from "composite-monaco-diff/react";

import { Modal } from "../../../../../lib/popover/PopoverModal.tsx";

import { api, type Snippet } from "./api.ts";

import { CONFIG_URL, loadConfig } from "./config.ts";

import { snippetsListUrl, useSearchParams, useTabParams } from "./urlState.ts";

import { cutMd, splitLines, trimEmptyLines, type Cut } from "./cutMd.ts";

import "./MdFileSnippets.css";

// one element of "list" of POST /agents_md/matcher
type MatchItem = {
  snippet: string;
  similarity: number;
  similarity_start: number | null;
  similarity_end: number | null;
  md_section_start: number | null;
  md_section_end: number | null;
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
  // new content of the whole md file after a diff was applied
  onApply: (content: string) => void;
  // "snippets" of the md file as stored in the json of the project. New array = loaded / saved: start again from it
  stored: string[];
  // paths of snippets which would be saved now: stored + added - removed
  onSnippets: (snippets: string[]) => void;
  // line (1-based) of the cursor in the editor, undefined: not known - where "insert" puts a snippet
  getLine: () => number | undefined;
  // hover over a row: lines of the md file (1-based, inclusive) where the snippet was matched, null: nothing to show
  onShow: (range: [number, number] | null) => void;
};

// legend of the colours of rows: class of the colour (MdFileSnippets.css), label, text of the tooltip
const LEGEND = [
  {
    state: "listed",
    label: "listed",
    tip: `On the list: it is in "snippets": [] of this md file in the json of the project (after "Save"), and its text was found in the md file. This is the snippet the md file is kept in sync with.`,
  },
  {
    state: "not_listed",
    label: "not listed / needs decision",
    // new lines are kept (white-space: pre-line of .agents_md_snippets_tip)
    tip: `Found in the md file, not in "snippets": []. Decide:
• "add" (row on its own) / "pick" (row of an overlap group) - adds it to "snippets": [], the md file is kept in sync with this snippet
• "pick" / "swap" on a snippet overlapping it - that one wins, this one is ignored
• "remove" - cut its text out of the md file`,
  },
  {
    state: "excluded",
    label: "excluded / removed",
    tip: `NOT in "snippets": []. Excluded: found in the md file, but a listed snippet overlaps its lines, so it is ignored - not counted as out of sync ("swap" to use it instead). Removed: taken off the list with "remove", not saved yet.`,
  },
  {
    state: "missing",
    label: "not in md file / conflict",
    tip: `In "snippets": [], but something is wrong. Not in md file: its text is not found in the md file ("insert" it or "remove" it from the list). Conflict: another listed snippet overlaps its lines - "keep" one of them.`,
  },
];

// state of a row of the list, see the comment above the list in the JSX
type State = "listed" | "not_listed" | "excluded" | "conflict" | "missing" | "removed";

/**
 * Two matches overlap: their lines in the md file (the match itself, similarity_start - similarity_end, not the
 * section) share at least one line. The same rule as in ../matcher/src/projects.rs.
 */
function overlap(a: MatchItem, b: MatchItem): boolean {
  return (
    a.snippet !== b.snippet &&
    (a.similarity_start as number) <= (b.similarity_end as number) &&
    (b.similarity_start as number) <= (a.similarity_end as number)
  );
}

/**
 * Matching snippets split into overlap groups: snippets connected through overlaps land in one group, also when
 * not every one overlaps every other. Snippet which overlaps nothing: group of one.
 * Order of groups: as in the list. Inside a group: by the first line of the match.
 *
 *   a: lines 1-7, b: lines 5-11, c: lines 9-16, d: lines 30-40   ->   [[a, b, c], [d]]
 */
function overlapGroups(list: MatchItem[]): MatchItem[][] {
  const groups: MatchItem[][] = [];

  const seen = new Set<string>();

  for (const first of list) {
    if (seen.has(first.snippet)) {
      continue;
    }

    const group = [first];

    seen.add(first.snippet);

    // the group grows while it is walked: neighbours of neighbours are found too
    for (let i = 0; i < group.length; i += 1) {
      for (const other of list) {
        if (!seen.has(other.snippet) && overlap(group[i], other)) {
          seen.add(other.snippet);

          group.push(other);
        }
      }
    }

    groups.push(group.sort((a, b) => (a.similarity_start as number) - (b.similarity_start as number)));
  }

  return groups;
}

// range of lines of the md file shown in the diff: the chunk(s) of the match, or the match itself
function range(item: MatchItem): [number, number] {
  return [
    (item.md_section_start ?? item.similarity_start) as number,
    (item.md_section_end ?? item.similarity_end) as number,
  ];
}

/**
 * cutMd() for a match, with empty lines at the edges of the chunk moved out of it, to the context.
 * Why: a section reported by matcher can end with the empty line standing before the next heading, but body of a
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
}: Props) {
  const [matched, setMatched] = useState<Matched | null>(null);

  // snippets picked in the popup "Add snippet" (SnippetPicker.tsx)
  const [added, setAdded] = useState<string[]>([]);

  // snippets removed with "remove" of a row: still shown, marked as removed, not saved
  const [removed, setRemoved] = useState<string[]>([]);

  const [pickerOpen, setPickerOpen] = useState(false);

  // one popconfirm for "remove" of all rows: the snippet it asks about
  const [removing, setRemoving] = useState<string | null>(null);

  const confirmId = useId();

  const confirm = useRef<HTMLDivElement | null>(null);

  // for the link to the tab "Snippets" in the footer of the box
  const { params: tabParams, setParam: setTabParam } = useTabParams();

  const { setParams: setSearchParams } = useSearchParams();

  // match / loading of a snippet / saving of a snippet in progress
  const [busy, setBusy] = useState(false);

  const [error, setError] = useState<string | null>(null);

  const [diff, setDiff] = useState<Diff | null>(null);

  const [differences, setDifferences] = useState(0);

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
          : api<{ list: MatchItem[] }>("POST", "/matcher", { content }),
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

            // fresh body for the tooltip of the row (showBody())
            bodies.current.set(item.snippet, snippet.body);

            const cut = cutItem(content, item);

            item.sync = cut.chunk === inPlace(snippet.body, cut);
          } catch (e) {
            item.sync = false;
          }
        })
      );

      result = { of: reload, content, threshold, list };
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
    setDiff(null);

    if (reload) {
      match();
    }

    return () => {
      request.current += 1;
    };
  }, [reload]);

  /**
   * Back in the tab "Project" from another tab: tabs stay mounted, so nothing above runs - but the library could
   * have changed in the meantime (snippet created / edited / deleted in the tab "Snippets"). Match again.
   */
  useEffect(() => {
    if (reload && tabParams.tab === "project") {
      match();
    }
  }, [tabParams.tab]);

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

  // prefix of ids of the tooltips of the buttons "pick" / "swap" / "keep"
  const tipsId = useId();

  // row of an overlap group the pointer is over (path of its snippet): rows overlapping it are marked ("related")
  const [hover, setHover] = useState<string | null>(null);

  const hoverItem = hover === null ? undefined : matched?.list.find((item) => item.snippet === hover);

  // id of the one tooltip with the body of a snippet, shared by all rows
  const bodyTipId = `${tipsId}-body`;

  // bodies for that tooltip: snippet -> body. Matching ones are set by every match(), the rest on the first hover
  const bodies = useRef(new Map<string, string>());

  // what the tooltip shows: text null = still loading
  const [tip, setTip] = useState<{ file: string; text: string | null } | null>(null);

  /**
   * Pointer entered the left part of a row (name + numbers): put the whole text of that snippet into the tooltip.
   * Showing / hiding / placing is not done here: popover.js does it (popoverTarget + data-popover-hover),
   * the same way as in SearchTab.tsx.
   */
  async function showBody(file: string) {
    const cached = bodies.current.get(file);

    setTip({ file, text: cached ?? null });

    if (cached !== undefined) {
      return;
    }

    let text: string;

    try {
      text = (await api<Snippet>("GET", `/snippet?file=${encodeURIComponent(file)}`)).body;

      bodies.current.set(file, text);
    } catch (e) {
      text = (e as Error).message;
    }

    setTip((current) => (current?.file === file ? { file, text } : current));
  }

  // listed snippets found in the md file whose lines overlap the lines of this one
  const chosenOver = (item: MatchItem) =>
    (matched?.list ?? []).filter((other) => overlap(item, other) && onList(other.snippet));

  /**
   * State of a row, derived from: on the list? found in the md file? does a listed snippet overlap it?
   * Nothing about overlapping is stored - only "snippets" of the json.
   */
  function stateOf(entry: MatchItem | string): State {
    if (typeof entry === "string") {
      return removed.includes(entry) ? "removed" : "missing";
    }

    const over = chosenOver(entry).length > 0;

    if (onList(entry.snippet)) {
      return over ? "conflict" : "listed";
    }

    return over ? "excluded" : "not_listed";
  }

  // rows of the list: overlap groups of the matching snippets, then (each on its own) the ones not in the md file
  const blocks: (MatchItem | string)[][] = [...overlapGroups(matched?.list ?? []), ...extra.map((snippet) => [snippet])];

  /**
   * "pick" / "swap" / "keep" of a row of an overlap group: the snippet goes on the list and every listed snippet
   * overlapping it goes off it, in one step - so the list never has two overlapping snippets after a click.
   * Snippets which don't overlap it are not touched (a and c of the chain a-b-c can be both in use).
   * Only the list changes, the md file in the editor stays as it is.
   */
  function choose(item: MatchItem) {
    const out = chosenOver(item).map((other) => other.snippet);

    setAdded((added) => [...added.filter((row) => row !== item.snippet && !out.includes(row)), item.snippet]);

    setRemoved((removed) => [...removed.filter((row) => row !== item.snippet && !out.includes(row)), ...out]);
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

    const line = Math.min(getLine() ?? Infinity, splitLines(content).length + 1);

    setBusy(true);
    setError(null);

    try {
      const snippet = await api<Snippet>("GET", `/snippet?file=${encodeURIComponent(path)}`);

      // end before start: empty chunk, "above" ends just before the line of the cursor
      const cut = cutMd(content, line, line - 1);

      // empty line between the snippet and a neighbour line with text
      const top = cut.above === "" || /(^|\n)[ \t]*\n$/.test(cut.above) ? "" : cut.above.endsWith("\n") ? "\n" : "\n\n";

      const bottom = cut.below === "" || /^[ \t]*(\n|$)/.test(cut.below) ? "" : "\n";

      setDifferences(0);

      setDiff({
        item: {
          snippet: path,
          similarity: 0,
          similarity_start: line,
          similarity_end: line,
          md_section_start: null,
          md_section_end: null,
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

  // "Apply" of the diff modal, see point 4 of the top comment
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
        await api<Snippet>("PUT", "/snippet", {
          file: item.snippet,
          meta: { description: snippet.meta.description || item.snippet },
          body,
        });
      }

      onApply(cut.before + text + cut.after);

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
            title="drag to move"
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
            {/* popup with the search of the library, "add" there puts a snippet on this list */}
            <button type="button" onClick={() => setPickerOpen(true)} data-testid="agents-md-md-file-snippets-add">
              Add snippet
            </button>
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


        {/* legend: what the background colour of a row means (states of rows, see the comment above the list) */}
        {matched && (
          <div className="agents_md_snippets_legend">
            {/* one icon, hover / focus: one dark tooltip on the left with the whole legend ("popover-react-tooltip" skill) */}
            <span
              popoverTarget={`${tipsId}-legend`}
              data-popover-hover
              tabIndex={0}
              aria-describedby={`${tipsId}-legend`}
              data-testid="agents-md-md-file-snippets-legend"
            >
              ⓘ legend
            </span>
            <div
              id={`${tipsId}-legend`}
              data-popover
              className="left agents_md_snippets_tip"
              data-testid="agents-md-md-file-snippets-legend-tip"
              {...{ popover: "hint" }}
            >
              {/* every colour: small box + short label, the explanation under it */}
              {LEGEND.map(({ state, label, tip }) => (
                <section key={state} className={state}>
                  <b>
                    <i /> {label}
                  </b>
                  {tip}
                </section>
              ))}
              {/* in what order to go through the rows */}
              <hr />
              <section>
                {`How to read the list:
1. first find the "excluded" rows - skip them, they are ignored
2. then go to the rows with "≠ differs" - open "diff" and make both sides the same`}
              </section>
            </div>
            {/* the same row, on the right: threshold of "matching" (config.json) */}
            {/* hover: popup "Copy | Open link" with the url of config.json (showConfigLink()) */}
            <span
              className="agents_md_snippets_threshold"
              onMouseEnter={showConfigLink}
              data-testid="agents-md-md-file-snippets-threshold"
            >
              similarity &gt;= {matched.threshold}%
            </span>
          </div>
        )}

        {matched && matched.list.length === 0 && <p>no matching snippets</p>}

        {/*
          One tooltip for all rows ("popover-react-tooltip" skill): whole text of the hovered snippet, placed on the
          left of its row. Size: .agents_md_snippet_tip of SearchTab.css - at most half of the viewport wide.
        */}
        <div
          id={bodyTipId}
          data-popover
          className={`left agents_md_snippet_tip${tip?.text == null ? " loading" : ""}`}
          data-testid="agents-md-md-file-snippets-body-tip"
          {...{ popover: "hint" }}
        >
          <pre>{tip?.text == null ? "loading..." : tip.text}</pre>
        </div>

        {/*
          One popconfirm for "remove" of all rows ("popover-react-popconfirm" skill): opened next to the pressed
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
          Every row: state from two questions - on the list ("snippets" of the json + added - removed)? found in the
          md file? (UI.md "List of snippets of the md file"):
            listed     - green, on the list and in the md file          diff, remove
            not_listed - amber, in the md file, not on the list         add, diff, remove
            missing    - red,   on the list, not in the md file         insert, remove
            removed    - grey,  removed, not saved yet                  undo
          Matching snippets whose lines overlap are drawn together as an overlap group, there also:
            not_listed - amber, "needs decision"                        pick (overlapping listed ones go off the list)
            excluded   - grey,  not on the list, a listed one covers its lines: ignored by "in sync"    swap
            conflict   - red,   on the list, and another listed one covers its lines                    keep
          Rows found in the md file also say if the text is the same as the snippet (in sync / differs).
          "•": the state of the row on the list differs from the json on the disk - "Save" needed.
        */}
        <ul className="agents_md_snippets_list no-gcp-css">
          {blocks.map((block) => {
           // one row. "group": the overlap group the row is drawn in (undefined: a row on its own)
           const row = (entry: MatchItem | string, group?: MatchItem[]) => {
            const item = typeof entry === "string" ? null : entry;

            const snippet = typeof entry === "string" ? entry : entry.snippet;

            const listed = onList(snippet);

            const state = stateOf(entry);

            const gone = state === "removed";

            // listed snippets which cover lines of this one, for the labels and the tooltips
            const over = item ? chosenOver(item).map((other) => other.snippet) : [];

            const label = {
              listed: "listed",
              not_listed: group ? "needs decision" : "not listed",
              excluded: "excluded",
              conflict: "conflict",
              missing: "not in md file",
              removed: "removed",
            }[state];

            // short label on the button, the whole story in its tooltip ("popover-react-tooltip" skill)
            const picks: Record<string, { label: string; tip: string } | undefined> = {
              not_listed: {
                label: "pick",
                tip: `Put it on "snippets" of the md file (saved with "Save"). Snippets overlapping it become "excluded": still shown here, not counted as not listed.`,
              },
              excluded: {
                label: "swap",
                tip: `Use this one instead of: ${over.join(", ")}. They go off the list, this one goes on it (saved with "Save"). Nothing is changed in the md file.`,
              },
              conflict: {
                label: "keep",
                tip: `On the list together with: ${over.join(", ")} - they cover the same lines, only one can stay. Keep this one, take the other(s) off the list (saved with "Save").`,
              },
            };

            const pick = picks[state];

            const tipId = `${tipsId}-${snippet}`;

            // the pointer is over another row of the group, and that row overlaps this one
            const related = Boolean(item && hoverItem && overlap(item, hoverItem));

            // where the match sits inside the lines of the whole group, in percent - for the small bar of the row
            const from = Math.min(...(group ?? []).map((other) => other.similarity_start as number));

            const total = Math.max(...(group ?? []).map((other) => other.similarity_end as number)) - from + 1;

            // the list differs from the json on the disk for this snippet
            const unsaved = listed !== stored.includes(snippet);

            return (
              <li
                key={snippet}
                className={`${state}${related ? " related" : ""}`}
                data-related={related || undefined}
                // row of an overlap group: rows overlapping it (the ones it competes with) pop out while hovered
                onMouseEnter={group ? () => setHover(snippet) : undefined}
                onMouseLeave={group ? () => setHover(null) : undefined}
                data-state={state}
                data-sync={item ? item.sync === true : undefined}
                data-testid={`agents-md-md-file-snippets-row-${snippet}`}
              >
                {/* hover: the whole text of the snippet in the tooltip on the left of the row (showBody()) */}
                <div
                  popoverTarget={bodyTipId}
                  data-popover-hover
                  aria-describedby={bodyTipId}
                  onMouseEnter={() => {
                    showBody(snippet);

                    // lines of the match marked in the editor - only while they still index its content
                    onShow(
                      item && matched?.content === getContent()
                        ? [item.similarity_start as number, item.similarity_end as number]
                        : null
                    );
                  }}
                  onMouseLeave={() => onShow(null)}
                  data-testid={`agents-md-md-file-snippets-text-${snippet}`}
                >
                  <span>
                    {snippet}
                    {unsaved && (
                      <i className="unsaved" title="not saved yet - press Save">
                        {" "}
                        •
                      </i>
                    )}
                  </span>
                  <small>
                    <b>{label}</b>
                    {item && (
                      <>
                        {" · "}
                        {/* real comparison of the texts, not the similarity (see match()) */}
                        <em className={item.sync === true ? "sync_ok" : "sync_differs"}>
                          {item.sync === true ? "✓ in sync" : "≠ differs"}
                        </em>{" "}
                        {/* lines of the match itself: what overlapping and the mark in the editor use */}
                        · {item.similarity}% · lines {item.similarity_start}-{item.similarity_end}
                      </>
                    )}
                    {state === "excluded" && <> · overlaps {over.map((path) => path.split("/").pop()).join(", ")}</>}
                  </small>
                  {/* lines of the match on the scale of the group: bars of listed rows never share a column */}
                  {item && group && (
                    <span className="overlap_bar" title={`match: lines ${item.similarity_start}-${item.similarity_end}`}>
                      <i
                        style={{
                          left: `${(((item.similarity_start as number) - from) / total) * 100}%`,
                          width: `${(((item.similarity_end as number) - (item.similarity_start as number) + 1) / total) * 100}%`,
                        }}
                      />
                    </span>
                  )}
                </div>
                {/*
                  Row of an overlap group: the only way to put it on the list is choose() - whatever overlaps it goes off
                  the list in the same click, so two overlapping snippets can't be listed together.
                  Click only shows the tooltip (popovertargetaction), hover is done by popover.js (data-popover-hover).
                */}
                {item && pick && (group || state !== "not_listed") && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => choose(item)}
                      aria-describedby={tipId}
                      data-action={pick.label}
                      data-testid={`agents-md-md-file-snippets-use-${snippet}`}
                      {...{ popovertarget: tipId, popovertargetaction: "show", "data-popover-hover": "" }}
                    >
                      {pick.label}
                    </button>
                    <span id={tipId} data-popover className="left agents_md_snippets_tip" {...{ popover: "hint" }}>
                      {pick.tip}
                    </span>
                  </>
                )}
                {state === "not_listed" && !group && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => add(snippet)}
                    title={`put it on "snippets" of the md file (saved with "Save")`}
                    data-testid={`agents-md-md-file-snippets-add-to-list-${snippet}`}
                  >
                    add
                  </button>
                )}
                {/* small button on the right: opens the diff of this snippet */}
                {item && !gone && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => open(item)}
                    data-testid={`agents-md-md-file-snippets-item-${snippet}`}
                  >
                    diff
                  </button>
                )}
                {/* diff modal with the body of the snippet put at the line of the cursor of the editor */}
                {state === "missing" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => insert(snippet)}
                    title="put the cursor in the editor on the line the snippet should go above, then press (no cursor: end of the file)"
                    data-testid={`agents-md-md-file-snippets-insert-${snippet}`}
                  >
                    insert
                  </button>
                )}
                {!gone && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={(e) => askRemove(snippet, e.currentTarget)}
                    data-testid={`agents-md-md-file-snippets-remove-${snippet}`}
                  >
                    remove
                  </button>
                )}
                {gone && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => undo(snippet)}
                    title="back on the list as it was. Text cut out of the md file is not put back (Cmd+Z in the editor)"
                    data-testid={`agents-md-md-file-snippets-undo-${snippet}`}
                  >
                    undo
                  </button>
                )}
                {/* row of an overlap group: dot shown while a row of the group is hovered (MdFileSnippets.css) */}
                {group && <i className="overlap_dot" />}
              </li>
            );
           };

            if (block.length === 1) {
              return row(block[0]);
            }

            /**
             * Overlap group: matching snippets connected through shared lines (a-b, b-c: one group of three, also
             * when a and c share nothing). All of them stay visible - the choice can be changed any time.
             *   resolved - every row is listed or excluded by a listed one
             *   open     - some row "needs decision"
             *   conflict - two listed rows overlap (json edited by hand): "keep" of one of them fixes it
             */
            const group = block as MatchItem[];

            const states = group.map((item) => stateOf(item));

            const undecided = states.filter((state) => state === "not_listed").length;

            const conflict = states.filter((state) => state === "conflict").length;

            const status = conflict > 0 ? "conflict" : undecided > 0 ? "open" : "resolved";

            const inUse = group.filter((item, i) => states[i] === "listed").map((item) => item.snippet.split("/").pop());

            const sentence = {
              conflict: `conflict: ${conflict} listed snippets overlap - "keep" one`,
              open: `${undecided} of ${group.length} need${undecided === 1 ? "s" : ""} decision`,
              resolved: `resolved: ${inUse.join(" + ")} listed, ${group.length - inUse.length} excluded`,
            }[status];

            const first = Math.min(...group.map((item) => item.similarity_start as number));

            const last = Math.max(...group.map((item) => item.similarity_end as number));

            return (
              <li
                key={`group-${group[0].snippet}`}
                className="overlap_group"
                data-state={status}
                data-testid={`agents-md-md-file-snippets-group-${first}-${last}`}
              >
                <p>
                  overlapping, lines {first}-{last} · <b>{sentence}</b>
                </p>
                <ul>{group.map((item) => row(item, group))}</ul>
              </li>
            );
          })}
        </ul>
      </Modal>

      {/* opened after the box, so it is above it (top layer) */}
      <SnippetPicker open={pickerOpen} onClose={() => setPickerOpen(false)} listed={wanted ?? []} onAdd={add} />

      {/* opened after the box, so it is above it (top layer). Closing = nothing is changed */}
      <Modal
        open={diff !== null}
        onClose={() => setDiff(null)}
        header={`Snippet: ${diff?.item.snippet ?? ""}`}
        width="96vw"
        lightDismiss={false}
        animation="fade"
        {...{ class: "gcp-css" }}
        data-testid="agents-md-md-file-snippets-diff"
        footer={
          <>
            <span className="agents_md_snippets_diff_status" data-testid="agents-md-md-file-snippets-diff-status">
              {resolved ? "Resolved - both sides are the same" : `${differences} differences left`}
            </span>
            <button
              type="button"
              className="secondary"
              onClick={() => setDiff(null)}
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
        }
      >
        <p>
          Make both sides the same (arrows in the margins, typing), then "Apply". The first and the last 5 lines on both
          sides are the same lines of the md file - only context, to see where the snippet sits.
        </p>

        {/* what is on each side: two halves above the two halves of the diff */}
        {diff && (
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
                snippet file at once.
              </span>
            </div>
          </div>
        )}

        {error && diff !== null && (
          <pre className="agents_md_error" data-testid="agents-md-md-file-snippets-diff-error">
            {error}
          </pre>
        )}

        {/* MonacoDiff fills its parent: the parent has the height. Rendered only while a diff is opened */}
        <div className="agents_md_snippets_diff no-gcp-css">
          {diff !== null && (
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

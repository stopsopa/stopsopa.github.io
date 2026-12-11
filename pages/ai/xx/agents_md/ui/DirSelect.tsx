/**
 * Field "Dir" of the tab "Snippets" (SearchTab.tsx): directories to search in, chosen from suggestions.
 * Built with the npm package "composite-select" ("composite-select-react" skill) - headless: it only reports
 * what the user did, everything what happens then is in the handlers below.
 *
 * 1. typing in the field asks GET /agents_md/snippet/dirs?q=... (debounced) - directories of the library
 *    matching the phrase, the best first (order: ../matcher/MATCHER.md "Dirs"). Shown in the dropdown as returned.
 * 2. the search counts by segments of the path, not by whole paths (SearchTab.tsx sends "node_js/typescript/"
 *    as ["node_js", "typescript"]), so segments are what is selected here: one tag per segment, in the field
 *    and in the dropdown too (every suggested path is drawn as its segments, the picked ones marked)
 * 3. pick (click, or Enter for the highlighted = the first one): adds segments of that path which are not
 *    selected yet (no duplicates), typed text is cleared
 * 4. Backspace in the empty input removes the last segment, × removes one, the clear button all
 *
 * Fully controlled, no state of the selection here:
 *
 *   <DirSelect value={dir} onChange={(value) => setParam("dir", value)} />
 *
 *   value - selected segments separated with a space: "node_js typescript"
 *           (the same string which lives in the url, SearchTab.tsx splits it for the search.
 *           Paths are accepted too: "node_js/typescript/ css" is read as three segments)
 *
 * popover.css (placement of the dropdown) is loaded in agents_md.entry.tsx from /lib/popover.
 */
import React, { useEffect, useMemo, useRef, useState } from "react";

import { CompositeSelect } from "composite-select/composite-select/react";

import type { CompositeSelect as CompositeSelectElement } from "composite-select/composite-select/composite-select";

import type { Item } from "composite-select";

import debounce from "composite-select/composite-select/debounce";

import "composite-select/composition/selected-section/SelectedSectionManager.css";

import "composite-select/composition/options-section/OptionsSectionManager.css";

import { api } from "./api.ts";

type Props = {
  value: string;
  onChange: (value: string) => void;
};

/**
 * Items of the component need a numeric id, directories have only a path and segments only a name: every
 * text seen (path of an option, segment of a selected item) gets the next number, for the lifetime of the page.
 * Paths end with "/", segments have none inside, so they never collide.
 *
 *   idOf("css/") -> 1, idOf("node_js") -> 2, idOf("css/") -> 1      pathOf(2) -> "node_js"
 */
const ids = new Map<string, number>();

const paths = new Map<number, string>();

function idOf(path: string): number {
  let id = ids.get(path);

  if (id === undefined) {
    id = ids.size + 1;

    ids.set(path, id);

    paths.set(id, path);
  }

  return id;
}

const pathOf = (id: number | string) => paths.get(Number(id));

// default renderers of the component show labels as html
const escape = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));

const toItem = (path: string): Item => ({ id: idOf(path), label: escape(path) });

// distinct segments: "a/b/ c b" -> ["a", "b", "c"]
const split = (value: string) => [...new Set(value.split(/[\s,/]+/).filter((segment) => segment !== ""))];

export default function DirSelect({ value, onChange }: Props) {
  const element = useRef<CompositeSelectElement>(null);

  const mgr = () => element.current!.getManager()!;

  // typed in the field
  const [text, setText] = useState("");
  // what the server returned last
  const [found, setFound] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  // number of the last request: responses of older ones (still typing) are ignored
  const lastRequest = useRef(0);

  async function load(phrase: string) {
    const request = ++lastRequest.current;

    setBusy(true);

    try {
      const json = await api<{ list: string[] }>("GET", `/snippet/dirs?q=${encodeURIComponent(phrase)}`);

      if (request === lastRequest.current) {
        setFound(json.list);
      }
    } catch (e) {
      if (request === lastRequest.current) {
        setFound([]);
      }
    } finally {
      if (request === lastRequest.current) {
        setBusy(false);
      }
    }
  }

  // one request 250 ms after the last keystroke. load() uses only setters and refs, so the first one is good forever
  const search = useRef(debounce(load, 250)).current;

  // selected segments
  const picked = useMemo(() => split(value), [value]);

  // for the renderer of options below: it is set once, but has to see the current selection
  const pickedRef = useRef(picked);

  pickedRef.current = picked;

  const selected = useMemo(() => picked.map(toItem), [picked]);

  // marked in the list: paths which have nothing more to add (all their segments are selected).
  // New array with every change of the selection, so the list is drawn again (tags of segments follow it too)
  const options = useMemo(
    () =>
      found.map((path) => ({ ...toItem(path), selected: split(path).every((segment) => picked.includes(segment)) })),
    [found, picked]
  );

  // option = path drawn as tags of its segments ("node_js/typescript/" -> [node_js] [typescript]),
  // already selected segments marked. The rest of the option stays default.
  useEffect(() => {
    mgr().options.setRenderItem((item, defaultRender, search) => {
      const el = defaultRender(item, search) as HTMLElement;

      const label = el.querySelector("label");

      const path = pathOf(item.id);

      if (label && path !== undefined) {
        label.innerHTML = split(path)
          .map(
            (segment) =>
              `<span class="segment${pickedRef.current.includes(segment) ? " picked" : ""}">${escape(segment)}</span>`
          )
          .join("");
      }

      return el;
    });
  }, []);

  // while typing the first (the best) directory is highlighted: Enter picks it
  useEffect(() => {
    mgr().options.highlightAndScrollToElementOnTheList(text ? options[0]?.id ?? null : null);
  }, [text, options]);

  const set = (list: string[]) => onChange(list.join(" "));

  return (
    // no-gcp-css: the component has its own look of the input
    <div className="agents_md_dir_select no-gcp-css" data-testid="agents-md-search-dir">
      <CompositeSelect
        ref={element}
        style={{ display: "block" }}
        selected-label="Dir (segments of the path)"
        selected-selected={selected}
        selected-loading={busy}
        // the dropdown opens (the component does it): fresh list, the library might have changed
        selected-onFocus={() => load(text)}
        selected-onInputChange={({ originalEvent, key, value: typed }) => {
          if (originalEvent.type === "keydown" && key === "Enter") {
            return mgr().options.pickHighlighted(); // fires onItemPick
          }

          if (originalEvent.type === "keydown" && key === "Backspace") {
            return set(picked.slice(0, -1));
          }

          const phrase = typed.trim();

          setText(phrase);

          search(phrase);
        }}
        // the id is always a string here
        selected-onDelete={(id) => set(picked.filter((segment) => segment !== pathOf(id)))}
        selected-onClear={() => set([])}
        options-options={options}
        options-show-filter={false}
        options-show-footer={false}
        options-max-height="320px"
        options-onItemPick={(item) => {
          const path = pathOf(item.id);

          if (path === undefined) {
            return;
          }

          // segments of the path which are not selected yet. Removing: × of a tag in the field
          set([...new Set([...picked, ...split(path)])]);

          // the typed text is used up, back to the full list
          mgr().selected.setValue("", false);

          setText("");

          load("");
        }}
        container-position="bottom-left"
      />
    </div>
  );
}

/**
 * Field "snippet" of a row of the tab "Rows lab" (SnippetRowsLab.tsx): one path of a snippet, chosen from a list
 * of known ones or typed as a new one.
 *
 * Why not <input list> + <datalist> (what was here before): the browser shows the suggestions only while they
 * match what is already in the field, so with a name in it the list was practically never offered.
 *
 * Built with the npm package "composite-select" ("composite-select-react" skill: scenarios "single select" +
 * "creating new options") - headless: it only reports what the user did, the state lives in the parent.
 *   1. focus opens the list of known names, the current one is marked
 *   2. typing in the field filters the list. Typed text which is not a known name: an extra option "+ use ..."
 *   3. a pick (click, or Enter for the highlighted = first option) replaces the name and closes the list
 *   4. there is always exactly one name: no × and no clearing
 *
 *   <SnippetNameSelect
 *     value="node_js/tsx.md"
 *     names={["node_js/tsx.md", "css/nesting.md"]}     // known names, keep the same array between renders (useMemo)
 *     onChange={(snippet) => { ... }}                  // picked or created
 *     testid="agents-md-lab-snippet-0"
 *   />
 *
 *   // any single select of known values only (no "+ use ...", any characters), with its own label:
 *   // "copy from project" of the form of a project (ProjectEditor.tsx). value "" = nothing selected yet
 *   <SnippetNameSelect value={name} names={projects} onChange={...} allowCreate={false} label="project" testid="x" />
 *
 * Css of composite-select is imported here, popover.css (placement of the dropdown) in agents_md.entry.tsx.
 */
import React, { useEffect, useMemo, useRef, useState } from "react";

import { CompositeSelect } from "composite-select/composite-select/react";

import type { CompositeSelect as CompositeSelectElement } from "composite-select/composite-select/composite-select";

import type { Item } from "composite-select";

import "composite-select/composition/selected-section/SelectedSectionManager.css";

import "composite-select/composition/options-section/OptionsSectionManager.css";

// id of the extra option "+ use ..."
const CREATE = -1;

type Props = {
  value: string;
  names: string[];
  onChange: (snippet: string) => void;
  testid: string;
  // false: only names from the list can be picked (no "+ use ..."), typed text is not limited to characters of a path
  allowCreate?: boolean;
  // floating label of the field
  label?: string;
};

export default function SnippetNameSelect({
  value,
  names,
  onChange,
  testid,
  allowCreate = true,
  label = "snippet",
}: Props) {
  const element = useRef<CompositeSelectElement>(null);

  // CompositeManager: .selected .options .container. Empty during the first render - handlers and effects only
  const mgr = () => element.current?.getManager();

  // typed in the field: filter of the list, and the name of the option "+ use ..."
  const [text, setText] = useState("");

  // the one item of the field
  const selected = useMemo<Item[]>(() => (value ? [{ id: 0, label: value }] : []), [value]);

  const options = useMemo(() => {
    const found: Item[] = names
      .map((label, i) => ({ id: i + 1, label, selected: label === value }))
      .filter((item) => item.label.toLowerCase().includes(text.toLowerCase()));

    if (allowCreate && text && !names.includes(text)) {
      found.push({ id: CREATE, label: text });
    }

    return found;
  }, [names, value, text, allowCreate]);

  // while typing the first option is highlighted: Enter picks it
  useEffect(() => {
    mgr()?.options.highlightAndScrollToElementOnTheList(text ? (options[0]?.id ?? null) : null);
  }, [text, options]);

  // "+ use ..." looks different, the other options stay default
  useEffect(() => {
    mgr()?.options.setRenderItem((item, defaultRender, search) => {
      const el = defaultRender(item, search) as HTMLElement;

      if (item.id === CREATE) {
        el.querySelector("label")!.innerHTML = `+ use <strong>${item.label}</strong>`;
      }

      return el;
    });
  }, []);

  return (
    <div className="snippet" data-testid={testid}>
      <CompositeSelect
        ref={element}
        style={{ display: "block" }}
        selected-label={label}
        selected-selected={selected}
        // exactly one name, always: nothing to delete
        selected-show-delete={false}
        selected-onInputChange={({ originalEvent, key, value: typed }) => {
          if (originalEvent.type === "keydown") {
            // Enter: the highlighted option (fires onItemPick). Backspace in the empty input: nothing to remove
            if (key === "Enter") {
              mgr()?.options.pickHighlighted();
            }

            return;
          }

          // only what a path of a snippet can have. Also keeps html out of labels (default renderers show them as html)
          setText(typed.replace(allowCreate ? /[^A-Za-z0-9_\-./]/g : /[<>&"]/g, ""));
        }}
        options-options={options}
        options-show-filter={false}
        options-show-footer={false}
        options-max-height="260px"
        options-onItemPick={(item) => {
          onChange(item.label);

          // the typed text is used up
          mgr()?.selected.setValue("", false);

          setText("");

          mgr()?.container.hide();
        }}
        container-position="bottom"
      />
    </div>
  );
}

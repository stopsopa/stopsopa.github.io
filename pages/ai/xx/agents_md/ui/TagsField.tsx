/**
 * Field "Tags": tags chosen from the known ones or (optionally) created by typing. Used in the form of a snippet
 * (SnippetEditor.tsx, creating allowed) and in the filters of the search (SnippetFilters.tsx, only existing tags).
 * Built with the npm package "composite-select" ("composite-select-react" skill, scenario "tag input") - headless:
 * it only reports what the user did, everything what happens then is in the handlers below.
 *
 * 1. the dropdown lists all known tags (allTags + the ones created in this form), selected ones marked
 * 2. typing in the field filters the list. When the typed text is not a known tag an extra option
 *    "+ create <text>" is added at the end
 * 3. pick (click, or Enter for the highlighted = the first one): adds / removes the tag, "+ create" adds the new one.
 *    Typed text is cleared
 * 4. Backspace in the empty input removes the last tag, × removes one, the clear button all
 *
 * Fully controlled, no state of the selection here:
 *
 *   <TagsField value={tags} onChange={setTags} allTags={allTags} disabled={loading} />
 *
 *   // only existing tags can be selected (no "+ create"), own label and data-testid
 *   <TagsField value={tags} onChange={setTags} allTags={allTags} allowCreate={false} label="Tags" testid="x-tags" />
 *
 *   value       - selected tags: ["node", "typescript"]
 *   allowCreate - default true: typed text which is not a known tag can be added with "+ create"
 *   label       - floating label of the field
 *   testid      - data-testid of the wrapper, default "agents-md-editor-tags"
 *
 * New tag is normalised the same way for every source: trimmed, lowercase, without , < > & "
 *
 * popover.css (placement of the dropdown) is loaded in agents_md.entry.tsx from /lib/popover.
 */
import React, { useEffect, useMemo, useRef, useState } from "react";

import { CompositeSelect } from "composite-select/composite-select/react";

import type { CompositeSelect as CompositeSelectElement } from "composite-select/composite-select/composite-select";

import type { Item } from "composite-select";

import "composite-select/composition/selected-section/SelectedSectionManager.css";

import "composite-select/composition/options-section/OptionsSectionManager.css";

type Props = {
  // readonly: values coming from the url (useSearchParams) are readonly arrays
  value: readonly string[];
  onChange: (value: string[]) => void;
  // all known tags, to choose from
  allTags: string[];
  disabled?: boolean;
  // false: only tags from the list can be selected
  allowCreate?: boolean;
  label?: string;
  testid?: string;
};

// id of the extra option "+ create ..."
const CREATE = -1;

/**
 * Items of the component need a numeric id, tags are only text: every tag seen gets the next number,
 * for the lifetime of the page.
 *
 *   idOf("node") -> 1, idOf("css") -> 2, idOf("node") -> 1      tagOf(2) -> "css"
 */
const ids = new Map<string, number>();

const names = new Map<number, string>();

function idOf(tag: string): number {
  let id = ids.get(tag);

  if (id === undefined) {
    id = ids.size + 1;

    ids.set(tag, id);

    names.set(id, tag);
  }

  return id;
}

const tagOf = (id: number | string) => names.get(Number(id));

// default renderers of the component show labels as html
const escape = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));

const toItem = (tag: string): Item => ({ id: idOf(tag), label: escape(tag) });

export default function TagsField({
  value,
  onChange,
  allTags,
  disabled = false,
  allowCreate = true,
  label = "Tags (type to add a new one)",
  testid = "agents-md-editor-tags",
}: Props) {
  const element = useRef<CompositeSelectElement>(null);

  const mgr = () => element.current!.getManager()!;

  // typed in the field, normalised
  const [text, setText] = useState("");

  // known tags + the ones created here (selected, but not in the library yet)
  const known = useMemo(() => [...new Set([...allTags, ...value])], [allTags, value]);

  const selected = useMemo(() => value.map(toItem), [value]);

  const options = useMemo(() => {
    const found: Item[] = known
      // typed text is lowercase, a value doesn't have to be (paths of snippets in ProjectFilters.tsx)
      .filter((tag) => tag.toLowerCase().includes(text))
      .map((tag) => ({ ...toItem(tag), selected: value.includes(tag) }));

    if (allowCreate && text && !known.includes(text)) {
      // text has no html characters (removed while typing)
      found.push({ id: CREATE, label: text });
    }

    return found;
  }, [known, value, text, allowCreate]);

  // "+ create ..." looks different, the other options stay default
  useEffect(() => {
    mgr().options.setRenderItem((item, defaultRender, search) => {
      const el = defaultRender(item, search) as HTMLElement;

      if (item.id === CREATE) {
        const label = el.querySelector("label");

        if (label) {
          label.innerHTML = `+ create <strong>${item.label}</strong>`;
        }
      }

      return el;
    });
  }, []);

  // while typing the first option is highlighted: Enter picks it
  useEffect(() => {
    mgr().options.highlightAndScrollToElementOnTheList(text ? options[0]?.id ?? null : null);
  }, [text, options]);

  return (
    // no-gcp-css: the component has its own look of the input
    <div className="agents_md_tags_field no-gcp-css" data-testid={testid}>
      <CompositeSelect
        ref={element}
        style={{ display: "block" }}
        selected-label={label}
        selected-selected={selected}
        selected-disabled={disabled}
        selected-onInputChange={({ originalEvent, key, value: typed }) => {
          if (originalEvent.type === "keydown" && key === "Enter") {
            // Enter in a field of a form would submit the form of the snippet
            originalEvent.preventDefault();

            return mgr().options.pickHighlighted(); // fires onItemPick
          }

          if (originalEvent.type === "keydown" && key === "Backspace") {
            return onChange(value.slice(0, -1));
          }

          setText(
            typed
              .trim()
              .toLowerCase()
              .replace(/[<>&",]/g, "")
          );
        }}
        // the id is always a string here
        selected-onDelete={(id) => onChange(value.filter((tag) => tag !== tagOf(id)))}
        selected-onClear={() => onChange([])}
        options-options={options}
        options-show-filter={false}
        options-show-footer={false}
        options-max-height="260px"
        options-onItemPick={(item) => {
          // "+ create": the typed text becomes a tag, an ordinary one from now on
          const tag = item.id === CREATE ? text : tagOf(item.id);

          if (!tag) {
            return;
          }

          if (value.includes(tag)) {
            onChange(value.filter((t) => t !== tag));
          } else {
            onChange([...value, tag]);
          }

          // the typed text is used up, back to the full list
          mgr().selected.setValue("", false);

          setText("");
        }}
        container-position="bottom"
      />
    </div>
  );
}

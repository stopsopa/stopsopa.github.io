/**
 * Field "file" of a new snippet with suggestions: list of existing directories / files under the field,
 * matching what was typed so far (GET /agents_md/snippet/paths, see ../express/ENDPOINTS.md).
 *
 *   <FileField id="x" value={path} onChange={setPath} disabled={false} current={null} />          new snippet
 *   <FileField id="x" value={path} onChange={setPath} disabled={false} current="css/a.md" />    edited snippet:
 *       changing the value = moving the snippet, its own path is marked "current" in the list, not "exists"
 *
 * - typing or focusing the field loads suggestions for the current value and opens the list
 * - click (or arrows + Enter) on a directory: puts "dir/" into the field and lists that directory - keep going
 *   deeper or type a new name
 * - a file in the list is an existing snippet: shown to see which names are taken, choosing it fills the field
 *   (saving will be refused - the snippet already exists)
 *
 * The list: combobox of the "popover-react-combobox-list" skill - native popover anchored to the input
 * (popover.css, the copy of the project: pages/services/url/popover.css). The browser keeps open / closed
 * (click outside and Esc close it), React keeps the value and the items.
 * The field itself: gcp-css markup (input, label directly after it, helper).
 */
import React, { useEffect, useRef, useState } from "react";

import { api } from "./api.ts";

import "../../../../services/url/popover.css";

import "./FileField.css";

type Suggestion = {
  path: string;
  type: "dir" | "file";
};

type Props = {
  // id of the input, also prefix of ids of the list and the helper
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  // path of the edited snippet, null for a new one
  current: string | null;
};

export default function FileField({ id, value, onChange, disabled, current }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [items, setItems] = useState<Suggestion[]>([]);
  // item marked with arrow keys, -1 = none
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);

  // number of the last request: responses of older ones (still typing) are ignored
  const lastRequest = useRef(0);

  /**
   * Native listener, not onToggle prop: React 18 attaches "toggle" only to <details>, on a popover the prop
   * never fires (then "open" stayed false and arrow keys did nothing).
   */
  useEffect(() => {
    const element = list.current;

    const onToggle = (e: Event) => setOpen((e as ToggleEvent).newState === "open");

    element?.addEventListener("toggle", onToggle);

    return () => element?.removeEventListener("toggle", onToggle);
  }, []);

  // keeps the item marked with arrow keys visible in a long, scrolled list
  useEffect(() => {
    if (active !== -1) {
      document.getElementById(`${id}-option-${active}`)?.scrollIntoView({ block: "nearest" });
    }
  }, [active]);

  // loads suggestions for the text and shows the list (hides it when there is nothing to suggest)
  async function suggest(text: string) {
    const request = ++lastRequest.current;

    let found: Suggestion[] = [];
    try {
      const json = await api<{ list: Suggestion[] }>("GET", `/snippet/paths?q=${encodeURIComponent(text)}`);

      found = json.list;
    } catch {
      // not allowed character typed and so on: no suggestions, saving will show the real error
    }

    if (request === lastRequest.current) {
      setItems(found);
      setActive(-1);

      // true: show, false: hide. Safe when it is already in that state
      list.current?.togglePopover(found.length > 0);
    }
  }

  function pick(item: Suggestion) {
    onChange(item.path);

    input.current?.focus();

    if (item.type === "dir") {
      // directory chosen: show what is inside
      suggest(item.path);
    } else {
      // cancels suggestions requested by the focus above: their response would open the list again
      lastRequest.current += 1;

      list.current?.hidePopover();
    }
  }

  /**
   * Arrow down / up: walk through the list (from the last item back to the first), Enter: choose the marked item.
   * Arrow down with the list closed (after Esc) opens it again.
   */
  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    // asked straight from the browser: it owns open / closed, state "open" can be one render behind
    const isOpen = list.current?.matches(":popover-open") ?? false;

    if (!isOpen || items.length === 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();

        suggest(value);
      }

      return;
    }

    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();

      const step = e.key === "ArrowDown" ? 1 : -1;

      setActive((active + step + items.length) % items.length);
    } else if (e.key === "Enter" && active !== -1) {
      // without it Enter would submit the form
      e.preventDefault();

      pick(items[active]);
    }
  }

  return (
    <div className="input-wrapper agents_md_file_field">
      <input
        ref={input}
        type="text"
        id={id}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          suggest(e.target.value);
        }}
        onFocus={() => suggest(value)}
        onKeyDown={onKeyDown}
        placeholder="directory/another/file.md"
        disabled={disabled}
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={active === -1 ? undefined : `${id}-option-${active}`}
        aria-describedby={`${id}-helper`}
        data-testid="agents-md-editor-file"
      />
      <label htmlFor={id}>File *</label>
      <div className="helper-text" id={`${id}-helper`}>
        {current === null || value.trim() === current
          ? "path relative to the snippets directory, missing directories are created"
          : `snippet will be moved here from ${current}`}
      </div>

      {/* always rendered (togglePopover needs the element), in the top layer when open */}
      <ul
        ref={list}
        id={`${id}-list`}
        className="agents_md_file_list bottom-left no-gcp-css"
        popover="auto"
        data-popover
        role="listbox"
        data-testid="agents-md-editor-file-list"
      >
        {items.map((item, index) => (
          <li
            key={item.path}
            id={`${id}-option-${index}`}
            role="option"
            aria-selected={index === active}
            className={[item.type, index === active ? "active" : ""].join(" ")}
            // mousedown would move focus out of the input before click
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pick(item)}
            data-testid={`agents-md-editor-file-option-${item.path}`}
          >
            {item.path}
            {item.type === "file" && <span className="taken">{item.path === current ? "current" : "exists"}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

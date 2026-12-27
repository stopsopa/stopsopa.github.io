/**
 * Field "file" of the snippet form with suggestions: list of existing directories / files under the field,
 * matching what was typed so far (GET /agents_md/snippet/paths, see ../express/ENDPOINTS.md).
 *
 *   <FileField id="x" value={path} onChange={setPath} disabled={false} current={null} onConflict={setConflict} />
 *       new snippet (also a clone): value can't be a path of an existing snippet
 *   <FileField id="x" value={path} onChange={setPath} disabled={false} current="css/a.md" onConflict={setConflict} />
 *       edited snippet: its own path is fine (marked "current" in the list), changing the value = moving the
 *       snippet, so again it can't be a path of another existing snippet
 *
 * - anything can be typed: what is sent to the server is the NORMALISED path (normaliseFile() of normaliseFile.ts:
 *   segments trimmed, white characters -> "_", regional characters -> ascii, "/" on the edges dropped, ".md"
 *   added). It is shown live under the field ("will be saved as: ...") whenever it differs from what is typed,
 *   together with characters the server would refuse. The form sends normaliseFile(value), not the value.
 * - button "aA" on the right of the field flips the case of the typed text (flipCase()): everything lowercase ->
 *   file name uppercase (without ".md") -> everything lowercase -> ...
 * - every change of the value loads suggestions for it. The list is shown only after the user typed or focused
 *   the field (not for a value which just came from outside, like the prefilled path of a clone)
 * - conflict: the normalised value is a path of an existing snippet (other than "current"). The field goes into the error
 *   state (gcp-css: data-error on the wrapper + .error) and onConflict(true) is called - the form should not
 *   allow saving. The api refuses it anyway (409), this is only to say it before saving.
 * - click (or arrow down / up + Enter) on a directory: puts "dir/" into the field and lists that directory - keep
 *   going deeper or type a new name
 * - a file in the list is an existing snippet: shown to see which names are taken
 *
 * The list: combobox of the "popover-react-combobox-list" skill - native popover anchored to the input
 * (popover.css, the copy of the project: pages/services/url/popover.css). The browser keeps open / closed
 * (click outside and Esc close it), React keeps the value and the items.
 * The field itself: gcp-css markup (input, label directly after it, error, helper).
 */
import React, { useEffect, useRef, useState } from "react";

import { api } from "./api.ts";

import { flipCase, normaliseFile, normalisePrefix, notAllowed } from "./normaliseFile.ts";

import "../../../../services/url/popover.css";

import "./FileField.css";

type Suggestion = {
  path: string;
  type: "dir" | "file";
};

type Props = {
  // id of the input, also prefix of ids of the list, the error and the helper
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  // path of the edited snippet, null for a new one
  current: string | null;
  // called when the value starts / stops being a path of another existing snippet
  onConflict: (conflict: boolean) => void;
};

export default function FileField({ id, value, onChange, disabled, current, onConflict }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [items, setItems] = useState<Suggestion[]>([]);
  // item marked with arrow keys, -1 = none
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);
  // path which was found as an existing snippet (compared with the value: stale result never marks another value)
  const [taken, setTaken] = useState<string | null>(null);

  // number of the last request: responses of older ones (still typing) are ignored
  const lastRequest = useRef(0);

  // true after the user typed / focused the field: only then loaded suggestions open the list
  const wantOpen = useRef(false);

  // what will be sent to the server (the form does the same): the typed text normalised
  const path = normaliseFile(value);

  // characters of it the server refuses: named under the field while typing
  const refused = notAllowed(path);

  const conflict = path !== "" && path === taken && path !== current;

  // loads suggestions for the text, shows the list when the user is working with the field
  async function suggest(text: string) {
    const request = ++lastRequest.current;

    let found: Suggestion[] = [];
    try {
      // asked with the typed text in the form the paths of the library have (spaces -> "_" ...): the raw text
      // would find nothing, and an existing snippet with the same normalised path would not be noticed
      const json = await api<{ list: Suggestion[] }>(
        "GET",
        `/snippet/paths?q=${encodeURIComponent(normalisePrefix(text))}`
      );

      found = json.list;
    } catch {
      // not allowed character typed and so on: no suggestions, saving will show the real error
    }

    if (request === lastRequest.current) {
      setItems(found);
      setActive(-1);
      // suggestions are for what is typed so far (browsing directories), "taken" is about the path which will be sent
      setTaken(
        found.some((item) => item.type === "file" && item.path === normaliseFile(text)) ? normaliseFile(text) : null
      );

      // true: show, false: hide. Safe when it is already in that state
      list.current?.togglePopover(wantOpen.current && found.length > 0);
    }
  }

  // every value, also the one set from outside (form opened, snippet loaded, item chosen from the list)
  useEffect(() => {
    if (disabled) {
      return;
    }

    suggest(value);
  }, [value, disabled]);

  useEffect(() => {
    onConflict(conflict);
  }, [conflict]);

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

  function pick(item: Suggestion) {
    // directory chosen: the list stays to show what is inside. File: nothing more to suggest
    wantOpen.current = item.type === "dir";

    if (item.type === "file") {
      list.current?.hidePopover();
    }

    // new value -> effect above loads suggestions for it
    onChange(item.path);

    input.current?.focus();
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

        wantOpen.current = true;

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

  const moving = current !== null && path !== current;

  return (
    // the field and, on its right, the button which flips the case of the typed text
    <div className="agents_md_file_row">
      {/* gcp-css: data-error on the wrapper switches the error state on (red field, .error visible) */}
      <div className="input-wrapper agents_md_file_field" data-error={conflict ? "" : undefined}>
        <input
          ref={input}
          type="text"
          id={id}
          value={value}
          onChange={(e) => {
            wantOpen.current = true;

            onChange(e.target.value);
          }}
          onFocus={() => {
            wantOpen.current = true;

            suggest(value);
          }}
          onKeyDown={onKeyDown}
          placeholder="directory/another/file.md"
          disabled={disabled}
          autoComplete="off"
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={active === -1 ? undefined : `${id}-option-${active}`}
          aria-invalid={conflict ? true : undefined}
          aria-describedby={conflict ? `${id}-helper ${id}-error` : `${id}-helper`}
          data-testid="agents-md-editor-file"
        />
        <label htmlFor={id}>File *</label>
        <div className="error" id={`${id}-error`} data-testid="agents-md-editor-file-conflict">
          snippet with this path already exists - change the path, nothing will be overwritten
        </div>
        <div className="helper-text" id={`${id}-helper`}>
          {/* live: the path which will be sent, when it is not exactly what is typed */}
          {path !== "" && path !== value && (
            <span className="agents_md_file_normalised">
              will be saved as: <code data-testid="agents-md-editor-file-normalised">{path}</code>
              <br />
            </span>
          )}
          {refused.length > 0 && (
            <span className="invalid" data-testid="agents-md-editor-file-refused">
              not allowed characters: {refused.join(" ")} - only letters, digits, _ - . and / can be in a path
              <br />
            </span>
          )}
          {moving
            ? `snippet will be moved here from ${current}`
            : "path relative to the snippets directory, missing directories are created. Type anything: spaces, regional characters and a missing .md are fixed for you"}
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
      {/* flips the case of the typed text: all lowercase <-> file name uppercase (flipCase() of normaliseFile.ts) */}
      <button
        type="button"
        className="secondary agents_md_file_case"
        onClick={() => {
          onChange(flipCase(value));

          input.current?.focus();
        }}
        disabled={disabled || value.trim() === ""}
        aria-label="flip the case of the path: all lowercase / file name uppercase"
        data-testid="agents-md-editor-file-case"
      >
        aA
      </button>
    </div>
  );
}

/**
 * Editor under the table of the tab "Project" (ProjectTab.tsx), shown after a click on a link in the column "md file".
 * Whole md file in <ace-editor>, free to edit, buttons "Pull" and "Save" fixed in the right
 * bottom corner of the screen.
 *
 *   <MdFileEditor name="github.com:owner__repo.git" md_file="AGENTS.md" />
 *
 *   // optional: called after "Save" with the list of snippets written to the json of the project
 *   <MdFileEditor name="..." md_file="AGENTS.md" onSnippetsSaved={(snippets) => { ... }} />
 *
 *   // optional: told when the editor gets / loses not saved changes of the content
 *   <MdFileEditor name="..." md_file="AGENTS.md" onDirty={(dirty) => { ... }} />
 *
 *   // optional: delete mode of the project (ProjectDelete.tsx). The editor is read only, "button" stands in the place of
 *   // "Save", and "remove" of the box "Matching snippets" saves the md file at once with PUT ...?delete=true (the same
 *   // save sequence, also 409 + diff) - the list of snippets in the json is not touched. onChanged: the md file was
 *   // saved / pulled
 *   <MdFileEditor name="..." md_file="AGENTS.md" deleting={{ button: <button>Delete</button>, onChanged: () => { ... } }} />
 *
 * Endpoints (../express/ENDPOINTS.md "Md file of a project"):
 *   GET /agents_md/project/md_file?name=...&md_file=...   on every change of name / md_file, and "Pull"
 *   PUT /agents_md/project/md_file { name, md_file, content, md5 }   button "Save"
 *
 * Not saved changes are tracked ("dirty": content of the editor differs from what was loaded / saved last):
 *   - "Save" is active only then
 *   - "Pull" (loads the file from the disk again, content of the editor is replaced):
 *       1. always asks in a popconfirm ("popover-react-popconfirm" skill)
 *       2. dirty: asks once more in a modal - not saved changes would be lost
 *   - dirty: navigation is locked (beforeunload + Navigation API, see the effect below), padlock on "Save".
 *     Not for another md file of the same project: ProjectTab.tsx keeps one editor per opened md file mounted
 *
 * Save sequence (../express/ENDPOINTS.md "Save sequence" - follow it in every future way of saving a file):
 *   1. GET gives content + md5, the md5 is kept here (ref "version")
 *   2. "Save": PUT with the content and that md5
 *   3. 200: saved, md5 of the response is kept for the next save
 *   4. 409 + changed: file on the disk is not the version we loaded - NOT saved. Modal on the whole screen with
 *      <MonacoDiff resolve> ("monaco-wc-react" skill, npm package composite-monaco-diff): left = file on the disk
 *      ("content" of the 409), right = content of the editor. The user makes both sides the same (arrows, typing).
 *      Cancel: nothing, edits stay in the editor.
 *   5. both sides the same: "Save resolved" is active - PUT with that text and md5: "resolved" (RESOLVED below).
 *      The server doesn't check md5 then. That value is reserved for this one place: never send it from a save
 *      which didn't go through the diff.
 *
 * Snippets found in the file: floating box of MdFileSnippets.tsx (list of matching snippets, diff of each of them
 * against the part of the md file). It changes the content of the editor in memory (makes it dirty), saving stays here.
 * The list of that box (snippets can be added / removed there) is saved too: "snippets" of the same PUT, written by
 * the server to "snippets" of the md file in the json of the project, only when the md file itself is saved.
 * List different from the one in the json ("stored") = not saved, "Save" is active also without edits of the content.
 *
 * Two tabs (<Tabs> of pages/tabs/Tabs.tsx) above the editor: "edit" - the <ace-editor>, "preview" - content of the
 * editor rendered as markdown by <zero-md> (web component, loaded in index.html, the same as
 * pages/services/markdown/index.html). Both stay mounted. While "preview" is open, rows of the box "Matching snippets"
 * have no "highlight" buttons (noHighlight of MdFileSnippets.tsx): there is no visible editor to mark lines in.
 *
 * Editor: "ace-editor-web-component" skill, the component is loaded in index.html. It is not controlled by React:
 * content is assigned (element.value = ...) after load and read (element.value) on save.
 * Modal: <Modal> of the "popover-react-modal-dialog" skill, the copy of the project: lib/popover/PopoverModal.tsx
 * (stays mounted also when closed). Buttons: gcp-css ("gcp-css" skill).
 */
import React, { useEffect, useId, useRef, useState } from "react";

import { MonacoDiff, type MonacoDiffElement } from "composite-monaco-diff/react";

import { Modal } from "../../../../../lib/popover/PopoverModal.tsx";

import { api, type ApiError } from "./api.ts";

import { DEFAULT_SYNTAX, useEditorParams } from "./urlState.ts";

/**
 * Syntaxes of the editor to choose from: [mode of ACE (attribute "lang" of <ace-editor>), label in the dropdown].
 * The first one is the default (DEFAULT_SYNTAX of urlState.ts). To add another: any mode name from the modelist of ACE.
 */
const SYNTAXES: [string, string][] = [
  ["markdown", "md"],
  ["python", "python"],
  ["javascript", "javascript"],
  ["typescript", "typescript"],
  ["json", "json"],
  ["yaml", "yaml"],
  ["sh", "sh"],
  ["html", "html"],
  ["css", "css"],
  ["text", "text (no highlighting)"],
];

import MdFileSnippets from "./MdFileSnippets.tsx";

import { Tabs, Tab } from "../../../../tabs/Tabs.tsx";

import "./MdFileEditor.css";

// response of GET / PUT /agents_md/project/md_file
type MdFileResponse = {
  name: string;
  md_file: string;
  md_file_abs: string;
  // version of the file on the disk, sent back with PUT. null: the file doesn't exist yet (GET 404 + missing)
  md5: string | null;
  content: string;
  // "snippets" of the md file from the json of the project
  snippets: string[];
};

// the same snippets in any order = the same list
const listKey = (snippets: string[]) => [...snippets].sort().join("\n");

/**
 * Scrolls the PAGE (window only) so an element rendered inside of Ace (marker, cursor) is in the middle of the screen.
 *
 * Never element.scrollIntoView() for anything inside of Ace: it scrolls every scrollable ancestor, also the
 * "overflow: hidden" boxes of Ace (.ace_scroller, .ace_content). Ace doesn't know about such native scroll - the
 * text is drawn moved up, but a click is still counted from the not scrolled position: the cursor landed a few
 * lines above the place which was clicked. So: only window.scrollBy(), and native scroll of those boxes is put
 * back to 0 (it also repairs an editor which was moved before).
 */
function scrollPageTo(ace: any, element: HTMLElement, behavior: ScrollBehavior) {
  [ace.container, ...ace.container.querySelectorAll(".ace_scroller, .ace_content")].forEach((box: HTMLElement) => {
    if (box.scrollTop !== 0 || box.scrollLeft !== 0) {
      box.scrollTop = 0;

      box.scrollLeft = 0;
    }
  });

  const rect = element.getBoundingClientRect();

  window.scrollBy({ top: rect.top + rect.height / 2 - window.innerHeight / 2, behavior });
}

// <ace-editor> element: .value like in a textarea
type AceEditorElement = HTMLElement & { value: string };

/**
 * Value of "md5" of PUT reserved for saving the result of the diff resolved by the user: the server skips the check
 * of the file on the disk (../express/ENDPOINTS.md "Save sequence" point 5). Only saveResolved() sends it.
 */
const RESOLVED = "resolved";

// both sides of the diff shown after 409: they change while the user resolves it
type Conflict = {
  // file on the disk ("" when it was removed)
  disk: string;
  // content of the editor
  mine: string;
};

type Props = {
  // name of the project
  name: string;
  // one of md_files[].md_file of that project
  md_file: string;
  // "Save" wrote this list to "snippets" of the md file in the json of the project
  onSnippetsSaved?: (snippets: string[]) => void;
  // content of the editor became different from the file on the disk (true) / the same again (false)
  onDirty?: (dirty: boolean) => void;
  // delete mode of the project, see the top comment
  deleting?: { button: React.ReactNode; onChanged: () => void };
};

export default function MdFileEditor({ name, md_file, onSnippetsSaved, onDirty, deleting }: Props) {
  const editor = useRef<AceEditorElement | null>(null);

  // tab above the editor: 0 - "edit" (<ace-editor>), 1 - "preview" (<zero-md>)
  const [tab, setTab] = useState(0);

  // <zero-md> of the tab "preview"
  const preview = useRef<HTMLElement | null>(null);

  // text rendered in <zero-md> last time, null: nothing rendered yet
  const previewed = useRef<string | null>(null);

  /**
   * content of the editor -> <zero-md>, only while "preview" is open. After every render: content of the editor is
   * assigned in many places (load, save, pull, onApply ...) and each of them changes some state too. zero-md renders
   * again only when the text differs from the last one rendered.
   */
  useEffect(() => {
    const element = preview.current;

    if (tab !== 1 || !element) {
      return;
    }

    const content = editor.current?.value ?? "";

    if (content === previewed.current) {
      return;
    }

    previewed.current = content;

    element.innerHTML = "";

    if (content.trim()) {
      const script = document.createElement("script");

      script.type = "text/markdown";

      script.textContent = content;

      element.appendChild(script);
    }
  });

  // id of the Ace marker added by showLines(), null: nothing is marked
  const marker = useRef<number | null>(null);

  /**
   * Marks lines of the editor (1-based, inclusive) and scrolls the page to them when they are not on the screen.
   * null: the mark is removed. Used by MdFileSnippets.tsx (hover over a row: where matcher found that snippet).
   *
   *   showLines([12, 20]);
   *   showLines(null);
   *
   * Native Ace (getEditor()): marker of type "fullLine" in the session. The editor has no scrollbar of its own
   * (<ace-editor> is as high as its content), so the element of the marker is scrolled into view.
   */
  function showLines(range: [number, number] | null) {
    const ace = (editor.current as any)?.getEditor?.();

    if (!ace) {
      return;
    }

    if (marker.current !== null) {
      ace.session.removeMarker(marker.current);

      marker.current = null;
    }

    if (range === null) {
      return;
    }

    // css of the marker: once, in the root the editor is rendered in (document, or a shadow root)
    const root = ace.container.getRootNode() as Document | ShadowRoot;

    const parent = root instanceof Document ? root.head : root;

    if (!parent.querySelector("style[data-agents-md-match]")) {
      const style = document.createElement("style");

      style.setAttribute("data-agents-md-match", "");

      // z-index: above the background of the line with the cursor (.ace_active-line: 2, not transparent in this theme,
      // it hid the mark of that line - the whole mark when it has one line), below selected text (4, 5)
      style.textContent = `.ace_marker-layer .agents_md_md_file_match { position: absolute; z-index: 3; background: rgb(249 171 0 / 0.35); }`;

      parent.appendChild(style);
    }

    // any Range object of Ace (no access to its constructor here), pointed at the lines
    const lines = ace.selection.getRange();

    lines.start = { row: range[0] - 1, column: 0 };

    lines.end = { row: range[1] - 1, column: 1 };

    marker.current = ace.session.addMarker(lines, "agents_md_md_file_match", "fullLine");

    // the marker is drawn with the next render of Ace
    setTimeout(() => {
      const element = ace.container.querySelector(".agents_md_md_file_match") as HTMLElement | null;

      const top = element?.getBoundingClientRect().top;

      // scrolled only when its first line is not on the screen: no jumping while moving over rows of one place
      if (element && typeof top === "number" && (top < 0 || top > window.innerHeight - 80)) {
        scrollPageTo(ace, element, "smooth");
      }
    }, 60);
  }

  /**
   * Scrolls the page so the cursor of the editor is in the middle of the screen. Used by "insert" of
   * MdFileSnippets.tsx: the snippet goes above the line of the cursor, which can be far from what is on the screen.
   * At once (not animated): the snippet is inserted 0.2 sec later, the page has to be there by then.
   * The editor has no scrollbar of its own (<ace-editor> is as high as its content), so the element of the cursor
   * (.ace_cursor of Ace) is scrolled into view.
   */
  function revealCursor() {
    const ace = (editor.current as any)?.getEditor?.();

    const cursor = ace?.container.querySelector(".ace_cursor") as HTMLElement | null;

    if (cursor) {
      scrollPageTo(ace, cursor, "instant");
    }
  }

  const [file, setFile] = useState<MdFileResponse | null>(null);

  const [loading, setLoading] = useState(false);

  // the file is listed in the project but not on the disk yet: empty editor, the first "Save" creates it
  const [missing, setMissing] = useState(false);

  const [saving, setSaving] = useState(false);

  // content of the editor differs from "baseline" - there is something to save
  const [dirty, setDirty] = useState(false);

  // "snippets" of the md file as they are in the json of the project (from GET / the last PUT)
  const [stored, setStored] = useState<string[]>([]);

  // list of the box "Matching snippets" as it is now (MdFileSnippets.tsx), null: not known yet (no match yet)
  const [snippets, setSnippets] = useState<string[] | null>(null);

  // that list differs from the json of the project - something to save too
  const snippetsDirty = snippets !== null && listKey(snippets) !== listKey(stored);

  // anything to save: content of the md file or its list of snippets. "Save" sends both in one request
  const unsaved = dirty || snippetsDirty;

  // the parent marks md files with not saved changes (ProjectTab.tsx: this editor can be hidden)
  useEffect(() => {
    onDirty?.(dirty);
  }, [dirty]);

  // the user pressed "OK" in the confirm() of the lock of navigation: lock is off until the next edit
  const [forced, setForced] = useState(false);

  // navigation is locked (see the effect with "beforeunload"), padlock on "Save"
  const locked = dirty && !forced;

  // true from a successful save to the next edit
  const [saved, setSaved] = useState(false);

  const [error, setError] = useState<string | null>(null);

  // number of edits of the user in the editor: MdFileSnippets matches again after each (debounced there)
  const [edits, setEdits] = useState(0);

  // modal of "Pull" with not saved changes
  const [pullOpen, setPullOpen] = useState(false);

  // modal with the diff to resolve (after 409), null: no conflict
  const [conflict, setConflict] = useState<Conflict | null>(null);

  // number of differences left in the diff
  const [differences, setDifferences] = useState(0);

  // content as it was loaded / saved last: what "dirty" is compared with
  const baseline = useRef("");

  // md5 of the version of the file we work on (from GET or the last PUT), sent with the next PUT
  const version = useRef<string | null>(null);

  // number of the last GET: response of an older one (another file, "Pull" pressed again) is ignored
  const request = useRef(0);

  // popconfirm of the button "Pull"
  const pullId = useId();

  const pullConfirm = useRef<HTMLDivElement | null>(null);

  /**
   * Loads the file from the disk into the editor - content of the editor is replaced.
   * Called on every change of name / md_file and by "Pull" (after confirmations).
   */
  function load() {
    const current = ++request.current;

    setError(null);
    setSaved(false);
    setLoading(true);

    api<MdFileResponse>("GET", `/project/md_file?name=${encodeURIComponent(name)}&md_file=${encodeURIComponent(md_file)}`)
      .catch((e) => {
        const { status, json } = e as ApiError;

        /**
         * Listed in the project, but not on the disk yet (404 + missing): opened as a new empty file.
         * md5 null = "the file doesn't exist" of the save sequence - "Save" creates the file.
         */
        if (status === 404 && json?.missing) {
          return { ...json, md5: null, content: "" } as MdFileResponse;
        }

        throw e;
      })
      .then((json) => {
        if (current === request.current) {
          setFile(json);

          setMissing(json.md5 === null);

          // new array: MdFileSnippets starts its list again from it
          setStored(json.snippets ?? []);

          setSnippets(null);

          baseline.current = json.content;

          version.current = json.md5;

          setDirty(false);

          // assigning is safe also before the editor is initialised (it keeps the value)
          if (editor.current) {
            editor.current.value = json.content;
          }
        }
      })
      .catch((e) => {
        if (current === request.current) {
          setError((e as Error).message);
        }
      })
      .finally(() => {
        if (current === request.current) {
          setLoading(false);
        }
      });
  }

  useEffect(() => {
    setFile(null);
    setDirty(false);
    setSnippets(null);
    setMissing(false);

    load();

    return () => {
      // unmounted / another file: response on its way is ignored
      request.current += 1;
    };
  }, [name, md_file]);

  // "input" of <ace-editor>: fired only for edits of the user. Undoing all edits makes it not dirty again
  useEffect(() => {
    const element = editor.current;

    const onInput = () => {
      setEdits((edits) => edits + 1);

      setSaved(false);

      // new edit: navigation is locked again
      setForced(false);

      setDirty(element?.value !== baseline.current);
    };

    element?.addEventListener("input", onInput);

    return () => element?.removeEventListener("input", onInput);
  }, []);

  /**
   * Lock of navigation while the content of the editor is not saved ("dirty": typing, "Apply" of a diff, "insert" /
   * "remove" of the box "Matching snippets"). Unlocked by "Save" / "Pull" / undoing all edits.
   *   1. beforeunload: reload, closing the tab, link to another page - native "Leave site?" dialog of the browser
   *   2. Navigation API ("navigate" event): navigation inside this page (pushState of urlState.ts, back button) which
   *      changes the tab or the project (params t / project) - confirm(), "Cancel" stops it.
   *      Other params (syntax, filters ...) are free to change. Browser without the Navigation API: only point 1.
   *      Also the md file (param md) is free: ProjectTab.tsx keeps the editor of every opened md file mounted
   *      (hidden), so going to another md file of the project and back loses nothing.
   *      More editors with not saved changes: each asks about its own file, the first "Cancel" stops the rest.
   */
  useEffect(() => {
    if (!locked) {
      return;
    }

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();

      // older browsers need it to show the dialog
      e.returnValue = "";
    };

    const onNavigate = (e: any) => {
      // leaving the document is handled by beforeunload (no two dialogs)
      if (!e.cancelable || !e.destination?.sameDocument) {
        return;
      }

      // editor of another md file (ProjectTab.tsx keeps them mounted) already stopped this navigation
      if (e.defaultPrevented) {
        return;
      }

      // location is still the url before the navigation
      const from = new URL(location.href).searchParams;

      const to = new URL(e.destination.url).searchParams;

      // another md file of the same project (param md) is not leaving: ProjectTab.tsx keeps this editor mounted
      const leaving = ["t", "project", "delete"].some((key) => from.get(key) !== to.get(key));

      if (leaving) {
        if (confirm(`${md_file} has changes which are not saved. Leave anyway?`)) {
          // "OK": the user agreed to lose the changes. Unlocked at once (the request below takes a moment) ...
          setForced(true);

          /**
           * ... and the file is loaded from the disk again: this component can stay mounted while another tab is
           * shown, so without it the not saved content would be still here on the way back.
           */
          load();
        } else {
          e.preventDefault();
        }
      }
    };

    const navigation = (window as any).navigation;

    window.addEventListener("beforeunload", onBeforeUnload);

    navigation?.addEventListener("navigate", onNavigate);

    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);

      navigation?.removeEventListener("navigate", onNavigate);
    };
  }, [locked, md_file]);

  /**
   * One step of the save sequence (see the top comment): PUT of the content.
   *   save(editor.current.value, version.current)  - "Save": md5 of the version we loaded, the server checks it
   *   save(resolvedText, RESOLVED)                 - only saveResolved(): result of the diff, no check
   * Returns true when saved.
   */
  async function save(content: string, md5: string | null): Promise<boolean> {
    setSaving(true);
    setError(null);

    let ok = false;

    try {
      // snippets: list of the box "Matching snippets", saved to the json of the project by the same request
      // (only when the md file is written). null (not known yet): not sent, the json is not touched
      const json = await api<MdFileResponse>("PUT", `/project/md_file${deleting ? "?delete=true" : ""}`, {
        name,
        md_file,
        content,
        md5,
        // delete mode: the list in the json stays as it is
        snippets: deleting ? undefined : (snippets ?? undefined),
      });

      if (deleting) {
        // saved first, shown after: in this mode the editor always has what is on the disk
        if (editor.current) {
          editor.current.value = content;

          // assigning .value leaves the whole text selected. Second time in a timeout: the same reason as in onApply
          const unselect = () => (editor.current as any)?.getEditor?.()?.clearSelection();

          unselect();

          setTimeout(unselect, 0);
        }

        deleting.onChanged();
      } else if (snippets !== null) {
        setStored(json.snippets ?? snippets);

        // the parent shows the list too (column "snippets" of ProjectTab.tsx)
        onSnippetsSaved?.(json.snippets ?? snippets);
      }

      // a new file exists now
      setMissing(false);

      version.current = json.md5;

      baseline.current = content;

      // edits made while the request was on its way are still not saved
      setDirty(editor.current?.value !== content);

      setSaved(true);

      /*
       * The save changed the disk (md file, maybe created just now, and "snippets" of the json): the flags of the box
       * "Matching snippets" ("not the same in: ... md file doesn't exist" - /matcher?sync=1) were computed before
       * it. Counted as an edit, so MdFileSnippets matches again (debounced there) and the flags follow the disk.
       */
      setEdits((edits) => edits + 1);

      ok = true;
    } catch (e) {
      const { status, json, message } = e as ApiError;

      if (status === 409 && json?.changed) {
        // not saved: file on the disk is not the version we loaded. The user resolves the diff in the modal
        setDifferences(0);

        setConflict({ disk: json.content ?? "", mine: content });
      } else {
        setError(message);
      }
    }

    setSaving(false);

    return ok;
  }

  // button "Save"
  function saveEditor() {
    const content = editor.current?.value;

    // undefined: the web component is not loaded (see index.html)
    if (typeof content === "string") {
      save(content, version.current);
    } else {
      setError("editor is not ready");
    }
  }

  /**
   * "Save resolved" of the diff modal, active only when both sides are the same.
   * The only place allowed to send RESOLVED. The resolved text becomes the content of the editor.
   */
  async function saveResolved() {
    if (conflict === null || conflict.disk !== conflict.mine) {
      return;
    }

    const content = conflict.mine;

    if (await save(content, RESOLVED)) {
      // only after it is really saved: the resolved text replaces the content of the editor
      if (editor.current) {
        editor.current.value = content;
      }

      setDirty(false);

      setConflict(null);
    }
  }

  // "Yes" of the popconfirm of "Pull"
  function pull() {
    pullConfirm.current?.hidePopover();

    if (unsaved) {
      // second question: not saved changes would be lost
      setPullOpen(true);
    } else {
      load();

      deleting?.onChanged();
    }
  }

  const resolved = conflict !== null && conflict.disk === conflict.mine;

  const diff = useRef<MonacoDiffElement | null>(null);

  /**
   * Buttons "Previous difference" / "Next difference" above the diff: moves the cursor of the diff editor to that
   * difference and scrolls to it. goToDiff() is the method of the diff editor of Monaco itself (reached through
   * whenReady() of <MonacoDiff>), after the last difference it goes around to the first one.
   */
  async function goToDiff(target: "next" | "previous") {
    const ready = await diff.current?.whenReady();

    (ready?.editor as any)?.goToDiff?.(target);
  }

  /**
   * Syntax highlighting of the editor: only how the text is coloured. Kept in the url (urlState.ts,
   * "queryparams-react" skill): &syntax=python, the default (markdown) = no param in the url.
   */
  const { params: editorParams, setParam: setEditorParam } = useEditorParams();

  // url is user input: a mode which is not on the list -> default
  const syntax = SYNTAXES.some(([mode]) => mode === editorParams.syntax) ? editorParams.syntax : DEFAULT_SYNTAX;

  // null = back to the default: the key is removed from the url
  const setSyntax = (mode: string) => setEditorParam("syntax", mode === DEFAULT_SYNTAX ? null : mode);

  const syntaxId = useId();

  return (
    <div className="agents_md_md_file" data-testid="agents-md-md-file">
      {missing && (
        <p data-testid="agents-md-md-file-missing">
          {deleting ? (
            <>
              <b>{file?.md_file_abs}</b> doesn't exist on the disk - nothing to remove from it.
            </>
          ) : (
            <>
              New file: <b>{file?.md_file_abs}</b> doesn't exist on the disk yet - "Save" creates it (with its
              directory).
            </>
          )}
        </p>
      )}

      {error && (
        <pre className="agents_md_error" data-testid="agents-md-md-file-error">
          {error}
        </pre>
      )}

      {/* syntax of the editor below. gcp-css: control first, label directly after it */}
      <div className="input-wrapper syntax">
        <select
          id={`${syntaxId}-syntax`}
          value={syntax}
          onChange={(e) => setSyntax(e.target.value)}
          data-testid="agents-md-md-file-syntax"
        >
          {SYNTAXES.map(([mode, label]) => (
            <option key={mode} value={mode}>
              {label}
            </option>
          ))}
        </select>
        <label htmlFor={`${syntaxId}-syntax`}>syntax</label>
      </div>

      {/* both panels stay mounted (Tabs hides the inactive one with css): <ace-editor> keeps its content */}
      <Tabs index={tab} onChange={setTab}>
        <Tab label="edit" buttonProps={{ "data-testid": "agents-md-md-file-tab-edit" }}>
          {/* createElement: custom element, no need to teach typescript the tag. One element for all files */}
          {React.createElement("ace-editor", {
            ref: editor,
            // unique per md file: ProjectTab.tsx keeps more editors mounted, <ace-editor> refuses a repeated id
            id: `agents-md-md-file-editor-${md_file.replace(/[^A-Za-z0-9_-]/g, "_")}`,
            // can be changed at any time: the component follows the attribute
            lang: syntax,
            "min-height-lines": "20",
            // boolean attribute: undefined = not there
            readonly: deleting ? "" : undefined,
            "data-testid": "agents-md-md-file-editor",
          })}
        </Tab>
        <Tab label="preview" buttonProps={{ "data-testid": "agents-md-md-file-tab-preview" }}>
          {/* content assigned in the effect "content of the editor -> <zero-md>" */}
          {React.createElement("zero-md", {
            ref: preview,
            className: "agents_md_md_file_preview",
            "data-testid": "agents-md-md-file-preview",
          })}
        </Tab>
      </Tabs>

      {/* position: fixed, right bottom corner of the screen (MdFileEditor.css) */}
      <div className="agents_md_md_file_save gcp-css">
        {/* jumps to the very bottom of the page, no animation: the opposite of "Top" */}
        <button
          type="button"
          className="secondary"
          onClick={() => window.scrollTo(0, document.documentElement.scrollHeight)}
          data-testid="agents-md-md-file-down"
        >
          ↓ Down
        </button>

        {/* jumps to the top of the page, no animation: the editor is as high as the md file, the tabs are far up */}
        <button
          type="button"
          className="secondary"
          onClick={() => window.scrollTo(0, 0)}
          data-testid="agents-md-md-file-top"
        >
          ↑ Top
        </button>

        {/*
          "Pull": reloads the file from the disk, edits not saved are lost - so only after confirmation.
          Popconfirm: "popover-react-popconfirm" skill (popover.css is imported in agents_md.entry.tsx).
          Click outside / Esc / "No" = no. Attributes lowercase in an object: react 18 types don't know them.
        */}
        <button
          type="button"
          className="secondary"
          disabled={loading || saving}
          data-testid="agents-md-md-file-pull"
          {...{ popovertarget: pullId }}
        >
          Pull
        </button>

        <div
          ref={pullConfirm}
          id={pullId}
          data-popover
          className="top-right agents_md_popconfirm"
          data-testid="agents-md-md-file-pull-confirm"
          {...{ popover: "auto" }}
        >
          <p>Reload the file from the disk?</p>
          <button
            type="button"
            className="secondary"
            autoFocus
            data-testid="agents-md-md-file-pull-no"
            {...{ popovertarget: pullId, popovertargetaction: "hide" }}
          >
            No
          </button>
          <button type="button" onClick={pull} data-testid="agents-md-md-file-pull-yes">
            Yes, pull
          </button>
        </div>

        {/* delete mode: red "Delete" of the project instead of "Save" */}
        {deleting?.button}

        {/* active only when there is something to save */}
        {!deleting && (
        <button
          type="button"
          onClick={saveEditor}
          // missing: always active - also an empty file can be created
          disabled={file === null || loading || saving || !(unsaved || missing)}
          data-testid="agents-md-md-file-save"
          // padlock: navigation is locked until saved (see the effect with "beforeunload")
          data-locked={locked ? "true" : "false"}
        >
          {/* monochrome padlock, colour of the label of the button (currentColor) */}
          {locked && (
            <svg
              viewBox="0 0 24 24"
              width="14"
              height="14"
              fill="currentColor"
              aria-hidden="true"
              style={{ verticalAlign: "-2px", marginRight: "6px" }}
              data-testid="agents-md-md-file-save-padlock"
            >
              <path d="M18 8h-1V6A5 5 0 0 0 7 6v2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2zM9 6a3 3 0 0 1 6 0v2H9V6zm3 11a2 2 0 1 1 0-4 2 2 0 0 1 0 4z" />
            </svg>
          )}
          {saving ? "Saving..." : saved && !unsaved ? "Saved" : "Save"}
        </button>
        )}
      </div>

      {/*
        Floating box with snippets matching the content of the editor (MdFileSnippets.tsx). A diff of a snippet
        applied there changes the content of the editor only in memory: it is saved with "Save", the regular way.
      */}
      <MdFileSnippets
        md_file={md_file}
        reload={file}
        edited={edits}
        getContent={() => editor.current?.value}
        onApply={(content, line) => {
          if (editor.current) {
            editor.current.value = content;
          }

          /**
           * After "insert" of a snippet: cursor to the given line (1-based), so the next "insert" lands right
           * under the previous one. Assigning .value leaves the cursor in a place of no use.
           * Second time in a timeout: in case <ace-editor> moves the cursor after .value was assigned.
           */
          if (line !== undefined) {
            const place = () => {
              const ace = (editor.current as any)?.getEditor?.();

              if (ace) {
                // row is 0-based, clamped to the last line of the document
                ace.moveCursorTo(Math.min(line, ace.session.getLength()) - 1, 0);

                ace.clearSelection();
              }
            };

            place();

            setTimeout(place, 0);
          }

          // assigning .value doesn't fire "input"
          setSaved(false);

          setForced(false);

          setDirty(content !== baseline.current);
        }}
        stored={stored}
        // list changed (snippet added / removed / found by matcher): "Save" becomes active when it differs from the json
        onSnippets={setSnippets}
        // "insert" of a snippet: above the line of the cursor. getEditor(): native Ace, null until initialised
        getLine={() => {
          const ace = (editor.current as any)?.getEditor?.();

          return ace ? ace.getCursorPosition().row + 1 : undefined;
        }}
        // hover over a row of the box: lines of the match of that snippet marked in the editor
        onShow={showLines}
        // "insert" with "insert now": the page goes to the cursor of the editor first, the snippet is put there a moment later
        onReveal={revealCursor}
        // delete mode: the md file without the text of a snippet goes to the disk at once
        onRemoveNow={deleting ? (content) => save(content, version.current) : undefined}
        // tab "preview": the editor is hidden, nothing to mark lines in
        noHighlight={tab === 1}
      />

      {/* second question of "Pull": only with not saved changes */}
      <Modal
        open={pullOpen}
        onClose={() => setPullOpen(false)}
        header="Not saved changes"
        width="500px"
        animation="fade"
        className="gcp-css"
        data-testid="agents-md-md-file-question"
        footer={
          <>
            <button
              type="button"
              className="secondary"
              onClick={() => setPullOpen(false)}
              data-testid="agents-md-md-file-question-no"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                setPullOpen(false);

                load();
              }}
              data-testid="agents-md-md-file-question-yes"
            >
              Pull, lose my changes
            </button>
          </>
        }
      >
        <p>
          <b>{md_file}</b> has changes which are not saved. Pulling replaces the content of the editor with the file from
          the disk - those changes will be lost. Are you sure?
        </p>
      </Modal>

      {/*
        Save sequence, point 4: the file has changed on the disk (409). Whole screen, diff to resolve.
        Closing (Cancel, x, Esc) = not saved, edits stay in the editor.
      */}
      <Modal
        open={conflict !== null}
        onClose={() => setConflict(null)}
        header={`File has changed on the disk, not saved: ${md_file}`}
        width="96vw"
        lightDismiss={false}
        animation="fade"
        className="gcp-css"
        data-testid="agents-md-md-file-conflict"
        footer={
          <>
            <span className="agents_md_md_file_conflict_status" data-testid="agents-md-md-file-conflict-status">
              {resolved ? "Resolved - both sides are the same" : `${differences} differences left`}
            </span>
            <button
              type="button"
              className="secondary"
              onClick={() => setConflict(null)}
              data-testid="agents-md-md-file-conflict-cancel"
            >
              Cancel
            </button>
            {/* active only when the diff is resolved: the only button which saves with md5 "resolved" */}
            <button
              type="button"
              onClick={saveResolved}
              disabled={!resolved || saving}
              data-testid="agents-md-md-file-conflict-save"
            >
              {saving ? "Saving..." : "Save resolved"}
            </button>
          </>
        }
      >
        <p>
          Left: file on the disk now. Right: content of the editor. Make both sides the same (arrows in the margins copy
          a block to the other side, both sides can be typed in), then "Save resolved".
        </p>

        {/* jump between differences of the diff below */}
        <div className="agents_md_md_file_conflict_nav">
          <button
            type="button"
            onClick={() => goToDiff("previous")}
            disabled={differences === 0}
            data-testid="agents-md-md-file-conflict-previous"
          >
            ↑ Previous difference
          </button>
          <button
            type="button"
            onClick={() => goToDiff("next")}
            disabled={differences === 0}
            data-testid="agents-md-md-file-conflict-next"
          >
            ↓ Next difference
          </button>
        </div>

        {/* MonacoDiff fills its parent: the parent has the height. Rendered only while there is a conflict */}
        <div className="agents_md_md_file_conflict_diff no-gcp-css">
          {conflict !== null && (
            <MonacoDiff
              ref={diff}
              resolve
              language="markdown"
              original={conflict.disk}
              modified={conflict.mine}
              onChange={({ original, modified }) => setConflict({ disk: original, mine: modified })}
              onChangesUpdate={({ changes }) => setDifferences(changes.length)}
            />
          )}
        </div>
      </Modal>
    </div>
  );
}

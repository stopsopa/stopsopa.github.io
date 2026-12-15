/**
 * Modal with the form of a snippet (POST / PUT /agents_md/snippet, see ../express/ENDPOINTS.md). Three modes:
 *
 *   <SnippetEditor open={true} mode="new" file={null} ... />
 *       CREATE: empty form
 *   <SnippetEditor open={true} mode="clone" file="css/nesting.md" ... />
 *       CREATE: form filled with that snippet (loaded with GET), also its path - which is taken, so the field
 *       "file" starts in the error state and has to be changed before saving
 *   <SnippetEditor open={true} mode="edit" file="css/nesting.md" ... />
 *       EDIT: that snippet is changed. Changing "file" moves it there on save (PUT "new_file")
 *   <SnippetEditor open={false} ... />
 *       closed
 *
 * Creating can never overwrite an existing snippet, on two levels:
 *   - new / clone always send POST - the api only creates, existing path is refused (409). Only edit sends PUT.
 *   - before that: FileField.tsx marks a taken path as an error and "Create" is disabled
 * The mode is visible all the time: badge CREATE (green) / EDIT (orange) in the header and the label of the button
 * ("Create snippet" / "Check changes (dry run)" / "Check move and changes (dry run)" - the button of the edit
 * mode says that pressing it saves nothing yet, see the two steps of the save below).
 *
 * Modal: <Modal> of the "popover-react-modal-dialog" skill, the copy of the project: lib/popover/PopoverModal.tsx.
 * It has to stay mounted also when closed (do not render it conditionally), so the form is cleared / loaded
 * on every opening here.
 * Inputs and buttons: gcp-css ("gcp-css" skill, class "gcp-css" on the modal).
 *
 * Body: <ace-editor> ("ace-editor-web-component" skill, the component is loaded in index.html, markdown syntax),
 * as high as its content. It is not controlled by React: the state "body" is the truth - every change of it is
 * assigned to the element (element.value = body, a no-op when it is the same text, so the cursor stays while
 * typing), and every edit of the user ("input" of the element) goes back to the state.
 *
 * Long body: the scrollbar is in the editor, not in the modal. <ace-editor> normally grows with its content, so
 * a long snippet made the whole modal scroll (fields above and the buttons moved away). Here the editor is given
 * a limit (css max-height of its box) = the room the modal has left for it in the window, so the modal always fits
 * and the editor scrolls inside - see fitBody(). Counted again when the window, the form or the editor change size.
 *
 * File: FileField.tsx - input with the list of existing directories / files matching what was typed.
 * Anything can be typed there: the path which is sent is normaliseFile(path) (normaliseFile.ts) - spaces -> "_",
 * regional characters -> ascii, ".md" added ... - shown live under the field. Button "aA" flips the case.
 * Tags: TagsField.tsx - select ("composite-select-react" skill) with all known tags, typing a new one creates it.
 * Similarity (only edit): the body as it was loaded is kept (initialBody) and while the body is edited (debounce)
 * both are sent to POST /agents_md/matcher/compare - how much it changed by the algorithm which finds snippets
 * in md files. The score (0-100%) is shown on the left of the "Check changes (dry run)" button, next to it the acceptance
 * threshold of ../config.json ("similarity_threshold_percentage", config.ts - loaded on every opening):
 * "similarity 85% / min 77%". Below the threshold the badge is red: after the save the snippet would not be
 * "matching" md files which still have the old text.
 * Save of an edited snippet has two steps (../CHANGE_SNIPPET_CONTENT.md) - a changed body is also written to md
 * files of projects which list the snippet, and that has to be seen before it happens:
 *   1. "Check changes (dry run)" sends the DRY RUN (PUT with "propagate": "dryrun"): nothing is written.
 *      No md file is involved (body not changed, nobody lists the snippet): saved at once, as before.
 *      Otherwise the form is replaced with the list of md files and what would happen with each (SnippetPropagate.tsx)
 *   2. "Proceed" sends the real save (PUT with "propagate": true): snippet saved (and moved), md files updated.
 *      The same list comes back with what really happened + the path of the report. "Back to the form": nothing
 *      was saved, edits are still there.
 * new / clone: one step, nothing lists a snippet which doesn't exist yet.
 * onSaved() is called after successful save, onCancel() when the modal asks to close (Esc, x, Cancel).
 */
import React, { useEffect, useId, useRef, useState } from "react";

import { Modal } from "../../../../../lib/popover/PopoverModal.tsx";

import { api, type CompareResponse, type PropagateResponse, type Snippet } from "./api.ts";

import { loadConfig } from "./config.ts";

import FileField from "./FileField.tsx";

// the path which is sent: what is typed in the field "file", normalised (FileField.tsx shows it live)
import { normaliseFile } from "./normaliseFile.ts";

import { trimEmptyLines } from "./cutMd.ts";

/**
 * Body in the editor gets one empty line above and below (room to start typing before / after it, the text doesn't
 * stick to the edges of the editor). Only for viewing: every request (save, compare) gets the body without them -
 * trimEmptyLines() - so md files of projects and the snippet file never receive the padding (matcher trims empty
 * lines around a body anyway).
 */
const pad = (body: string) => `\n${body}\n`;

import SnippetPropagate from "./SnippetPropagate.tsx";

import TagsField from "./TagsField.tsx";

import "./SnippetEditor.css";

export type EditorMode = "new" | "clone" | "edit";

// <ace-editor> element: .value like in a textarea
type AceEditorElement = HTMLElement & { value: string };

// how long the body has to stay untouched before it is sent to /matcher/compare
const COMPARE_DEBOUNCE_MS = 400;

type Props = {
  open: boolean;
  mode: EditorMode;
  // edit: the edited snippet, clone: the snippet to copy from, new: null
  file: string | null;
  // all known tags, to choose from
  allTags: string[];
  onSaved: () => void;
  onCancel: () => void;
};

export default function SnippetEditor({ open, mode, file, allTags, onSaved, onCancel }: Props) {
  const [path, setPath] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [body, setBody] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // "file" is a path of another existing snippet (reported by FileField)
  const [conflict, setConflict] = useState(false);
  // save was attempted with an empty description: from then on the field shows the gcp-css error state while empty
  // (checked here instead of letting the api answer "'meta.description' is required")
  const [submitted, setSubmitted] = useState(false);

  // the form as it was opened / loaded (json of path, description, tags, body): to tell if something was edited
  const [initial, setInitial] = useState("");

  // edit: body of the snippet as it was loaded - "old" of /matcher/compare. null: not loaded (yet)
  const [initialBody, setInitialBody] = useState<string | null>(null);

  // how similar the edited body is to initialBody (0-100, matcher's algorithm). null: unknown (not edit, error)
  const [similarity, setSimilarity] = useState<number | null>(null);

  // "similarity_threshold_percentage" of ../config.json: similarity equal or higher = snippet matches an md file.
  // null: not loaded (yet) / broken config - only the similarity is shown then
  const [threshold, setThreshold] = useState<number | null>(null);

  // edit, step 1: answer of the dry run - what the save would do with md files. Shown instead of the form
  const [plan, setPlan] = useState<PropagateResponse | null>(null);

  // edit, step 2: answer of the real save - what was done. Shown instead of the form until the modal is closed
  const [result, setResult] = useState<PropagateResponse | null>(null);

  // <ace-editor> of the body
  const bodyEditor = useRef<AceEditorElement | null>(null);

  // prefix of ids: inputs (label "for") and the form (buttons in the footer of the modal point to it)
  const id = useId();

  const editing = mode === "edit" && file !== null;

  // gcp-css error state of the description field: only after the first attempt to save
  const descriptionMissing = description.trim() === "";
  const descriptionError = submitted && descriptionMissing;

  // not saved edits in the opened form: leaving (closing the modal, reload, closing the page) has to be confirmed
  const dirty =
    open && !loading && !saving && result === null && JSON.stringify([path, description, tags, body]) !== initial;

  /**
   * Lock of the page while the form has not saved edits:
   * reload, closing the browser tab, link to another page -> native "Leave site?" dialog of the browser.
   * Closing of the modal itself is guarded by close() below.
   */
  useEffect(() => {
    if (!dirty) {
      return;
    }

    function beforeunload(e: BeforeUnloadEvent) {
      e.preventDefault();

      // older browsers show the dialog only with returnValue set
      e.returnValue = "";
    }

    window.addEventListener("beforeunload", beforeunload);

    return () => window.removeEventListener("beforeunload", beforeunload);
  }, [dirty]);

  /**
   * The modal asks to close (Esc, x, "Cancel"). It is controlled, so not calling onCancel() is the refusal
   * ("popover-react-modal-dialog" skill "Open and close"): with not saved edits the user has to confirm first.
   */
  function close() {
    // already saved, the modal only shows what was done with md files: closing = the end of the save
    if (result !== null) {
      onSaved();

      return;
    }

    if (dirty && !window.confirm("Snippet has changes which are not saved. Close anyway?")) {
      return;
    }

    onCancel();
  }

  // every opening: fresh form, for edit / clone filled with the current state of that snippet
  useEffect(() => {
    if (!open) {
      return;
    }

    setPath(file ?? "");
    setInitial(JSON.stringify([file ?? "", "", [], ""]));
    setDescription("");
    setTags([]);
    setBody("");
    setError(null);
    setSubmitted(false);
    setSaving(false);
    setLoading(file !== null);
    setInitialBody(null);
    setSimilarity(null);
    setPlan(null);
    setResult(null);

    if (file === null) {
      return;
    }

    // closed or another snippet opened before the response came
    let ignore = false;

    api<Snippet>("GET", `/snippet?file=${encodeURIComponent(file)}`)
      .then((snippet) => {
        if (!ignore) {
          setDescription(snippet.meta.description ?? "");
          setTags(snippet.meta.tags);
          // padded only in the editor (pad()), initialBody stays the real body - "old" of /matcher/compare
          setBody(pad(snippet.body));
          // trimmed the same way as the edited body is before it is compared
          setInitialBody(trimEmptyLines(snippet.body));
          setInitial(JSON.stringify([file, snippet.meta.description ?? "", snippet.meta.tags, pad(snippet.body)]));
        }
      })
      .catch((e) => {
        if (!ignore) {
          setError((e as Error).message);
        }
      })
      .finally(() => {
        if (!ignore) {
          setLoading(false);
        }
      });

    return () => {
      ignore = true;
    };
  }, [open, mode, file]);

  /**
   * Edit: every change of the body (after COMPARE_DEBOUNCE_MS without typing) is scored against the loaded body
   * by matcher. Only the answer for the latest body is used. An error only hides the score - it is not needed
   * to save.
   */
  useEffect(() => {
    if (!open || !editing || initialBody === null) {
      return;
    }

    // back to the loaded body: no need to ask
    if (trimEmptyLines(body) === initialBody) {
      setSimilarity(100);
      return;
    }

    // body changed again (or the modal closed) before the response came
    let ignore = false;

    const handler = setTimeout(() => {
      api<CompareResponse>("POST", "/matcher/compare", { old: initialBody, new: trimEmptyLines(body) })
        .then((response) => {
          if (!ignore) {
            setSimilarity(response.similarity);
          }
        })
        .catch(() => {
          if (!ignore) {
            setSimilarity(null);
          }
        });
    }, COMPARE_DEBOUNCE_MS);

    return () => {
      ignore = true;

      clearTimeout(handler);
    };
  }, [open, editing, initialBody, body]);

  // edit: threshold of ../config.json with every opening - a change of the file works without reloading the page
  useEffect(() => {
    if (!open || !editing) {
      return;
    }

    // closed before the response came
    let ignore = false;

    setThreshold(null);

    loadConfig()
      .then((config) => {
        if (!ignore) {
          setThreshold(config.similarity_threshold_percentage);
        }
      })
      .catch(() => {});

    return () => {
      ignore = true;
    };
  }, [open, editing]);

  // what the badge of the similarity says: not changed / changed but still matching / changed too much
  let similarityState = "changed";

  if (similarity === 100) {
    similarityState = "same";
  } else if (similarity !== null && threshold !== null && similarity < threshold) {
    similarityState = "below";
  }

  /**
   * state "body" -> <ace-editor>: the form was cleared, a snippet was loaded ... Assigning is safe at any moment
   * (also before the component has initialized) and does nothing when the editor already has that text - which is
   * the case after every edit of the user, so the cursor is never moved by it.
   */
  useEffect(() => {
    if (bodyEditor.current) {
      bodyEditor.current.value = body;
    }
  }, [body]);

  // <ace-editor> -> state "body": "input" is fired only for edits of the user, not for values assigned above
  useEffect(() => {
    const element = bodyEditor.current;

    const onInput = () => setBody(element?.value ?? "");

    element?.addEventListener("input", onInput);

    return () => element?.removeEventListener("input", onInput);
  }, []);

  /**
   * The limit of the height of the editor of the body, so the modal never has to scroll (see the top comment).
   *
   *   room for the editor = what the modal can be at most (window - its margins)
   *                         - everything of the modal which is not the editor (header, footer, the other fields)
   *
   * "everything which is not the editor" = header + footer + (whole content of the scrolled part - the editor),
   * taken from the parts of <popover-modal> (lib/popover/modal.ts: .header, .body, .footer in its shadow root).
   * It doesn't depend on how high the editor is right now, so setting the limit doesn't change the next result.
   *
   * Given to the editor as css "max-height" of its box (.ace-container in the shadow root of <ace-editor>).
   * <ace-editor> itself sets "height" of that box to the height of the whole text after every change; max-height
   * caps it, Ace sees the smaller box and scrolls inside. Nothing of Ace is reconfigured.
   * (The first version used the option "maxLines" of Ace: then Ace resized that box too, the component and Ace
   * kept overwriting each other on every key press and the editor jumped to its top while typing.)
   */
  function fitBody() {
    const element = bodyEditor.current;

    const ace = (element as any)?.getEditor?.();

    const root = element?.closest("popover-modal")?.shadowRoot;

    const part = (selector: string) => root?.querySelector<HTMLElement>(selector) ?? null;

    const scrolled = part(".body");

    const container = element?.shadowRoot?.querySelector<HTMLElement>(".ace-container") ?? null;

    // not initialized yet / not displayed (modal closed, list of md files shown instead of the form)
    if (!element || !ace || !scrolled || !container || element.offsetHeight === 0) {
      return;
    }

    const rest =
      (part(".header")?.offsetHeight ?? 0) +
      (part(".footer")?.offsetHeight ?? 0) +
      (scrolled.scrollHeight - element.offsetHeight);

    // 2 * 24px: margins of the modal (--modal-margin), 4px: its borders and rounding of the heights above
    const room = window.innerHeight - 2 * 24 - 4 - rest;

    const lineHeight = ace.renderer.lineHeight || 16;

    // whole lines only, never under 6 of them (the minimal height of the editor, attribute min-height-lines)
    const limit = `${Math.max(6, Math.floor(room / lineHeight)) * lineHeight}px`;

    if (container.style.maxHeight !== limit) {
      container.style.maxHeight = limit;

      // Ace reads the new size of its box: from now on it scrolls inside when the text is higher
      ace.resize();
    }
  }

  // the limit follows everything which changes the room: the window, the form (errors, hints), the editor itself
  useEffect(() => {
    if (!open) {
      return;
    }

    const element = bodyEditor.current;

    const observer = new ResizeObserver(fitBody);

    if (element) {
      observer.observe(element);

      // the form around it
      if (element.closest("form")) {
        observer.observe(element.closest("form") as Element);
      }

      // the editor is built asynchronously (Ace is loaded on demand): the first count when it is there
      (element as any).ready?.then(fitBody);
    }

    window.addEventListener("resize", fitBody);

    return () => {
      observer.disconnect();

      window.removeEventListener("resize", fitBody);
    };
  }, [open, plan, result]);

  async function save() {
    setSubmitted(true);

    if (descriptionMissing) {
      document.getElementById(`${id}-description`)?.focus();

      return;
    }

    setSaving(true);
    setError(null);

    try {
      // without the padding of the editor (pad())
      const payload = { meta: { description, tags }, body: trimEmptyLines(body) };

      if (editing) {
        // "file" field changed = move: api refuses (409) when the new path is taken, nothing is changed then
        const request = { file, new_file: normaliseFile(path), ...payload };

        // step 1: dry run, nothing is written. md files involved: show them and wait for "Proceed"
        const dry = await api<PropagateResponse>("PUT", "/snippet", { ...request, propagate: "dryrun" });

        if (dry.md_files.length > 0) {
          setPlan(dry);
          setSaving(false);

          return;
        }

        // only the snippet (and its path in projects) changes: nothing to confirm
        await api<PropagateResponse>("PUT", "/snippet", { ...request, propagate: true });
      } else {
        // new and clone: POST only creates, it never overwrites an existing snippet (409)
        await api<Snippet>("POST", "/snippet", { file: normaliseFile(path), ...payload });
      }

      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  /**
   * Step 2, button "Proceed" under the list of the dry run: the real save. The snippet is saved (and moved),
   * md files are updated, the report is written. The answer (what really happened) replaces the list of the dry run.
   */
  async function proceed() {
    setSaving(true);
    setError(null);

    try {
      const done = await api<PropagateResponse>("PUT", "/snippet", {
        file,
        new_file: normaliseFile(path),
        meta: { description, tags },
        body: trimEmptyLines(body),
        propagate: true,
      });

      setPlan(null);
      setSaving(false);

      if (done.md_files.length > 0 || done.errors.length > 0) {
        setResult(done);
      } else {
        onSaved();
      }
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  // which screen of the modal: the form, the list of the dry run, the list of what was done
  const step = result !== null ? "result" : plan !== null ? "plan" : "form";

  // what the modal is doing right now, shown in the header
  const title = {
    new: "New snippet",
    clone: `New snippet, copy of ${file}`,
    edit: `${file}`,
  }[mode];

  const moving = editing && normaliseFile(path) !== file;

  // edit: the first press only checks (dry run), nothing is saved by it - the label has to say so
  const saveLabel = editing
    ? moving
      ? "Check move and changes (dry run)"
      : "Check changes (dry run)"
    : "Create snippet";

  // while the request of that button is on its way
  const savingLabel = editing ? "Checking..." : "Saving...";

  return (
    <Modal
      open={open}
      onClose={close}
      header={
        <>
          <span className={`agents_md_mode ${editing ? "edit" : "create"}`} data-testid="agents-md-editor-mode">
            {editing ? "edit" : "create"}
          </span>
          {title}
        </>
      }
      // half wider than the 800px it used to have: the body is edited in <ace-editor>, lines of a snippet are long.
      // The modal itself never gets wider than the window (max-width of lib/popover/modal.ts)
      width="1200px"
      animation="fade"
      className="gcp-css"
      data-testid="agents-md-editor"
      footer={
        step === "result" ? (
          <button type="button" onClick={close} data-testid="agents-md-editor-done">
            Close
          </button>
        ) : step === "plan" ? (
          <>
            {/* nothing was saved: back to the form, edits are still there */}
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setPlan(null);
                setError(null);
              }}
              disabled={saving}
              data-testid="agents-md-editor-back"
            >
              Back to the form
            </button>
            <button type="button" onClick={proceed} disabled={saving} data-testid="agents-md-editor-proceed">
              {saving
                ? "Saving..."
                : `Proceed: save and update ${
                    plan?.md_files.filter((row) => row.result === "replaced").length ?? 0
                  } md file(s)`}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="secondary" onClick={close} data-testid="agents-md-editor-cancel">
              Cancel
            </button>
            {/* edit: how similar the body is to the loaded one (matcher's algorithm), 100% = not changed */}
            {editing && similarity !== null && (
              <span
                className={`agents_md_editor_similarity ${similarityState}`}
                data-testid="agents-md-editor-similarity"
              >
                similarity {similarity}%
                {/* acceptance threshold of ../config.json: below it the snippet doesn't match an md file */}
                {threshold !== null && (
                  <span className="threshold" data-testid="agents-md-editor-similarity-threshold">
                    {" "}
                    / min {threshold}%
                  </span>
                )}
              </span>
            )}
            {/* submits the form in the body of the modal */}
            <button
              type="submit"
              form={`${id}-form`}
              disabled={loading || saving || conflict}
              data-testid="agents-md-editor-save"
            >
              {saving ? savingLabel : saveLabel}
            </button>
          </>
        )
      }
    >
      {/* steps 1 and 2 of the save of an edited snippet: md files of projects, shown instead of the form */}
      {step !== "form" && (
        <>
          <SnippetPropagate data={(result ?? plan) as PropagateResponse} />
          {error && (
            <pre className="agents_md_error" data-testid="agents-md-editor-error">
              {error}
            </pre>
          )}
        </>
      )}
      {/* hidden (not removed) while the list of md files is shown: values of the fields stay as they are */}
      <form
        id={`${id}-form`}
        className="agents_md_editor"
        hidden={step !== "form"}
        onSubmit={(e) => {
          e.preventDefault();

          // Enter in a field submits also with the button disabled
          if (!conflict && !loading && !saving) {
            save();
          }
        }}
      >
        {/* suggestions of existing directories / files under the field + error when the path is taken */}
        <FileField
          id={`${id}-file`}
          value={path}
          onChange={setPath}
          disabled={!open || loading}
          current={editing ? file : null}
          onConflict={setConflict}
        />

        {/* gcp-css: control first, label directly after it, placeholder must not be empty */}
        {/* data-error on the wrapper switches the error state on (red field, .error visible) */}
        <div className="input-wrapper" data-error={descriptionError ? "" : undefined}>
          <input
            type="text"
            id={`${id}-description`}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder=" "
            disabled={loading}
            aria-invalid={descriptionError ? true : undefined}
            aria-describedby={descriptionError ? `${id}-description-error` : undefined}
            data-testid="agents-md-editor-description"
          />
          <label htmlFor={`${id}-description`}>Description *</label>
          <div className="error" id={`${id}-description-error`} data-testid="agents-md-editor-description-error">
            Description is required
          </div>
        </div>

        {/* existing tags to pick from the dropdown, typing a not existing one offers "+ create" */}
        <TagsField value={tags} onChange={setTags} allTags={allTags} disabled={loading} />

        {/*
          body in <ace-editor> (see the top comment). no-gcp-css: not a gcp-css field, so a plain label above it.
          createElement: custom element, no need to teach typescript the tag
        */}
        <div className="agents_md_editor_body no-gcp-css">
          <label htmlFor="agents-md-snippet-editor-body">Body *</label>
          {React.createElement("ace-editor", {
            ref: bodyEditor,
            // unique among all <ace-editor> of the page (the component refuses a repeated id): one form of a snippet
            id: "agents-md-snippet-editor-body",
            lang: "markdown",
            // as high as the content, never lower than this
            "min-height-lines": "6",
            // while the snippet is being loaded nothing can be typed. Not set (undefined): editable
            readonly: loading ? "" : undefined,
            "data-testid": "agents-md-editor-body",
          })}
        </div>

        {error && step === "form" && (
          <pre className="agents_md_error" data-testid="agents-md-editor-error">
            {error}
          </pre>
        )}
      </form>
    </Modal>
  );
}

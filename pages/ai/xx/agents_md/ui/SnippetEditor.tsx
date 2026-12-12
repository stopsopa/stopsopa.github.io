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
 * ("Create snippet" / "Save changes" / "Move and save").
 *
 * Modal: <Modal> of the "popover-react-modal-dialog" skill, the copy of the project: lib/popover/PopoverModal.tsx.
 * It has to stay mounted also when closed (do not render it conditionally), so the form is cleared / loaded
 * on every opening here.
 * Inputs and buttons: gcp-css ("gcp-css" skill, class "gcp-css" on the modal).
 *
 * File: FileField.tsx - input with the list of existing directories / files matching what was typed.
 * Tags: TagsField.tsx - select ("composite-select-react" skill) with all known tags, typing a new one creates it.
 * Similarity (only edit): the body as it was loaded is kept (initialBody) and while the body is edited (debounce)
 * both are sent to POST /agents_md/matcher/compare - how much it changed by the algorithm which finds snippets
 * in md files. The score (0-100%) is shown on the left of the "Save changes" button, next to it the acceptance
 * threshold of ../config.json ("similarity_threshold_percentage", config.ts - loaded on every opening):
 * "similarity 85% / min 77%". Below the threshold the badge is red: after the save the snippet would not be
 * "matching" md files which still have the old text.
 * onSaved() is called after successful save, onCancel() when the modal asks to close (Esc, x, Cancel).
 */
import React, { useEffect, useId, useState } from "react";

import { Modal } from "../../../../../lib/popover/PopoverModal.tsx";

import { api, type CompareResponse, type Snippet } from "./api.ts";

import { loadConfig } from "./config.ts";

import FileField from "./FileField.tsx";

import TagsField from "./TagsField.tsx";

// "textarea-resize" skill: height of <textarea data-textareaautoresize> follows its content
import "../../../../../skills_search_other_too/textarea-resize/textareaResize.ts";

import "./SnippetEditor.css";

export type EditorMode = "new" | "clone" | "edit";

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

  // the form as it was opened / loaded (json of path, description, tags, body): to tell if something was edited
  const [initial, setInitial] = useState("");

  // edit: body of the snippet as it was loaded - "old" of /matcher/compare. null: not loaded (yet)
  const [initialBody, setInitialBody] = useState<string | null>(null);

  // how similar the edited body is to initialBody (0-100, matcher's algorithm). null: unknown (not edit, error)
  const [similarity, setSimilarity] = useState<number | null>(null);

  // "similarity_threshold_percentage" of ../config.json: similarity equal or higher = snippet matches an md file.
  // null: not loaded (yet) / broken config - only the similarity is shown then
  const [threshold, setThreshold] = useState<number | null>(null);

  // prefix of ids: inputs (label "for") and the form (buttons in the footer of the modal point to it)
  const id = useId();

  const editing = mode === "edit" && file !== null;

  // not saved edits in the opened form: leaving (closing the modal, reload, closing the page) has to be confirmed
  const dirty = open && !loading && !saving && JSON.stringify([path, description, tags, body]) !== initial;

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
    setSaving(false);
    setLoading(file !== null);
    setInitialBody(null);
    setSimilarity(null);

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
          setBody(snippet.body);
          setInitialBody(snippet.body);
          setInitial(JSON.stringify([file, snippet.meta.description ?? "", snippet.meta.tags, snippet.body]));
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
    if (body === initialBody) {
      setSimilarity(100);
      return;
    }

    // body changed again (or the modal closed) before the response came
    let ignore = false;

    const handler = setTimeout(() => {
      api<CompareResponse>("POST", "/matcher/compare", { old: initialBody, new: body })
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

  async function save() {
    setSaving(true);
    setError(null);

    try {
      const payload = { meta: { description, tags }, body };

      if (editing) {
        // "file" field changed = move: api refuses (409) when the new path is taken, nothing is changed then
        await api<Snippet>("PUT", "/snippet", { file, new_file: path.trim(), ...payload });
      } else {
        // new and clone: POST only creates, it never overwrites an existing snippet (409)
        await api<Snippet>("POST", "/snippet", { file: path.trim(), ...payload });
      }

      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  // what the modal is doing right now, shown in the header
  const title = {
    new: "New snippet",
    clone: `New snippet, copy of ${file}`,
    edit: `${file}`,
  }[mode];

  const moving = editing && path.trim() !== file;

  const saveLabel = editing ? (moving ? "Move and save" : "Save changes") : "Create snippet";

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
      width="800px"
      animation="fade"
      className="gcp-css"
      data-testid="agents-md-editor"
      footer={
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
            {saving ? "Saving..." : saveLabel}
          </button>
        </>
      }
    >
      <form
        id={`${id}-form`}
        className="agents_md_editor"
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
        <div className="input-wrapper">
          <input
            type="text"
            id={`${id}-description`}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder=" "
            disabled={loading}
            data-testid="agents-md-editor-description"
          />
          <label htmlFor={`${id}-description`}>Description *</label>
        </div>

        {/* existing tags to pick from the dropdown, typing a not existing one offers "+ create" */}
        <TagsField value={tags} onChange={setTags} allTags={allTags} disabled={loading} />

        <div className="input-wrapper">
          <textarea
            id={`${id}-body`}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder=" "
            // height follows the content ("textarea-resize" skill), rows = minimal height.
            // The value has to be unique on the page: there is one form of a snippet
            data-textareaautoresize="agents-md-editor-body"
            rows={6}
            disabled={loading}
            data-testid="agents-md-editor-body"
          />
          <label htmlFor={`${id}-body`}>Body *</label>
        </div>

        {error && (
          <pre className="agents_md_error" data-testid="agents-md-editor-error">
            {error}
          </pre>
        )}
      </form>
    </Modal>
  );
}

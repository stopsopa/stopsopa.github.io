/**
 * Modal with the form to create a new snippet or edit an existing one
 * (POST / PUT /agents_md/snippet, see ../express/ENDPOINTS.md).
 *
 *   <SnippetEditor open={true} file={null} ... />              new snippet: "file" is editable (directory/another/file.md)
 *   <SnippetEditor open={true} file="css/nesting.md" ... />    edit: snippet is loaded with GET. Changing "file"
 *                                                              moves the snippet there on save (PUT "new_file")
 *   <SnippetEditor open={false} ... />                         closed
 *
 * Modal: <Modal> of the "popover-react-modal-dialog" skill, the copy of the project: pages/services/url/PopoverModal.tsx.
 * It has to stay mounted also when closed (do not render it conditionally), so the form is cleared / loaded
 * on every opening here.
 * Inputs and buttons: gcp-css ("gcp-css" skill, class "gcp-css" on the modal).
 *
 * File: FileField.tsx - input with the list of existing directories / files matching what was typed.
 * Tags: text input with tags separated by "," + all known tags below it, click adds / removes a tag.
 * onSaved() is called after successful save, onCancel() when the modal asks to close (Esc, x, Cancel).
 */
import React, { useEffect, useId, useState } from "react";

import { Modal } from "../../../../services/url/PopoverModal.tsx";

import { api, type Snippet } from "./api.ts";

import FileField from "./FileField.tsx";

import "./SnippetEditor.css";

type Props = {
  open: boolean;
  // null = new snippet
  file: string | null;
  // all known tags, to choose from
  allTags: string[];
  onSaved: () => void;
  onCancel: () => void;
};

// "Node, css,, node" -> ["node", "css"]
function parseTags(text: string): string[] {
  return [...new Set(text.split(",").map((tag) => tag.trim().toLowerCase()))].filter((tag) => tag !== "");
}

export default function SnippetEditor({ open, file, allTags, onSaved, onCancel }: Props) {
  const [path, setPath] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState("");
  const [body, setBody] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // prefix of ids: inputs (label "for") and the form (buttons in the footer of the modal point to it)
  const id = useId();

  // every opening: fresh form, for an existing snippet filled with its current state
  useEffect(() => {
    if (!open) {
      return;
    }

    setPath(file ?? "");
    setDescription("");
    setTags("");
    setBody("");
    setError(null);
    setSaving(false);
    setLoading(file !== null);

    if (file === null) {
      return;
    }

    // closed or another snippet opened before the response came
    let ignore = false;

    api<Snippet>("GET", `/snippet?file=${encodeURIComponent(file)}`)
      .then((snippet) => {
        if (!ignore) {
          setDescription(snippet.meta.description ?? "");
          setTags(snippet.meta.tags.join(", "));
          setBody(snippet.body);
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
  }, [open, file]);

  async function save() {
    setSaving(true);
    setError(null);

    try {
      const payload = { meta: { description, tags: parseTags(tags) }, body };

      if (file === null) {
        await api<Snippet>("POST", "/snippet", { file: path.trim(), ...payload });
      } else {
        // "file" field changed = move: api refuses (409) when the new path is taken, nothing is changed then
        await api<Snippet>("PUT", "/snippet", { file, new_file: path.trim(), ...payload });
      }

      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  const current = parseTags(tags);

  function toggleTag(tag: string) {
    const next = current.includes(tag) ? current.filter((t) => t !== tag) : [...current, tag];

    setTags(next.join(", "));
  }

  return (
    <Modal
      open={open}
      onClose={onCancel}
      header={file === null ? "New snippet" : `Edit ${file}`}
      width="800px"
      animation="fade"
      className="gcp-css"
      data-testid="agents-md-editor"
      footer={
        <>
          <button type="button" className="secondary" onClick={onCancel} data-testid="agents-md-editor-cancel">
            Cancel
          </button>
          {/* submits the form in the body of the modal */}
          <button type="submit" form={`${id}-form`} disabled={loading || saving} data-testid="agents-md-editor-save">
            {saving ? "Saving..." : "Save"}
          </button>
        </>
      }
    >
      <form
        id={`${id}-form`}
        className="agents_md_editor"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        {/* gcp-css: control first, label directly after it, placeholder must not be empty */}
        {/* suggestions of existing directories / files under the field, see FileField.tsx */}
        <FileField id={`${id}-file`} value={path} onChange={setPath} disabled={loading} current={file} />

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

        <div className="input-wrapper">
          <input
            type="text"
            id={`${id}-tags`}
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="node, typescript"
            disabled={loading}
            aria-describedby={`${id}-tags-helper`}
            data-testid="agents-md-editor-tags"
          />
          <label htmlFor={`${id}-tags`}>Tags</label>
          <div className="helper-text" id={`${id}-tags-helper`}>
            separated with ",". Existing tags below: click adds / removes.
          </div>
        </div>

        <div className="agents_md_chips no-gcp-css">
          {allTags.map((tag) => (
            <button
              key={tag}
              type="button"
              className={current.includes(tag) ? "active" : ""}
              onClick={() => toggleTag(tag)}
              disabled={loading}
              data-testid={`agents-md-editor-tag-${tag}`}
            >
              {tag}
            </button>
          ))}
        </div>

        <div className="input-wrapper">
          <textarea
            id={`${id}-body`}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder=" "
            rows={14}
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

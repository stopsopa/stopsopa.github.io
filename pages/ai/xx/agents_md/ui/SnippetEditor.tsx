/**
 * Form to create a new snippet or edit an existing one (POST / PUT /agents_md/snippet, see ../express/ENDPOINTS.md).
 *
 *   <SnippetEditor file={null} ... />              new snippet: "file" is editable (directory/another/file.md)
 *   <SnippetEditor file="css/nesting.md" ... />    edit: snippet is loaded with GET, "file" is read only
 *
 * Tags: text input with tags separated by "," + all known tags below it, click adds / removes a tag.
 * onSaved() is called after successful save, onCancel() closes the form without saving.
 */
import React, { useEffect, useState } from "react";

import { api, type Snippet } from "./api.ts";

import "./SnippetEditor.css";

type Props = {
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

export default function SnippetEditor({ file, allTags, onSaved, onCancel }: Props) {
  const [path, setPath] = useState(file ?? "");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState("");
  const [body, setBody] = useState("");
  const [loading, setLoading] = useState(file !== null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // edit: load current state of the snippet
  useEffect(() => {
    if (file === null) {
      return;
    }

    api<Snippet>("GET", `/snippet?file=${encodeURIComponent(file)}`)
      .then((snippet) => {
        setDescription(snippet.meta.description ?? "");
        setTags(snippet.meta.tags.join(", "));
        setBody(snippet.body);
      })
      .catch((e) => setError((e as Error).message))
      .finally(() => setLoading(false));
  }, [file]);

  async function save() {
    setSaving(true);
    setError(null);

    try {
      await api<Snippet>(file === null ? "POST" : "PUT", "/snippet", {
        file: path.trim(),
        meta: { description, tags: parseTags(tags) },
        body,
      });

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
    <form
      className="agents_md_editor"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      data-testid="agents-md-editor"
    >
      <h3>{file === null ? "New snippet" : `Edit ${file}`}</h3>

      <label>
        file
        <input
          type="text"
          value={path}
          onChange={(e) => setPath(e.target.value)}
          placeholder="directory/another/file.md"
          disabled={file !== null}
          data-testid="agents-md-editor-file"
        />
      </label>

      <label>
        description
        <input
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          disabled={loading}
          data-testid="agents-md-editor-description"
        />
      </label>

      <label>
        tags (separated with ",")
        <input
          type="text"
          value={tags}
          onChange={(e) => setTags(e.target.value)}
          placeholder="node, typescript"
          disabled={loading}
          data-testid="agents-md-editor-tags"
        />
      </label>

      <div className="agents_md_chips">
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

      <label>
        body
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={14}
          disabled={loading}
          data-testid="agents-md-editor-body"
        />
      </label>

      {error && (
        <pre className="agents_md_error" data-testid="agents-md-editor-error">
          {error}
        </pre>
      )}

      <div className="buttons">
        <button type="submit" disabled={loading || saving} data-testid="agents-md-editor-save">
          {saving ? "Saving..." : "Save"}
        </button>
        <button type="button" onClick={onCancel} data-testid="agents-md-editor-cancel">
          Cancel
        </button>
      </div>
    </form>
  );
}

/**
 * Tabs under the table of the tab "Project" (ProjectTab.tsx), shown after a click on a link in the column "md file".
 * First tab "editor": whole md file in <ace-editor>, free to edit, button "Save" fixed in the right bottom corner
 * of the screen.
 *
 *   <MdFileEditor name="github.com:owner__repo.git" md_file="AGENTS.md" />
 *
 * Endpoints (../express/ENDPOINTS.md "Md file of a project"):
 *   GET /agents_md/project/md_file?name=...&md_file=...   on every change of name / md_file
 *   PUT /agents_md/project/md_file { name, md_file, content }   button "Save"
 *
 * Tabs: <Tabs> of the "vanilla-tabs" skill (React mode), the copy of the project: pages/tabs/Tabs.tsx.
 * More tabs will come - add next <Tab> here.
 * Editor: "ace-editor-web-component" skill, the component is loaded in index.html. It is not controlled by React:
 * content is assigned (element.value = ...) after load and read (element.value) on save.
 * Button: gcp-css ("gcp-css" skill).
 */
import React, { useEffect, useRef, useState } from "react";

import { Tabs, Tab } from "../../../../tabs/Tabs.tsx";

import "../../../../tabs/vanilla-tabs.css";

import { api } from "./api.ts";

import "./MdFileEditor.css";

// response of GET / PUT /agents_md/project/md_file
type MdFileResponse = {
  name: string;
  md_file: string;
  md_file_abs: string;
  content: string;
};

// <ace-editor> element: .value like in a textarea
type AceEditorElement = HTMLElement & { value: string };

type Props = {
  // name of the project
  name: string;
  // one of md_files[].md_file of that project
  md_file: string;
};

export default function MdFileEditor({ name, md_file }: Props) {
  const editor = useRef<AceEditorElement | null>(null);

  const [file, setFile] = useState<MdFileResponse | null>(null);

  const [loading, setLoading] = useState(false);

  const [saving, setSaving] = useState(false);

  // true from a successful save to the next edit
  const [saved, setSaved] = useState(false);

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setFile(null);
    setError(null);
    setSaved(false);
    setLoading(true);

    // response of a file which is not the current one anymore is ignored
    let current = true;

    api<MdFileResponse>("GET", `/project/md_file?name=${encodeURIComponent(name)}&md_file=${encodeURIComponent(md_file)}`)
      .then((json) => {
        if (current) {
          setFile(json);

          // assigning is safe also before the editor is initialised (it keeps the value)
          if (editor.current) {
            editor.current.value = json.content;
          }
        }
      })
      .catch((e) => {
        if (current) {
          setError((e as Error).message);
        }
      })
      .finally(() => {
        if (current) {
          setLoading(false);
        }
      });

    return () => {
      current = false;
    };
  }, [name, md_file]);

  // "input" of <ace-editor>: fired only for edits of the user
  useEffect(() => {
    const element = editor.current;

    const onInput = () => setSaved(false);

    element?.addEventListener("input", onInput);

    return () => element?.removeEventListener("input", onInput);
  }, []);

  async function save() {
    const content = editor.current?.value;

    // undefined: the web component is not loaded (see index.html)
    if (typeof content !== "string") {
      setError("editor is not ready");

      return;
    }

    setSaving(true);
    setError(null);

    try {
      await api<MdFileResponse>("PUT", "/project/md_file", { name, md_file, content });

      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
    }

    setSaving(false);
  }

  return (
    <div className="agents_md_md_file" data-testid="agents-md-md-file">
      <Tabs>
        <Tab label="editor" data-testid="agents-md-md-file-tab-editor">
          <p title={file?.md_file_abs} data-testid="agents-md-md-file-path">
            {md_file} {loading && "- loading..."}
          </p>

          {error && (
            <pre className="agents_md_error" data-testid="agents-md-md-file-error">
              {error}
            </pre>
          )}

          {/* createElement: custom element, no need to teach typescript the tag. One element for all files */}
          {React.createElement("ace-editor", {
            ref: editor,
            id: "agents-md-md-file-editor",
            lang: "markdown",
            "min-height-lines": "20",
            "data-testid": "agents-md-md-file-editor",
          })}
        </Tab>
      </Tabs>

      {/* position: fixed, right bottom corner of the screen (MdFileEditor.css) */}
      <div className="agents_md_md_file_save gcp-css">
        <button type="button" onClick={save} disabled={file === null || saving} data-testid="agents-md-md-file-save">
          {saving ? "Saving..." : saved ? "Saved" : "Save"}
        </button>
      </div>
    </div>
  );
}

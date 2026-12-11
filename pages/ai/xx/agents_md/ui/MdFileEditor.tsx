/**
 * Tabs under the table of the tab "Project" (ProjectTab.tsx), shown after a click on a link in the column "md file".
 * First tab "editor": whole md file in <ace-editor>, free to edit, buttons "Pull" and "Save" fixed in the right
 * bottom corner of the screen.
 *
 *   <MdFileEditor name="github.com:owner__repo.git" md_file="AGENTS.md" />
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
 *
 * Save sequence (../express/ENDPOINTS.md "Save sequence" - follow it in every future way of saving a file):
 *   1. GET gives content + md5, the md5 is kept here (ref "version")
 *   2. "Save": PUT with the content and that md5
 *   3. 200: saved, md5 of the response is kept for the next save
 *   4. 409 + changed: file on the disk is not the version we loaded - NOT saved. Modal asks if it should be
 *      overwritten. Yes: PUT again with md5 of the 409 response (back to 3). No: nothing, edits stay in the editor.
 *
 * Tabs: <Tabs> of the "vanilla-tabs" skill (React mode), the copy of the project: pages/tabs/Tabs.tsx.
 * More tabs will come - add next <Tab> here.
 * Editor: "ace-editor-web-component" skill, the component is loaded in index.html. It is not controlled by React:
 * content is assigned (element.value = ...) after load and read (element.value) on save.
 * Modal: <Modal> of the "popover-react-modal-dialog" skill, the copy of the project: lib/popover/PopoverModal.tsx
 * (stays mounted also when closed). Buttons: gcp-css ("gcp-css" skill).
 */
import React, { useEffect, useId, useRef, useState } from "react";

import { Modal } from "../../../../../lib/popover/PopoverModal.tsx";

import { Tabs, Tab } from "../../../../tabs/Tabs.tsx";

import "../../../../tabs/vanilla-tabs.css";

import { api, type ApiError } from "./api.ts";

import "./MdFileEditor.css";

// response of GET / PUT /agents_md/project/md_file
type MdFileResponse = {
  name: string;
  md_file: string;
  md_file_abs: string;
  // version of the file on the disk, sent back with PUT
  md5: string;
  content: string;
};

// <ace-editor> element: .value like in a textarea
type AceEditorElement = HTMLElement & { value: string };

/**
 * What the modal asks about:
 *   pull     - "Pull" with not saved changes: lose them?
 *   override - "Save" refused with 409: file has changed on the disk, overwrite it?
 */
type Question = "pull" | "override";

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

  // content of the editor differs from "baseline" - there is something to save
  const [dirty, setDirty] = useState(false);

  // true from a successful save to the next edit
  const [saved, setSaved] = useState(false);

  const [error, setError] = useState<string | null>(null);

  // the modal: kept separately from "open", so the text doesn't change while the modal is closing
  const [question, setQuestion] = useState<Question>("pull");

  const [questionOpen, setQuestionOpen] = useState(false);

  // content as it was loaded / saved last: what "dirty" is compared with
  const baseline = useRef("");

  // md5 of the version of the file we work on (from GET or the last PUT), sent with the next PUT
  const version = useRef<string | null>(null);

  // md5 of the file on the disk from the 409 response: sent when the user approves overwriting
  const diskVersion = useRef<string | null>(null);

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
      .then((json) => {
        if (current === request.current) {
          setFile(json);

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
      setSaved(false);

      setDirty(element?.value !== baseline.current);
    };

    element?.addEventListener("input", onInput);

    return () => element?.removeEventListener("input", onInput);
  }, []);

  /**
   * One step of the save sequence (see the top comment): PUT with md5 of the version which is going to be replaced.
   *   save(version.current)      - "Save": the version we loaded
   *   save(diskVersion.current)  - after approval in the modal: the version which is on the disk now
   */
  async function save(md5: string | null) {
    const content = editor.current?.value;

    // undefined: the web component is not loaded (see index.html)
    if (typeof content !== "string") {
      setError("editor is not ready");

      return;
    }

    setSaving(true);
    setError(null);

    try {
      const json = await api<MdFileResponse>("PUT", "/project/md_file", { name, md_file, content, md5 });

      version.current = json.md5;

      baseline.current = content;

      // edits made while the request was on its way are still not saved
      setDirty(editor.current?.value !== content);

      setSaved(true);
    } catch (e) {
      const { status, json, message } = e as ApiError;

      if (status === 409 && json?.changed) {
        // not saved: file on the disk is not the version we loaded. The user decides in the modal
        diskVersion.current = json.md5 ?? null;

        setQuestion("override");

        setQuestionOpen(true);
      } else {
        setError(message);
      }
    }

    setSaving(false);
  }

  // "Yes" of the popconfirm of "Pull"
  function pull() {
    pullConfirm.current?.hidePopover();

    if (dirty) {
      // second question: not saved changes would be lost
      setQuestion("pull");

      setQuestionOpen(true);
    } else {
      load();
    }
  }

  // approval in the modal
  function approve() {
    setQuestionOpen(false);

    if (question === "pull") {
      load();
    } else {
      save(diskVersion.current);
    }
  }

  return (
    <div className="agents_md_md_file" data-testid="agents-md-md-file">
      <Tabs>
        <Tab label="editor" data-testid="agents-md-md-file-tab-editor">
          <p title={file?.md_file_abs} data-testid="agents-md-md-file-path">
            {md_file} {loading && "- loading..."} {dirty && <span data-testid="agents-md-md-file-dirty">- not saved</span>}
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

        {/* active only when there is something to save */}
        <button
          type="button"
          onClick={() => save(version.current)}
          disabled={file === null || loading || saving || !dirty}
          data-testid="agents-md-md-file-save"
        >
          {saving ? "Saving..." : saved && !dirty ? "Saved" : "Save"}
        </button>
      </div>

      {/* second question of "Pull" (not saved changes) and the question of the save sequence (409) */}
      <Modal
        open={questionOpen}
        onClose={() => setQuestionOpen(false)}
        header={question === "pull" ? "Not saved changes" : "File has changed on the disk"}
        width="500px"
        animation="fade"
        className="gcp-css"
        data-testid="agents-md-md-file-question"
        footer={
          <>
            <button
              type="button"
              className="secondary"
              onClick={() => setQuestionOpen(false)}
              data-testid="agents-md-md-file-question-no"
            >
              Cancel
            </button>
            <button type="button" onClick={approve} data-testid="agents-md-md-file-question-yes">
              {question === "pull" ? "Pull, lose my changes" : "Overwrite the file"}
            </button>
          </>
        }
      >
        {question === "pull" ? (
          <p>
            <b>{md_file}</b> has changes which are not saved. Pulling replaces the content of the editor with the file from
            the disk - those changes will be lost. Are you sure?
          </p>
        ) : (
          <p>
            <b>{md_file}</b> {diskVersion.current === null ? "was removed from" : "has changed on"} the disk since it was
            loaded here, so it was <b>not saved</b>. Overwrite the file on the disk with the content of the editor?
            (Cancel and "Pull" to get the version from the disk instead.)
          </p>
        )}
      </Modal>
    </div>
  );
}

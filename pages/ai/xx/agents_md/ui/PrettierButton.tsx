/**
 * Button "Prettier": formats the content of an editor with prettier of this repository, on the server
 * (POST /agents_md/prettier, ../express/prettier.ts - local prettier + prettier.config.cjs).
 *
 * Why: md files of projects are formatted with prettier, texts edited in the UI (body of a snippet, md file) were
 * not - the same text differed in details and matcher reported lower similarity. One button, placed wherever an
 * editor needs it (usually under the <ace-editor>), instead of formatting hidden in every "Save".
 *
 *   <PrettierButton
 *     getContent={() => ace()?.getContent()}        // text to format, read at the moment of the click
 *     onFormatted={(content, changed) => { ... }}    // formatted text: put it back to the editor
 *     filename="AGENTS.md"                           // optional: extension picks the parser, default "file.md"
 *     testid="agents-md-md-file-prettier"            // optional
 *     disabled={loading}                             // optional
 *   />
 *
 * What it does:
 *   1. click: getContent(), undefined (editor not ready) = nothing happens
 *   2. request on its way: button disabled, spinner in it
 *   3. 200: onFormatted(content, changed) - called also when nothing changed (changed: false)
 *   4. error: modal (<Modal> of the "popover-react-modal-dialog" skill, lib/popover/PopoverModal.tsx) with the
 *      full message of prettier (syntax error with its code frame) in <pre>. The editor is not touched.
 *
 * The component doesn't know the editor: saving, "dirty" flags etc. are up to onFormatted of the caller.
 *
 * data-testid: [testid], [testid]-error (modal), [testid]-error-message, [testid]-error-close
 */
import React, { useState } from "react";

import { Modal } from "../../../../../lib/popover/PopoverModal.tsx";

import { api } from "./api.ts";

import "./PrettierButton.css";

type PrettierResponse = {
  content: string;
  changed: boolean;
};

type Props = {
  getContent: () => string | undefined;
  onFormatted: (content: string, changed: boolean) => void;
  filename?: string;
  disabled?: boolean;
  className?: string;
  testid?: string;
  children?: React.ReactNode;
};

export default function PrettierButton({
  getContent,
  onFormatted,
  filename,
  disabled = false,
  className = "secondary",
  testid = "agents-md-prettier",
  children = "Prettier",
}: Props) {
  const [working, setWorking] = useState(false);

  const [error, setError] = useState<string | null>(null);

  async function format() {
    const content = getContent();

    if (content === undefined || working) {
      return;
    }

    setWorking(true);

    try {
      const json = await api<PrettierResponse>("POST", "/prettier", { content, filename });

      onFormatted(json.content, json.changed);
    } catch (e) {
      setError(String((e as Error)?.message || e));
    } finally {
      setWorking(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className={`agents_md_prettier ${className}`}
        onClick={format}
        disabled={disabled || working}
        data-working={working ? "true" : "false"}
        data-testid={testid}
      >
        {working && <span className="agents_md_prettier_spinner" aria-hidden="true" />}
        {children}
      </button>

      <Modal
        open={error !== null}
        onClose={() => setError(null)}
        header="Prettier failed"
        width="900px"
        animation="fade"
        className="gcp-css"
        data-testid={`${testid}-error`}
        footer={
          <button type="button" onClick={() => setError(null)} data-testid={`${testid}-error-close`}>
            Close
          </button>
        }
      >
        <p>Nothing was changed in the editor. Message of prettier:</p>
        <pre className="agents_md_prettier_error" data-testid={`${testid}-error-message`}>
          {error}
        </pre>
      </Modal>
    </>
  );
}

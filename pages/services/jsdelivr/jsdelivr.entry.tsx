/**
 * jsDelivr link generator: user builds a list of files from GitHub and npm, the page generates CDN links for them.
 *
 * Purpose: UI for js/jsdelivr/combine.ts (and jsdelivr.ts, npm.ts behind it), no need to remember formats of the urls.
 *
 * How it works:
 * 1. buttons "+ github" / "+ npm" add an entry with inputs for arguments of the function behind it
 *    github has two modes (radio): from url of a file (default, only ref can be changed) and manual
 * 2. every complete entry gets its own link
 * 3. two or more correct entries get also one combined link at the bottom (order of the list = order of concatenation)
 *
 * The whole list lives in the url (?l=..., pages/queryparams/) - reload, share, back button work.
 * Data model, its format in the url and building of links: entries.ts
 */
import React, { useEffect, useId, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { createUseQueryParams } from "../../queryparams/react/useQueryParams.ts";
import {
  FIELDS,
  buildLink,
  changeUrl,
  createEntry,
  decodeEntries,
  encodeEntries,
  isComplete,
  parseUrl,
  switchGithubType,
} from "./entries.ts";
import type { Entry, EntryType, Field } from "./entries.ts";
import "./jsdelivr.entry.css";

const { useQueryParams } = createUseQueryParams({
  list: {
    default: [] as Entry[],
    fastChanging: true,
    key: "l",
    encode: (value) => encodeEntries(value),
    decode: (value) => decodeEntries(value),
  },
});

/** link: null when entry is not complete yet, error only when it is complete but incorrect */
function getLink(entry: Entry): { link: string | null; error: string | null } {
  if (isComplete(entry)) {
    try {
      return { link: buildLink([entry]), error: null };
    } catch (e) {
      return { link: null, error: (e as Error).message };
    }
  }

  return { link: null, error: null };
}

/** svg/gg-trash.svg */
function TrashIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <g fill="currentColor">
        <path
          fillRule="evenodd"
          d="M17 5V4a2 2 0 0 0-2-2H9a2 2 0 0 0-2 2v1H4a1 1 0 0 0 0 2h1v11a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3V7h1a1 1 0 1 0 0-2zm-2-1H9v1h6zm2 3H7v11a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1z"
          clipRule="evenodd"
        />
        <path d="M9 9h2v8H9zm4 0h2v8h-2z" />
      </g>
    </svg>
  );
}

/** svg/logos-npm.svg, color of the text instead of red: red is not readable on the blue button */
function NpmIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="43" height="14" viewBox="0 0 512 165" aria-hidden="true">
      <path
        fill="currentColor"
        d="M157.538 164.103h65.641v-32.82h65.642V0H157.538zM223.18 32.82H256v65.64h-32.82zM315.077 0v131.282h65.64V32.821h32.821v98.461h32.821V32.821h32.82v98.461H512V0zM0 131.282h65.641V32.821h32.82v98.461h32.821V0H0z"
      />
    </svg>
  );
}

/** svg/bxl-github.svg */
function GithubIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M12.026 2c-5.509 0-9.974 4.465-9.974 9.974c0 4.406 2.857 8.145 6.821 9.465c.499.09.679-.217.679-.481c0-.237-.008-.865-.011-1.696c-2.775.602-3.361-1.338-3.361-1.338c-.452-1.152-1.107-1.459-1.107-1.459c-.905-.619.069-.605.069-.605c1.002.07 1.527 1.028 1.527 1.028c.89 1.524 2.336 1.084 2.902.829c.091-.645.351-1.085.635-1.334c-2.214-.251-4.542-1.107-4.542-4.93c0-1.087.389-1.979 1.024-2.675c-.101-.253-.446-1.268.099-2.64c0 0 .837-.269 2.742 1.021a9.6 9.6 0 0 1 2.496-.336a9.6 9.6 0 0 1 2.496.336c1.906-1.291 2.742-1.021 2.742-1.021c.545 1.372.203 2.387.099 2.64c.64.696 1.024 1.587 1.024 2.675c0 3.833-2.33 4.675-4.552 4.922c.355.308.675.916.675 1.846c0 1.334-.012 2.41-.012 2.737c0 .267.178.577.687.479C19.146 20.115 22 16.379 22 11.974C22 6.465 17.535 2 12.026 2"
        clipRule="evenodd"
      />
    </svg>
  );
}

function LinkOutput({ label, link, testid }: { label: string; link: string; testid: string }) {
  const id = useId();
  const tooltip = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [message, setMessage] = useState("copied");

  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy(button: HTMLButtonElement) {
    let result = "copied";

    try {
      await navigator.clipboard.writeText(link);
    } catch (e) {
      result = `can't copy: ${(e as Error).message}`;
    }

    // removed from the page while waiting for the clipboard
    if (!tooltip.current) {
      return;
    }

    setMessage(result);
    clearTimeout(timer.current);

    if (!tooltip.current.matches(":popover-open")) {
      // "source" makes the button an anchor for popover.css
      (tooltip.current as any).showPopover({ source: button });
    }

    timer.current = setTimeout(() => tooltip.current?.hidePopover(), 1500);
  }

  return (
    <div className="jsd-link">
      <div className="input-wrapper jsd-link-input">
        <input
          type="text"
          id={id}
          readOnly
          placeholder=" "
          value={link}
          onFocus={(e) => e.target.select()}
          data-testid={`${testid}-input`}
        />
        <label htmlFor={id}>{label}</label>
      </div>
      <div className="jsd-link-actions">
        <button
          type="button"
          className="secondary jsd-link-copy"
          aria-label={`Copy: ${label}`}
          onClick={(e) => copy(e.currentTarget)}
          data-testid={`${testid}-copy`}
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
            {/* svg/coolicons-copy.svg */}
            <path
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M3 9a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm4-6h12a2 2 0 0 1 2 2v12"
            />
          </svg>
        </button>
        {/* empty on purpose: gcp-css draws "opens in new tab" icon for target="_blank" */}
        <a
          href={link}
          target="_blank"
          rel="noreferrer"
          className="jsd-link-open"
          aria-label={`Open in new tab: ${label}`}
          data-testid={`${testid}-open`}
        ></a>
      </div>
      {/* manual: closed only by the timer, not by a click outside */}
      <span ref={tooltip} popover="manual" data-popover className="top jsd-tooltip" role="status">
        {message}
      </span>
    </div>
  );
}

type FieldInputProps = {
  field: Field;
  value: string;
  error?: string | null;
  /** missing: the field is read only */
  onChange?: (value: string) => void;
  testid: string;
};

function FieldInput({ field, value, error, onChange, testid }: FieldInputProps) {
  const id = useId();

  return (
    <div className={`input-wrapper ${onChange ? "" : "jsd-readonly"}`} data-error={error ? "" : undefined}>
      <input
        type="text"
        id={id}
        placeholder=" "
        autoComplete="off"
        spellCheck={false}
        readOnly={!onChange}
        value={value}
        onChange={(e) => onChange?.(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-helper ${id}-error` : `${id}-helper`}
        data-testid={testid}
      />
      <label htmlFor={id}>{field.label}</label>
      <div className="error" id={`${id}-error`}>
        {error}
      </div>
      <div className="helper-text" id={`${id}-helper`}>
        {field.helper}
      </div>
    </div>
  );
}

type EntryFormProps = {
  entry: Entry;
  index: number;
  onChange: (entry: Entry) => void;
  onRemove: () => void;
};

/** GitHub or npm, every field filled in by hand */
function ManualFields({ entry, index, onChange }: Omit<EntryFormProps, "onRemove">) {
  const { error } = getLink(entry);

  return (
    <div className="jsd-fields">
      {FIELDS[entry.type].map((field) => (
        <FieldInput
          key={field.name}
          field={field}
          value={entry.values[field.name]}
          // only a path can be filled in and still incorrect
          error={field.name === "path" ? error : null}
          onChange={(value) => onChange({ ...entry, values: { ...entry.values, [field.name]: value } })}
          testid={`entry-${index}-${field.name}`}
        />
      ))}
    </div>
  );
}

/** GitHub from url: the same fields as in manual mode are filled in from the url, only ref can be changed */
function UrlFields({ entry, index, onChange }: Omit<EntryFormProps, "onRemove">) {
  const { file, error } = parseUrl(entry.values.url);
  const [urlField, refField] = FIELDS.u;

  return (
    <>
      <FieldInput
        field={urlField}
        value={entry.values.url}
        error={error}
        onChange={(value) => onChange(changeUrl(value))}
        testid={`entry-${index}-url`}
      />
      <div className="jsd-fields">
        {FIELDS.g.map((field) =>
          field.name === "ref" ? (
            <FieldInput
              key={field.name}
              field={refField}
              value={entry.values.ref}
              onChange={(ref) => onChange({ ...entry, values: { ...entry.values, ref } })}
              testid={`entry-${index}-ref`}
            />
          ) : (
            <FieldInput
              key={field.name}
              field={{ ...field, label: field.label.replace(" *", ""), helper: "from the url" }}
              value={file?.[field.name as "user" | "repository" | "path"] ?? ""}
              testid={`entry-${index}-${field.name}`}
            />
          )
        )}
      </div>
    </>
  );
}

/** Asks before removing: "No", click outside and Esc cancel */
function RemoveButton({ label, onRemove, testid }: { label: string; onRemove: () => void; testid: string }) {
  const id = useId();
  const confirm = useRef<HTMLDivElement>(null);

  return (
    <>
      <button
        type="button"
        className="secondary jsd-icon-button"
        popoverTarget={id}
        aria-label={`Remove ${label}`}
        data-testid={testid}
      >
        <TrashIcon />
      </button>

      <div
        ref={confirm}
        id={id}
        popover="auto"
        data-popover
        className="bottom-right jsd-confirm"
        data-testid={`${testid}-confirm`}
      >
        <p>Remove {label}?</p>
        <button
          type="button"
          className="secondary"
          popoverTarget={id}
          popoverTargetAction="hide"
          data-testid={`${testid}-no`}
        >
          No
        </button>
        <button
          type="button"
          onClick={() => {
            // before onRemove: entries are keyed by index, so the next entry takes over this element
            confirm.current?.hidePopover();
            onRemove();
          }}
          data-testid={`${testid}-yes`}
        >
          Yes, remove
        </button>
      </div>
    </>
  );
}

function EntryForm({ entry, index, onChange, onRemove }: EntryFormProps) {
  const id = useId();
  const { link } = getLink(entry);
  const name = entry.type === "n" ? "npm" : "github";

  return (
    <div className="jsd-entry" data-testid={`entry-${index}`}>
      <div className="jsd-entry-head">
        <h2 className="jsd-entry-name">
          {entry.type === "n" ? <NpmIcon /> : <GithubIcon />}
          <span>
            {index + 1}. {name}
          </span>
        </h2>
        <RemoveButton label={`${index + 1}. ${name}`} onRemove={onRemove} testid={`entry-${index}-remove`} />
      </div>

      {entry.type !== "n" && (
        <div className="radio-wrapper" role="radiogroup" aria-label="How to fill in the file">
          <input
            type="radio"
            id={`${id}-type-u`}
            name={`${id}-type`}
            checked={entry.type === "u"}
            onChange={() => onChange(switchGithubType(entry, "u"))}
            data-testid={`entry-${index}-type-url`}
          />
          <label htmlFor={`${id}-type-u`}>From url of a file</label>

          <input
            type="radio"
            id={`${id}-type-g`}
            name={`${id}-type`}
            checked={entry.type === "g"}
            onChange={() => onChange(switchGithubType(entry, "g"))}
            data-testid={`entry-${index}-type-manual`}
          />
          <label htmlFor={`${id}-type-g`}>Manually</label>
        </div>
      )}

      {entry.type === "u" ? (
        <UrlFields entry={entry} index={index} onChange={onChange} />
      ) : (
        <ManualFields entry={entry} index={index} onChange={onChange} />
      )}

      {link && <LinkOutput label="Link" link={link} testid={`entry-${index}-link`} />}
    </div>
  );
}

function App() {
  const { params, setParam } = useQueryParams();
  const { list } = params;

  const correct = list.filter((entry) => getLink(entry).link !== null);
  const skipped = list.length - correct.length;

  const add = (type: EntryType) => setParam("list", [...list, createEntry(type)]);

  return (
    <main className="gcp-css">
      {list.map((entry, index) => (
        <EntryForm
          key={index}
          entry={entry}
          index={index}
          onChange={(changed) =>
            setParam(
              "list",
              list.map((current, i) => (i === index ? changed : current))
            )
          }
          onRemove={() =>
            setParam(
              "list",
              list.filter((_, i) => i !== index)
            )
          }
        />
      ))}

      <div className="jsd-add">
        <button
          type="button"
          className="jsd-icon-button"
          onClick={() => add("u")}
          aria-label="Add file from github"
          data-testid="add-github"
        >
          + <GithubIcon />
        </button>
        <button
          type="button"
          className="jsd-icon-button"
          onClick={() => add("n")}
          aria-label="Add file from npm"
          data-testid="add-npm"
        >
          + <NpmIcon />
        </button>
      </div>

      {correct.length > 1 && (
        <>
          <LinkOutput
            label={`Combined link (${correct.length} files)`}
            link={buildLink(correct)}
            testid="combined-link"
          />
          {skipped > 0 && <p data-testid="combined-skipped">Not included, incomplete or incorrect: {skipped}</p>}
        </>
      )}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);

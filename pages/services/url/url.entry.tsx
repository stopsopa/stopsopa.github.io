/**
 * URL shortener without any server code: static page /url.html + custom state library (pages/useCustomState.ts).
 * Plan and decisions: pages/services/url/PLAN.md
 *
 * Modes (GET param of /url.html):
 *   /url.html?u=56   regular editor with "u=56" prepopulated in the url field - the id lookup lists the url, ready to click
 *   /url.html?r=56   redirect straight to url stored under id 56
 *   /url.html        editor: type url -> existing urls starting with it (throttled 1s) -> save new one
 *                    typing "u=56", "r=56" or pasting own short link looks up that id instead
 *                    below: tabs "whole section - get()" (json in ace editor) and "all urls" (UrlBrowser:
 *                    pagination with list() + count(), rows per page and order chosen with radios)
 *
 * Data in section "url_shortener":
 *   { lastId: 3, urls: { "1": "https://...", "2": "https://...", "3": "https://..." } }
 * lastId is kept next to the dictionary because push() generates firebase keys, not sequential numbers.
 *
 * NOTICE: data lives per user (users/<email>/url_shortener), so ?u= and ?r= links work only after sign in of the owner.
 */
import React, { useEffect, useRef, useState } from "react";
import type { DetailedHTMLProps, HTMLAttributes } from "react";
import { createRoot } from "react-dom/client";
import useCustomState from "../../useCustomState";
import type { UseCustomStateReturn } from "../../useCustomState";
import CustomStateGate from "../../CustomStateGate";
import { createUseQueryParams } from "../../queryparams/react/useQueryParams.ts";
import { Tabs, Tab } from "../../tabs/Tabs";
import "../../tabs/vanilla-tabs.css";
import { show } from "./toast";
import "./textareaResize";
import "./toast.css";
import "./url.entry.css";

/**
 * Web components loaded by url.html from CDN:
 *   <alert-box>  - alert-webcomponent skill
 *   <ace-editor> - ace-editor-web-component skill
 */
type WebComponentProps = DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>;

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "alert-box": WebComponentProps & { type?: string; alert?: string; "data-oneline"?: string };
      "ace-editor": WebComponentProps & { lang?: string; value?: string; readonly?: string };
    }
  }
}

/**
 * Type of the whole tree stored in the section
 */
interface UrlState {
  // highest id used so far
  lastId?: number;
  // id -> url
  urls?: Record<string, string>;
}

type Api = UseCustomStateReturn<UrlState>;

// format of generated short links: u= show the url, r= redirect
type Mode = "u" | "r";

interface Row {
  id: string;
  url: string;
}

const section = "url_shortener";

const THROTTLE_MS = 1000;

const modeStorageKey = "url_shortener_mode";

const idPattern = /^\d+$/;

/**
 * Id from text typed into the url field, undefined when it is not a reference to an id:
 *   "u=56" / "r=56"                       -> "56"
 *   "https://host/url.html?u=56" (own)    -> "56"
 *   "https://other.com/?r=56"             -> undefined (regular url, can be saved)
 */
const extractId = (text: string): string | undefined => {
  const own = `${location.origin}${location.pathname}?`;

  const rest = text.startsWith(own) ? text.slice(own.length) : text;

  return rest.match(/^[ur]=(\d+)$/)?.[1];
};

const isHttpUrl = (text: string) => {
  try {
    const url = new URL(text);

    return url.protocol === "http:" || url.protocol === "https:";
  } catch (e) {
    return false;
  }
};

const shortLink = (mode: Mode, id: string) => `${location.origin}${location.pathname}?${mode}=${id}`;

const errorText = (e: any) => String(e?.message || e);

const copy = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);

    show({ message: `copied: ${text}`, intent: "success", timeout: 2000 });
  } catch (e) {
    show({ message: `copy failed: ${errorText(e)}`, intent: "danger" });
  }
};

/**
 * ?u=<id> and ?r=<id>: looks up the id, then shows the url (u) or redirects to it (r)
 */
const Lookup = ({ api, id, redirect }: { api: Api; id: string; redirect: boolean }) => {
  // undefined - loading, null - nothing under that id
  const [url, setUrl] = useState<string | null | undefined>(undefined);

  const [failure, setFailure] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (idPattern.test(id)) {
      api
        .get(`urls/${id}`)
        .then((found) => {
          const value = typeof found === "string" ? found : null;

          setUrl(value);

          if (value && redirect) {
            location.replace(value);
          }
        })
        .catch((e) => setFailure(errorText(e)));
    } else {
      setUrl(null);
    }
  }, [id]);

  const editorLink = (
    <a href={location.pathname} data-testid="link-editor">
      go to url shortener
    </a>
  );

  if (failure) {
    return (
      <>
        <alert-box type="caution" alert="Lookup failed" data-testid="alert-failure">
          {failure}
        </alert-box>
        {editorLink}
      </>
    );
  }

  if (url === undefined) {
    return <p data-testid="lookup-loading">looking up id {id}...</p>;
  }

  if (url === null) {
    return (
      <>
        <alert-box type="caution" data-oneline="" data-testid="alert-not-found">
          Nothing stored under id "{id}"
        </alert-box>
        {editorLink}
      </>
    );
  }

  return (
    <>
      <h2>{redirect ? "redirecting to" : `short link ${id}`}</h2>
      <p>
        <a className="url-big-link" href={url} data-testid="lookup-link">
          {url}
        </a>
      </p>
      <div className="url-buttons">
        <a className="gcp-css" href={url} data-testid="lookup-open">
          open
        </a>
        <button type="button" className="secondary" onClick={() => copy(url)} data-testid="lookup-copy">
          copy url
        </button>
      </div>
      {editorLink}
    </>
  );
};

/**
 * Main UI: url field + mode radio + save, list of existing urls starting with typed text, dump of the whole section
 */
const Editor = ({ api, initialText = "" }: { api: Api; initialText?: string }) => {
  const { get, set, searchByValue, fetchMultiple } = api;

  // initialText: prepopulated url field (?u=56 -> "u=56"), then everything works as if it was typed
  const [text, setText] = useState(initialText);

  // ?u= / ?r= and the open bottom tab (?t=) - see useUrlState
  const { params: urlState, setParams: setUrlState } = useUrlState();

  // opened with ?u=56 -> "u" (matches the prepopulated "u=56"), otherwise the last choice from localStorage
  const [mode, setMode] = useState<Mode>(() =>
    initialViewId !== null || localStorage.getItem(modeStorageKey) !== "r" ? "u" : "r"
  );

  // result of the last search, undefined - nothing to search
  const [rows, setRows] = useState<Row[] | undefined>(undefined);

  // query the rows were found for - when different from current query the rows are stale
  const [rowsFor, setRowsFor] = useState<string | undefined>(undefined);

  const [failure, setFailure] = useState<string | undefined>(undefined);

  const [saving, setSaving] = useState(false);

  // whole section for the ace dump at the bottom, undefined - not loaded yet
  const [all, setAll] = useState<UrlState | null | undefined>(undefined);

  // throttle state: time of the last search and scheduled trailing call
  const lastRunRef = useRef(0);

  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // only response of the latest request is applied
  const requestRef = useRef(0);

  const query = text.trim();

  /**
   * Radio u= / r=. When the url field holds "u=56" / "r=56" it is rewritten to the picked mode ("r=56"),
   * and when the address bar has ?u= / ?r= it is switched too (?u=56 -> ?r=56, pushState, no reload)
   */
  const changeMode = (next: Mode) => {
    localStorage.setItem(modeStorageKey, next);

    setMode(next);

    const id = query.match(/^[ur]=(\d+)$/)?.[1];

    if (id !== undefined) {
      setText(`${next}=${id}`);

      if (urlState.u !== "" || urlState.r !== "") {
        setUrlState(next === "u" ? { u: id, r: null } : { r: id, u: null });
      }
    }
  };

  /**
   * Rows matching the query:
   * - id reference (u=56, r=56, own short link) -> single get("urls/56")
   * - otherwise urls starting with the query: searchByValue + fetchMultiple, then startsWith again because
   *   "%" and "_" which can be part of url work as wildcards in the pattern. Newest id first.
   */
  const find = async (q: string): Promise<Row[]> => {
    const id = extractId(q);

    if (id === undefined) {
      const paths = await searchByValue("urls", `${q}%`);

      const values = await fetchMultiple(paths);

      const lower = q.toLowerCase();

      return paths
        .map((path, i) => ({ id: path.split("/").pop() || "", url: values[i] }))
        .filter((row): row is Row => typeof row.url === "string" && row.url.toLowerCase().startsWith(lower))
        .sort((a, b) => Number(b.id) - Number(a.id));
    }

    const url = await get(`urls/${id}`);

    return typeof url === "string" ? [{ id, url }] : [];
  };

  const runSearch = async (q: string) => {
    lastRunRef.current = Date.now();

    const request = ++requestRef.current;

    try {
      const found = q ? await find(q) : undefined;

      if (request === requestRef.current) {
        setRows(found);

        setRowsFor(q);

        setFailure(undefined);
      }
    } catch (e) {
      if (request === requestRef.current) {
        setFailure(errorText(e));
      }
    }
  };

  const loadAll = async () => {
    try {
      setAll(await get());
    } catch (e) {
      setFailure(errorText(e));
    }
  };

  /**
   * Throttle 1s: first change searches immediately, next ones at most once per second,
   * always with a trailing call so the last typed text is searched too
   */
  useEffect(() => {
    clearTimeout(timerRef.current);

    const wait = Math.max(0, THROTTLE_MS - (Date.now() - lastRunRef.current));

    timerRef.current = setTimeout(() => runSearch(query), wait);

    return () => clearTimeout(timerRef.current);
  }, [query]);

  useEffect(() => {
    loadAll();
  }, []);

  const idLookup = extractId(query);

  const valid = isHttpUrl(query);

  const upToDate = rowsFor === query;

  const exact = upToDate ? (rows || []).find((row) => row.url === query) : undefined;

  const invalid = query !== "" && idLookup === undefined && !valid;

  const canSave = valid && idLookup === undefined && upToDate && !exact && !saving;

  /**
   * Saves the url under lastId + 1 (exact match checked once more right before writing)
   */
  const save = async () => {
    setSaving(true);

    try {
      const existing = (await find(query)).find((row) => row.url === query);

      if (existing) {
        show({ message: `already stored under id ${existing.id}`, intent: "warning" });
      } else {
        const id = ((await get("lastId")) || 0) + 1;

        await set({ key: ["urls", String(id)], data: query });

        await set({ key: "lastId", data: id });

        const link = shortLink(mode, String(id));

        show({
          message: `saved under id ${id}: ${link}`,
          intent: "success",
          action: { text: "copy", onClick: () => copy(link) },
        });
      }

      await runSearch(query);

      await loadAll();
    } catch (e) {
      show({ message: `save failed: ${errorText(e)}`, intent: "danger", timeout: 0 });
    } finally {
      setSaving(false);
    }
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (canSave) {
      save();
    }
  };

  // Enter submits, Shift + Enter is a new line (url never needs one though)
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();

      e.currentTarget.form?.requestSubmit();
    }
  };

  let info = "";

  if (query === "") {
    info = "type url to see existing ones starting with it, or u=<id> / r=<id> to look up an id";
  } else if (!upToDate) {
    info = "searching...";
  } else if (rows && rows.length === 0) {
    info = idLookup === undefined ? "nothing stored starts with that url" : "";
  } else if (rows) {
    info = `found ${rows.length}`;
  }

  return (
    <>
      <form className="url-form" onSubmit={onSubmit} data-testid="url-form">
        {/* url field + save button in one row (layout in url.entry.css: .url-row) */}
        <div className="url-row">
        {/* gcp-css: control first, label directly after it, placeholder must not be empty */}
        <div className="input-wrapper" data-error={invalid ? "" : undefined}>
          <textarea
            id="url-input"
            placeholder=" "
            rows={1}
            data-textareaautoresize="url-input"
            aria-describedby={invalid ? "url-input-helper url-input-error" : "url-input-helper"}
            aria-invalid={invalid ? "true" : undefined}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            autoFocus
            data-testid="url-input"
          />
          <label htmlFor="url-input">url</label>
          <div className="error" id="url-input-error">
            not a valid http(s) url
          </div>
          <div className="helper-text" id="url-input-helper">
            full url to shorten, or u=56 / r=56 / short link to look up an id
          </div>
        </div>
          <button type="submit" disabled={!canSave} data-testid="button-save">
            {saving ? "saving..." : "save"}
          </button>
        </div>

        {/* both options in one line under the url field (layout in url.entry.css: .url-mode) */}
        <div className="radio-wrapper url-mode">
          <input
            type="radio"
            id="url-mode-u"
            name="url-mode"
            checked={mode === "u"}
            onChange={() => changeMode("u")}
            data-testid="radio-mode-u"
          />
          <label htmlFor="url-mode-u">u= links - page with the url ready to click</label>

          <input
            type="radio"
            id="url-mode-r"
            name="url-mode"
            checked={mode === "r"}
            onChange={() => changeMode("r")}
            data-testid="radio-mode-r"
          />
          <label htmlFor="url-mode-r">r= links - immediate redirect</label>
        </div>
      </form>

      {exact && (
        <alert-box type="warning" data-oneline="" data-testid="alert-exact">
          This url is already stored under id {exact.id} - save is disabled
        </alert-box>
      )}

      {upToDate && idLookup !== undefined && rows?.length === 0 && (
        <alert-box type="caution" data-oneline="" data-testid="alert-not-found">
          Nothing stored under id "{idLookup}"
        </alert-box>
      )}

      {failure && (
        <alert-box type="caution" alert="Error" data-testid="alert-failure">
          {failure}
        </alert-box>
      )}

      <div className="url-info" data-testid="results-info">
        {info}
      </div>

      {rows && rows.length > 0 && (
        <ResultsTable rows={rows} mode={mode} exact={query} prefix="result" tableTestid="results-table" />
      )}

      {/* "whole section" and "all urls" (browser with pagination) side by side as tabs, open one in the url (?t=) */}
      <Tabs
        className="url-tabs"
        backgroundColor="white"
        index={bottomTabs.indexOf(urlState.tab)}
        onChange={(i) => setUrlState({ tab: bottomTabs[i] })}
      >
        <Tab label={<span data-testid="tab-section">whole section - get()</span>} data-testid="tab-panel-section">
          <div className="url-buttons">
            <button type="button" className="secondary" onClick={loadAll} data-testid="button-refresh-all">
              refresh
            </button>
          </div>
          <ace-editor
            lang="json"
            readonly=""
            value={all === undefined ? "loading..." : JSON.stringify(all, null, 2)}
            data-testid="ace-all"
          ></ace-editor>
        </Tab>
        <Tab label={<span data-testid="tab-browse">all urls</span>} lazy data-testid="tab-panel-browse">
          <UrlBrowser api={api} mode={mode} />
        </Tab>
      </Tabs>
    </>
  );
};

/**
 * Table of urls: short code (readonly input, easy to copy) | full short link + copy | stored url.
 * Used by search results of the editor and by the browser ("all urls" tab).
 *   exact  - row with exactly this url is highlighted (search: the typed text)
 *   prefix - start of data-testid of the elements of rows: "result" -> result-row-56, result-code-56 ...
 */
const ResultsTable = ({
  rows,
  mode,
  exact,
  prefix,
  tableTestid,
}: {
  rows: Row[];
  mode: Mode;
  exact?: string;
  prefix: string;
  tableTestid: string;
}) => (
  <table className="url-results" data-testid={tableTestid}>
    <thead>
      <tr>
        <th>short</th>
        <th>link</th>
        <th>url</th>
      </tr>
    </thead>
    <tbody>
      {rows.map((row) => {
        const code = `${mode}=${row.id}`;

        const link = shortLink(mode, row.id);

        return (
          <tr key={row.id} className={row.url === exact ? "url-exact" : ""} data-testid={`${prefix}-row-${row.id}`}>
            <td>
              <input
                type="text"
                readOnly
                value={code}
                size={code.length + 1}
                onFocus={(e) => e.target.select()}
                data-testid={`${prefix}-code-${row.id}`}
              />
            </td>
            <td>
              <a href={link} data-testid={`${prefix}-link-${row.id}`}>
                {link}
              </a>{" "}
              <button
                type="button"
                className="secondary"
                onClick={() => copy(link)}
                data-testid={`${prefix}-copy-${row.id}`}
              >
                copy
              </button>
            </td>
            <td>
              <a href={row.url} data-testid={`${prefix}-url-${row.id}`}>
                {row.url}
              </a>
            </td>
          </tr>
        );
      })}
    </tbody>
  </table>
);

// rows per page of the browser, first one in the list is not the default - see defaultPerPage
const perPageOptions = [20, 50, 100, 200, 400];

const defaultPerPage = 50;

// bottom tabs, order = order on the screen (index of the tab = index in the list)
const bottomTabs = ["section", "browse"] as const;

/**
 * State kept in the url (queryparams skill, pages/queryparams/), defaults are not written:
 *   ?u=56 / ?r=56   id opened with the page - read once by Main, rewritten by radio u= / r= (pushState, no reload)
 *   ?t=browse       open bottom tab: section (default) | browse
 *   ?n=100          rows per page of "all urls": 20 | 50 (default) | 100 | 200 | 400
 *   ?o=1            order of "all urls": 1 = reverse (newest first), default normal
 * history: "push" - back button of the browser undoes the change.
 */
const { useQueryParams: useUrlState } = createUseQueryParams({
  u: { default: "", key: "u", history: "push", encode: (value) => value, decode: (value) => value },
  r: { default: "", key: "r", history: "push", encode: (value) => value, decode: (value) => value },
  tab: {
    default: bottomTabs[0] as (typeof bottomTabs)[number],
    key: "t",
    history: "push",
    encode: (value) => value,
    decode: (value) => (value === "browse" ? "browse" : "section"),
  },
  perPage: {
    default: defaultPerPage,
    key: "n",
    history: "push",
    encode: (value) => String(value),
    // unknown value in the url: throw -> the library uses the default
    decode: (value) => {
      const n = Number(value);

      if (perPageOptions.includes(n)) {
        return n;
      }

      throw new Error(`not allowed rows per page: ${value}`);
    },
  },
  reverse: {
    default: false,
    key: "o",
    history: "push",
    encode: (value) => (value ? "1" : "0"),
    decode: (value) => value === "1",
  },
});

/**
 * Tab "all urls": every stored url page by page.
 * 1. rows per page (20 / 50 / 100 / 200 / 400) and order (normal: oldest id first, reverse: newest first) - radios,
 *    kept in the url (?n= / ?o=, see useUrlState), every change loads the first page again
 * 2. first page: list("urls", { limit, reverse }) + count("urls") for "page x of y"
 * 3. previous / next: list() with cursor before: page.prev / after: page.next
 * Rows presented by ResultsTable - the same table as search results of the editor.
 */
const UrlBrowser = ({ api, mode }: { api: Api; mode: Mode }) => {
  const { list, count } = api;

  // rows per page + order live in the url (?n= / ?o=)
  const { params: urlState, setParams: setUrlState } = useUrlState();

  const perPage = urlState.perPage;

  const reverse = urlState.reverse;

  // current page, undefined - not loaded yet
  const [page, setPage] = useState<{ rows: Row[]; next?: string; prev?: string } | undefined>(undefined);

  // counted by the buttons - cursor pagination itself has no page numbers
  const [pageNo, setPageNo] = useState(1);

  const [total, setTotal] = useState<number | undefined>(undefined);

  const [loading, setLoading] = useState(false);

  const [failure, setFailure] = useState<string | undefined>(undefined);

  const load = async (cursor: { after?: string; before?: string }, nextPageNo: number) => {
    setLoading(true);

    try {
      const result = await list("urls", { limit: perPage, reverse, ...cursor });

      setPage({
        rows: result.items
          .filter((item) => typeof item.value === "string")
          .map((item) => ({ id: item.key, url: item.value })),
        next: result.next,
        prev: result.prev,
      });

      setPageNo(nextPageNo);

      setFailure(undefined);
    } catch (e) {
      setFailure(errorText(e));
    } finally {
      setLoading(false);
    }
  };

  const loadFirst = async () => {
    await load({}, 1);

    try {
      setTotal(await count("urls"));
    } catch (e) {
      setFailure(errorText(e));
    }
  };

  useEffect(() => {
    loadFirst();
  }, [perPage, reverse]);

  const changePerPage = (value: number) => setUrlState({ perPage: value });

  const changeOrder = (value: boolean) => setUrlState({ reverse: value });

  const pages = total === undefined ? undefined : Math.max(1, Math.ceil(total / perPage));

  return (
    <>
      {/* rows per page in one line (layout in url.entry.css: .url-mode) */}
      <div className="radio-wrapper url-mode" data-testid="browse-per-page">
        {perPageOptions.map((value) => (
          <React.Fragment key={value}>
            <input
              type="radio"
              id={`url-per-page-${value}`}
              name="url-per-page"
              checked={perPage === value}
              onChange={() => changePerPage(value)}
              data-testid={`radio-per-page-${value}`}
            />
            <label htmlFor={`url-per-page-${value}`}>{value} rows</label>
          </React.Fragment>
        ))}
      </div>

      <div className="radio-wrapper url-mode" data-testid="browse-order">
        <input
          type="radio"
          id="url-order-normal"
          name="url-order"
          checked={!reverse}
          onChange={() => changeOrder(false)}
          data-testid="radio-order-normal"
        />
        <label htmlFor="url-order-normal">normal - oldest first</label>

        <input
          type="radio"
          id="url-order-reverse"
          name="url-order"
          checked={reverse}
          onChange={() => changeOrder(true)}
          data-testid="radio-order-reverse"
        />
        <label htmlFor="url-order-reverse">reverse - newest first</label>
      </div>

      <div className="url-buttons">
        <button
          type="button"
          className="secondary"
          disabled={!page?.prev || loading}
          onClick={() => load({ before: page?.prev }, pageNo - 1)}
          data-testid="button-browse-prev"
        >
          ‹ previous
        </button>
        <span data-testid="browse-info">
          page {pageNo}
          {pages === undefined ? "" : ` of ${pages}`}
          {total === undefined ? "" : ` - ${total} urls`}
          {loading ? " - loading..." : ""}
        </span>
        <button
          type="button"
          className="secondary"
          disabled={!page?.next || loading}
          onClick={() => load({ after: page?.next }, pageNo + 1)}
          data-testid="button-browse-next"
        >
          next ›
        </button>
        <button type="button" className="secondary" onClick={loadFirst} data-testid="button-browse-refresh">
          refresh
        </button>
      </div>

      {failure && (
        <alert-box type="caution" alert="Error" data-testid="alert-browse-failure">
          {failure}
        </alert-box>
      )}

      {page && page.rows.length === 0 && (
        <div className="url-info" data-testid="browse-empty">
          nothing stored yet
        </div>
      )}

      {page && page.rows.length > 0 && (
        <ResultsTable rows={page.rows} mode={mode} prefix="browse" tableTestid="browse-table" />
      )}
    </>
  );
};

/**
 * GET params as they were when the page was opened - read once, on purpose: later the page itself rewrites
 * ?u= <-> ?r= (radio u= / r=, pushState) and that must not switch the open page into redirect mode
 */
const initialParams = new URLSearchParams(location.search);

const initialRedirectId = initialParams.get("r");

const initialViewId = initialParams.get("u");

/**
 * Picks the mode by GET param, one useCustomState instance for the whole page
 */
const Main = () => {
  const api = useCustomState<UrlState>({ section });

  const { ready, error, signIn } = api;

  let content: React.ReactNode;

  if (error || !ready) {
    content = <CustomStateGate ready={ready} error={error} signIn={signIn} />;
  } else if (initialRedirectId !== null) {
    content = <Lookup api={api} id={initialRedirectId} redirect />;
  } else {
    // ?u=56: regular editor with "u=56" typed in - the usual id lookup shows the url in the results table
    content = <Editor api={api} initialText={initialViewId === null ? "" : `u=${initialViewId}`} />;
  }

  return (
    <div className="url-app gcp-css" data-testid="url-app">
      <h1>url shortener</h1>
      {content}
    </div>
  );
};

createRoot(document.getElementById("root") as HTMLElement).render(<Main />);

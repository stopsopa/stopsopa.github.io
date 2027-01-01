/**
 * Service "Icons": search of svg icons in all collections of Iconify + private library of picked icons.
 *
 * Why: the picker page of the `stopsopa_icons` skill (search -> look -> copy the name of the icon for AI) lives
 * only in the skill and opens as a temporary file. This is the same picker as a regular page of the project, with
 * a memory: an icon once picked is saved (symbol + search phrases + the svg itself) with useCustomState
 * (pages/CUSTOM_STATE.md, section "icons_library"). The svg is stored too, because Iconify has rate limits
 * (429 after a burst of requests) - the library never asks Iconify for anything.
 *
 * Tabs (pages/tabs/Tabs.tsx):
 *   - "Search"  - the picker of the skill (logic: ./iconify.ts). Works without signing in.
 *                 Card: click / "copy name" - symbol (e.g. "tabler:trash") to clipboard, "copy svg", "save".
 *                 Second source next to Iconify: own icons, collection "stopsopa:" (./stopsopa.ts), listed first.
 *                 Fetched live on every search, never cached, "explore" opens their own page.
 *   - "Explore" - all icons of one collection. Picked from the list of all collections or with the button "explore"
 *                 of a card. Next to it: filter by name, link to the page of the collection.
 *   - "Library" - icons saved in firebase, filtered locally by symbol and phrases. Copy name / svg, edit, delete.
 *
 *   - "ai.md"   - section "# stopsopa-icon" of ai.md (list of icons of a project, format of the stopsopa_icons
 *                 skill) assembled from all saved icons, in an editable textarea with a copy button above it.
 *
 * "save" / "edit" open a modal (lib/popover/PopoverModal.tsx) with: icon name (the symbol, read only - it is
 * the key of the record, saving the same icon again updates it), search phrases, preview of the icon.
 *
 * Stored tree: icons/<symbol> = SavedIcon. Symbols of Iconify are [a-z0-9-]:[a-z0-9-], so safe as firebase key.
 *
 * Url (pages/queryparams, configs below the imports): everything typed or selected is kept in the query string,
 * so a reload or a copied link opens the page in the same state:
 *   t - selected tab (back / forward of the browser walk through tabs)
 *   q - phrases of the search, ?q=trash,delete starts the search on load (as in the skill)
 *   n, c, l - filters of the found icons: name, collection, license
 *   s - collection of the tab "Explore", en - its filter by name
 *   f - filter of the library, d - directory of svg files of the tab "ai.md"
 *
 * Installed as an app the window has no address bar of the browser, so the page renders its own one at the top:
 * ./UrlBar.tsx (back, forward, the address, reload, copy; logic of typed addresses: ./urlBarAddress.ts).
 *
 * Installed as an app (PWA: manifest.webmanifest, "Install" in the address bar of Chrome): the app doesn't start
 * until a directory of the disk is picked (component DirectoryGate), and everything fetched from Iconify is cached
 * there: result of the search per phrase and the list of collections for 7 days, pictures forever (./dirCache.ts).
 * In a regular browser tab there is no gate and no cache - every search goes to Iconify.
 * The third tab: "Install" in a regular browser tab (button installing the app, component InstallTab), "Cache" in
 * the installed app (directory of the cache and the button to pick another one, component CacheTab).
 *
 * Opening the installed app from outside (terminal, AI - the stopsopa_icons skill does it): links of its own
 * protocol: the address of the page with "web+icons://" in the place of "https://<host>/" (./protocolLink.ts),
 * open "web+icons://pages/services/icons/index.html?q=trash,delete".
 * The window which is already open is reused ("launch_handler" of manifest.webmanifest).
 *
 * Clicks on cards are handled by one listener on the grid (data-action on buttons, data-id on the card):
 * there can be thousands of cards, this way they need no callbacks and React.memo keeps them from rerendering.
 */
import React, { memo, useEffect, useId, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import * as LZString from "lz-string";

import useCustomState from "../../useCustomState";
import CustomStateGate from "../../CustomStateGate";
import { Tabs, Tab } from "../../tabs/Tabs.tsx";
import { Modal } from "../../../lib/popover/PopoverModal.tsx";
import { activate } from "../../../lib/keys/keys.ts";
import KeybindingTip from "./KeybindingTip";
import UrlBar from "./UrlBar";
import { fuzzyFilter, fuzzyMatch } from "./fuzzy";
import { pageOfLink } from "./protocolLink";
import { createUseQueryParams } from "../../queryparams/react/useQueryParams.ts";

import "../../tabs/vanilla-tabs.css";
import "../../../lib/popover/popover.css";
import "./icons.entry.css";

import {
  API_LIMIT,
  ICONS_PER_REQUEST,
  PARALLEL,
  getJson,
  loadCollection,
  parsePhrases,
  prefixOf,
  score,
  searchAll,
  type IconifyCollections,
} from "./iconify";

// own icons, collection "stopsopa:" - loadSvgs() from here handles it and passes other collections to Iconify
import {
  STOPSOPA_LICENSE,
  STOPSOPA_PREFIX,
  isStopsopa,
  loadList,
  loadSvgs,
  searchList,
  stopsopaUrl,
  type StopsopaList,
} from "./stopsopa";

import {
  createDirCache,
  displayMode,
  isPwa,
  isSupported,
  permission,
  pickDirectory,
  restoreDirectory,
  type DirCache,
} from "./dirCache";

interface SavedIcon {
  /** symbol of the icon in Iconify: "tabler:trash" */
  id: string;
  /** phrases to find the icon in the library, separated by commas */
  phrases: string;
  /** the icon itself */
  svg: string;
  license: string;
  createdAt: string;
}

/**
 * Type of the whole tree stored in the section
 */
interface IconsState {
  icons?: Record<string, SavedIcon>;
}

const section = "icons_library";

// Started by a link of the protocol of the installed app (./protocolLink.ts):
//   open "web+icons://pages/services/icons/index.html?q=trash"
// The page the link points to is set here, before anything reads the url.
const pageFromLink = pageOfLink(location, "/pages/services/icons/");

if (pageFromLink !== null) {
  const target = `${pageFromLink.pathname}${pageFromLink.search}${pageFromLink.hash}`;

  if (pageFromLink.pathname === location.pathname) {
    history.replaceState(history.state, "", target);
  } else {
    // another file of the app: has to be loaded
    location.replace(target);
  }
}

// State kept in the url. One config per component: a component rerenders only when its own keys change.
const text = { encode: (value: string) => value, decode: (value: string) => value };

/** the last tab is "Install" in a regular browser tab and "Cache" in the installed app */
const TABS = ["search", "explore", "library", "aimd", "more"] as const;

type TabName = (typeof TABS)[number];

const { useQueryParams: useTabParams } = createUseQueryParams({
  tab: {
    default: "search" as TabName,
    key: "t",
    history: "push",
    encode: (value) => value,
    decode: (value) => (TABS.includes(value as TabName) ? (value as TabName) : "search"),
  },
});

const { useQueryParams: useSearchParams } = createUseQueryParams({
  query: { default: "", key: "q", fastChanging: true, ...text },
  name: { default: "", key: "n", fastChanging: true, ...text },
  collection: { default: "", key: "c", ...text },
  license: { default: "", key: "l", ...text },
});

const { useQueryParams: useExploreParams } = createUseQueryParams({
  set: { default: "", key: "s", ...text },
  name: { default: "", key: "en", fastChanging: true, ...text },
});

const { useQueryParams: useLibraryParams } = createUseQueryParams({
  filter: { default: "", key: "f", fastChanging: true, ...text },
});

const { useQueryParams: useAiMdParams } = createUseQueryParams({
  directory: { default: "svg", key: "d", fastChanging: true, ...text },
});

/** what the modal is opened with */
type Draft = Pick<SavedIcon, "id" | "phrases" | "svg" | "license">;

/** label: text of the tooltip shown above the anchor, "Copied" when not given */
type CopyFn = (text: string, anchor: HTMLElement | null, label?: string) => Promise<boolean>;

const UNKNOWN_LICENSE = "unknown license";

// Editor of svg files. It opens the svg given in the hash, packed with lz-string (as pages/queryparams does):
//   https://stopsopa.github.io/svg_editor/#<compressToEncodedURIComponent(svg)>
const SVG_EDITOR_URL = "https://stopsopa.github.io/svg_editor";

const editorLink = (svg: string) => `${SVG_EDITOR_URL}/#${LZString.compressToEncodedURIComponent(svg)}`;

// Button "explore" of own icons (collection "stopsopa:"): they are not in Iconify, their own page is opened.
function openStopsopaPage() {
  window.open(`${stopsopaUrl()}/`, "_blank", "noopener");
}

/**
 * Links in the top right corner, in the row of the buttons of the tabs.
 * Click doesn't open them: the address is copied, as "edit svg" of the cards does.
 */
function HeaderLinks({ copy }: { copy: CopyFn }) {
  const onClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    copy(e.currentTarget.href, e.currentTarget, "copied link");
  };

  const sources = (window as any).process?.env?.GITHUB_SOURCES_PREFIX;

  let custom: string | null = null;
  try {
    custom = `${stopsopaUrl()}/`;
  } catch (error) {
    console.error(error);
  }

  return (
    <div className="icons_links" data-testid="header-links">
      {sources && (
        <a
          href={`${sources}/tree/master/skills_search_other_too/stopsopa_icons`}
          target="_blank"
          rel="noreferrer"
          onClick={onClick}
          data-testid="header-link-skill"
        >
          skill
        </a>
      )}
      <a href={SVG_EDITOR_URL} target="_blank" rel="noreferrer" onClick={onClick} data-testid="header-link-svg-editor">
        svg_editor
      </a>
      {custom && (
        <a href={custom} target="_blank" rel="noreferrer" onClick={onClick} data-testid="header-link-list">
          custom icons
        </a>
      )}
    </div>
  );
}

// As <img> with a data URL, an icon can't run scripts or clash with ids of other icons.
const toSrc = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`;

/**
 * One listener for all cards of a grid: finds the card (data-id) and the pressed button (data-action).
 * Click on the card outside of the buttons = "name".
 */
function gridClick(e: React.MouseEvent, onAction: (action: string, id: string, anchor: HTMLElement | null) => void) {
  const target = e.target as HTMLElement;
  const card = target.closest<HTMLElement>("[data-id]");

  if (card) {
    const button = target.closest<HTMLElement>("[data-action]");
    const action = button?.dataset.action ?? "name";

    onAction(action, card.dataset.id as string, button ?? card.querySelector<HTMLElement>('[data-action="name"]'));
  }
}

type CardProps = {
  id: string;
  svg?: string;
  license: string;
  picked?: boolean;
  /** search tab: already in the library */
  saved?: boolean;
  /** library tab: phrases of the saved icon. Given = card of the library (edit / delete instead of save) */
  phrases?: string;
  /** search tab: phrases of an own icon ("stopsopa:"), from its svg.json */
  hint?: string;
  /** button opening the collection of the icon in the tab "Explore" */
  explorable?: boolean;
  /** "Filter by name": matched letters of the symbol are highlighted */
  query?: string;
  testid: string;
};

function Highlighted({ text, query }: { text: string; query: string }) {
  const positions = new Set(fuzzyMatch(text, query)?.positions);

  if (positions.size === 0) {
    return text;
  }

  return Array.from(text, (letter, i) =>
    positions.has(i) ? (
      <mark key={i} className="icons_match">
        {letter}
      </mark>
    ) : (
      letter
    )
  );
}

const Card = memo(function Card({ id, svg, license, picked, saved, phrases, hint, explorable, query = "", testid }: CardProps) {
  const src = svg ? toSrc(svg) : undefined;
  const library = typeof phrases === "string";

  // Link "edit svg": packing the svg of every card on render would be too expensive, so the real link is
  // built when the mouse (or focus, or a finger) gets to it - always before the click.
  const prepareEditorLink = (e: React.SyntheticEvent<HTMLAnchorElement>) => {
    if (svg) {
      e.currentTarget.href = editorLink(svg);
    }
  };

  return (
    <div className={`icons_card${picked ? " icons_picked" : ""}`} data-id={id} data-testid={`${testid}-${id}`}>
      <span className="icons_sizes">
        {[64, 24].map((size) => (
          <img key={size} alt="" height={size} style={{ maxWidth: `${size * 1.5}px` }} src={src} />
        ))}
      </span>
      <div className="icons_name" data-testid={`${testid}-name-${id}`}>
        <Highlighted text={id} query={query} />
      </div>
      {library && (
        <div className="icons_phrases" data-testid={`${testid}-phrases-${id}`}>
          {phrases}
        </div>
      )}
      {hint && (
        <div className="icons_phrases" data-testid={`${testid}-hint-${id}`}>
          {hint}
        </div>
      )}
      <span className="icons_license">{license}</span>
      <div className="icons_actions">
        <button type="button" className="secondary" data-action="name" data-testid={`${testid}-copy-name-${id}`}>
          copy name
        </button>
        <button type="button" className="secondary" data-action="svg" data-testid={`${testid}-copy-svg-${id}`}>
          copy svg
        </button>
        {explorable && (
          <button type="button" className="secondary" data-action="explore" data-testid={`${testid}-explore-${id}`}>
            explore
          </button>
        )}
        <a
          href={SVG_EDITOR_URL}
          target="_blank"
          rel="noreferrer"
          className="icons_editor_link"
          data-action="editor"
          onPointerEnter={prepareEditorLink}
          onPointerDown={prepareEditorLink}
          onFocus={prepareEditorLink}
          // the link is copied (listener of the grid, action "editor"), not opened
          onClick={(e) => e.preventDefault()}
          data-testid={`${testid}-edit-svg-${id}`}
        >
          edit svg
        </a>
        {library ? (
          <>
            <button type="button" className="secondary" data-action="edit" data-testid={`${testid}-edit-${id}`}>
              edit
            </button>
            <button
              type="button"
              className="secondary icons_red"
              data-action="delete"
              data-testid={`${testid}-delete-${id}`}
            >
              delete
            </button>
          </>
        ) : (
          <button type="button" className="secondary" data-action="save" data-testid={`${testid}-save-${id}`}>
            {saved ? "saved ✓" : "save"}
          </button>
        )}
      </div>
    </div>
  );
});

type SearchTabProps = {
  saved: Record<string, SavedIcon> | null;
  /** null: regular browser tab, nothing is cached */
  cache: DirCache | null;
  copy: CopyFn;
  onSave: (draft: Draft) => void;
  onExplore: (prefix: string) => void;
};

type PictureJob = { prefix: string; names: string[] };

type ClearButtonProps = { label: string; disabled: boolean; onClick: () => void; testid: string };

/** button with "X" next to filters, clearing them */
function ClearButton({ label, disabled, onClick, testid }: ClearButtonProps) {
  return (
    <button
      type="button"
      className="secondary icons_filter_clear"
      disabled={disabled}
      onClick={onClick}
      aria-label={label}
      data-testid={testid}
    >
      {/* plain X drawn by hand, inlined to follow the color of the text */}
      <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth="2.5"
          d="M6 6l12 12M18 6L6 18"
        />
      </svg>
    </button>
  );
}

/** list of collections of Iconify: from the cache directory when it is there */
async function loadCollections(cache: DirCache | null): Promise<IconifyCollections> {
  const cached = cache ? await cache.getCollections() : null;

  if (cached) {
    return cached;
  }

  const collections = await getJson("/collections");
  cache?.setCollections(collections).catch(console.error);

  return collections;
}

/**
 * Pictures of the cards of a grid: a card close to the viewport requests them, per collection, from the cache
 * directory first and from Iconify for the rest.
 * batchOf: which icons to load when a card of the collection shows up. Not given: only the cards which showed up.
 * NOTICE: the observer is created once, so it keeps functions of the first render: use only refs and setters there.
 */
function usePictures(
  cache: DirCache | null,
  saved: Record<string, SavedIcon> | null,
  visible: string[],
  batchOf?: (prefix: string) => string[]
) {
  const [svgs, setSvgs] = useState<Record<string, string>>({});

  const engine = useRef({
    requested: new Set<string>(),
    queue: [] as PictureJob[],
    workers: 0,
  }).current;

  const gridRef = useRef<HTMLDivElement>(null);
  const observerRef = useRef<IntersectionObserver | null>(null);

  async function pictureWorker() {
    engine.workers += 1;
    while (engine.queue.length) {
      const { prefix, names } = engine.queue.shift() as PictureJob;
      try {
        const found = await loadSvgs(prefix, names);
        // own icons are edited and expanded all the time: never cached
        if (prefix !== STOPSOPA_PREFIX) {
          cache?.addIcons(prefix, found);
        }
        setSvgs((prev) => ({ ...prev, ...found }));
      } catch (error) {
        console.error(error);
        // Allows another try on the next render, e.g. after a new search or a filter change.
        names.forEach((n) => engine.requested.delete(`${prefix}:${n}`));
      }
    }
    engine.workers -= 1;
  }

  async function request(prefix: string, ids: string[]) {
    let names = ids.filter((id) => engine.requested.has(id) === false).map((id) => id.slice(prefix.length + 1));
    // before the first await: the same icon is never requested twice
    names.forEach((n) => engine.requested.add(`${prefix}:${n}`));

    if (cache) {
      // pictures cached in the directory are shown at once, Iconify is asked only for the rest
      let shard: Record<string, string> = {};
      try {
        shard = await cache.getIcons(prefix);
      } catch (error) {
        // directory not readable (moved, access taken back): everything comes from Iconify
        console.error(error);
      }
      const found: Record<string, string> = {};
      names = names.filter((n) => {
        if (shard[n]) {
          found[`${prefix}:${n}`] = shard[n];
          return false;
        }
        return true;
      });
      if (Object.keys(found).length > 0) {
        setSvgs((prev) => ({ ...prev, ...found }));
      }
    }

    for (let i = 0; i < names.length; i += ICONS_PER_REQUEST) {
      engine.queue.push({ prefix, names: names.slice(i, i + ICONS_PER_REQUEST) });
    }
    while (engine.workers < PARALLEL && engine.queue.length > 0) {
      pictureWorker();
    }
  }

  // forget pictures which wait in the queue: their cards are gone
  function clearQueue() {
    engine.queue.forEach(({ prefix, names }) => names.forEach((n) => engine.requested.delete(`${prefix}:${n}`)));
    engine.queue = [];
  }

  useEffect(() => {
    observerRef.current = new IntersectionObserver(
      (entries) => {
        const ids = entries
          .filter((entry) => entry.isIntersecting)
          .map((entry) => (entry.target as HTMLElement).dataset.id as string);

        new Set(ids.map(prefixOf)).forEach((prefix) =>
          request(prefix, batchOf ? batchOf(prefix) : ids.filter((id) => prefixOf(id) === prefix))
        );
      },
      { rootMargin: "400px" }
    );

    return () => observerRef.current?.disconnect();
  }, []);

  // watch cards which still have no picture
  useEffect(() => {
    const observer = observerRef.current;
    if (observer && gridRef.current) {
      observer.disconnect();
      gridRef.current.querySelectorAll<HTMLElement>("[data-id]").forEach((card) => {
        if (engine.requested.has(card.dataset.id as string) === false) {
          observer.observe(card);
        }
      });
    }
  }, [visible]);

  // picture of one icon: loaded already, saved in the library, or fetched now
  async function svgOf(id: string): Promise<string | undefined> {
    const known = svgs[id] ?? saved?.[id]?.svg;
    if (known) {
      return known;
    }
    const prefix = prefixOf(id);
    const iconName = id.slice(prefix.length + 1);
    if (cache) {
      const shard = await cache.getIcons(prefix);
      if (shard[iconName]) {
        return shard[iconName];
      }
    }
    const found = await loadSvgs(prefix, [iconName]);
    if (prefix !== STOPSOPA_PREFIX) {
      cache?.addIcons(prefix, found);
    }
    setSvgs((prev) => ({ ...prev, ...found }));
    return found[id];
  }

  return { svgs, gridRef, svgOf, clearQueue };
}

type CardActionContext = {
  copy: CopyFn;
  svgOf: (id: string) => Promise<string | undefined>;
  setMessage: (message: string) => void;
  onSave: (svg: string) => void;
};

/**
 * Buttons "copy name", "copy svg" and "save" of an icon found in Iconify
 */
async function cardAction(action: string, id: string, anchor: HTMLElement | null, context: CardActionContext) {
  const { copy, svgOf, setMessage, onSave } = context;

  if (action === "name") {
    const copied = await copy(id, anchor);
    setMessage(copied ? `Copied ${id}.` : `Picked ${id}. Copying was blocked.`);
    return;
  }

  let svg: string | undefined;
  try {
    svg = await svgOf(id);
  } catch (error) {
    console.error(error);
  }
  if (svg === undefined) {
    setMessage(`Can't load the svg of ${id} from Iconify. Try again in a moment.`);
    return;
  }

  if (action === "svg") {
    const copied = await copy(svg, anchor);
    setMessage(copied ? `Copied svg of ${id}.` : `Copying of svg of ${id} was blocked.`);
  }

  // link "edit svg" of the card: not opened, its address is copied
  if (action === "editor") {
    const copied = await copy(editorLink(svg), anchor, "copied link");
    setMessage(copied ? `Copied link to the editor of ${id}.` : `Copying of the link of ${id} was blocked.`);
  }

  if (action === "save") {
    onSave(svg);
  }
}

type ExploreTabProps = Omit<SearchTabProps, "onExplore">;

/**
 * All icons of one collection
 */
function ExploreTab({ saved, cache, copy, onSave }: ExploreTabProps) {
  const { params, setParam } = useExploreParams();
  const { set, name } = params;

  const [collections, setCollections] = useState<IconifyCollections | null>(null);
  const [found, setFound] = useState<{ set: string; ids: string[] }>({ set: "", ids: [] });
  const [message, setMessage] = useState("");
  const [picked, setPicked] = useState("");

  const setId = useId();
  const nameId = useId();

  // ids of the previous collection are not shown while the next one is loading
  const ids = useMemo(() => (found.set === set ? found.ids : []), [found, set]);

  const visible = useMemo(() => {
    return fuzzyFilter(ids, name);
  }, [ids, name]);

  const pictures = usePictures(cache, saved, visible);
  const { svgs, gridRef } = pictures;

  // own icons (collection "stopsopa:", ./stopsopa.ts): not in Iconify, first on the list of collections.
  // Its svg.json - name of the icon: its phrases - is fetched live every time the collection is picked.
  const own = set === STOPSOPA_PREFIX;
  const [stopsopa, setStopsopa] = useState<StopsopaList>({});

  const info = collections?.[set];
  let homepage = info?.author?.url;
  let license = info?.license?.title ?? UNKNOWN_LICENSE;
  if (own) {
    license = STOPSOPA_LICENSE;
    try {
      homepage = `${stopsopaUrl()}/`;
    } catch (error) {
      console.error(error);
    }
  }

  useEffect(() => {
    (async () => {
      try {
        const data = await loadCollections(cache);
        setCollections(data);
      } catch (error) {
        console.error(error);
        setMessage("Can't reach Iconify. Check the connection and reload.");
      }
    })();
  }, []);

  useEffect(() => {
    let current = true;
    pictures.clearQueue();
    setPicked("");

    if (set) {
      setMessage("Loading…");
      (async () => {
        try {
          let list: string[] | null = null;
          if (own) {
            // never cached
            const data = await loadList();
            list = Object.keys(data)
              .sort()
              .map((iconName) => `${STOPSOPA_PREFIX}:${iconName}`);
            if (current) {
              setStopsopa(data);
            }
          } else {
            list = cache ? await cache.getSet(set) : null;
            if (list === null) {
              list = await loadCollection(set);
              cache?.setSet(set, list).catch(console.error);
            }
          }
          if (current) {
            setFound({ set, ids: list });
            setMessage("Click an icon to copy its name.");
          }
        } catch (error) {
          console.error(error);
          if (current) {
            setMessage(own ? `Can't load own icons (${set}:).` : `Can't load the collection ${set} from Iconify.`);
          }
        }
      })();
    } else {
      setMessage("Pick a collection.");
    }

    return () => {
      current = false;
    };
  }, [set]);

  const options = useMemo(
    () =>
      Object.entries(collections ?? {})
        .map(([prefix, item]) => [prefix, item.name ?? prefix])
        .sort((a, b) => a[1].localeCompare(b[1])),
    [collections]
  );

  function onAction(action: string, id: string, anchor: HTMLElement | null) {
    setPicked(id);
    cardAction(action, id, anchor, {
      copy,
      svgOf: pictures.svgOf,
      setMessage,
      onSave: (svg) =>
        onSave({
          id,
          svg,
          license,
          // own icon: its phrases from svg.json
          phrases:
            saved?.[id]?.phrases ??
            ((own && stopsopa[id.slice(id.indexOf(":") + 1)]) || id.slice(id.indexOf(":") + 1).replaceAll("-", " ")),
        }),
    });
  }

  return (
    <div className="icons_explore">
      <div className="gcp-css icons_header">
        <div className="icons_filters">
          <div className="input-wrapper">
            <select
              id={setId}
              value={set}
              onChange={(e) => setParam("set", e.target.value)}
              data-testid="explore-collection"
            >
              <option value=""></option>
              {/* own icons: first and highlighted */}
              <option value={STOPSOPA_PREFIX} className="icons_own_collection" data-testid="explore-collection-own">
                ★ {STOPSOPA_PREFIX} - own icons
              </option>
              {options.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <label htmlFor={setId}>Collection</label>
          </div>
          <div className="input-wrapper">
            <input
              type="text"
              id={nameId}
              value={name}
              onChange={(e) => setParam("name", e.target.value)}
              placeholder="e.g. outline"
              data-testid="explore-name"
            />
            <label htmlFor={nameId}>Filter by name</label>
          </div>
          {homepage && (
            <a href={homepage} target="_blank" rel="noreferrer" data-testid="explore-homepage">
              page of the collection
            </a>
          )}
        </div>
        <p className="icons_status" role="status" data-testid="explore-status">
          {visible.length} of {ids.length} icons. {set && `License: ${license}.`} {message}
        </p>
      </div>
      <div
        ref={gridRef}
        className="gcp-css icons_grid"
        data-testid="explore-grid"
        onClick={(e) => gridClick(e, onAction)}
      >
        {visible.map((id) => (
          <Card
            key={id}
            id={id}
            svg={svgs[id] ?? saved?.[id]?.svg}
            license={license}
            picked={picked === id}
            saved={Boolean(saved?.[id])}
            hint={own ? stopsopa[id.slice(id.indexOf(":") + 1)] : undefined}
            query={name}
            testid="explore"
          />
        ))}
      </div>
    </div>
  );
}

/**
 * The picker of the stopsopa_icons skill
 */
function SearchTab({ saved, cache, copy, onSave, onExplore }: SearchTabProps) {
  const { params, setParam, setParams } = useSearchParams();
  const { query, name, collection, license } = params;
  const setQuery = (value: string) => setParam("query", value);
  const setName = (value: string) => setParam("name", value);
  const setCollection = (value: string) => setParam("collection", value);
  const setLicense = (value: string) => setParam("license", value);
  const [ids, setIds] = useState<string[]>([]); // found icons, sorted
  const [collections, setCollections] = useState<IconifyCollections | null>(null);
  const [message, setMessage] = useState("Type a phrase to search.");
  const [picked, setPicked] = useState("");

  // state of the search which doesn't render anything by itself
  const engine = useRef({
    searchId: 0,
    phrases: [] as string[],
    icons: new Set<string>(),
    collections: null as IconifyCollections | null,
    timer: null as ReturnType<typeof setTimeout> | null,
  }).current;

  // own icons (collection "stopsopa:"): svg.json of the last search - name of the icon: its phrases
  const [stopsopa, setStopsopa] = useState<StopsopaList>({});
  const hintOf = (id: string) => (isStopsopa(id) ? stopsopa[id.slice(STOPSOPA_PREFIX.length + 1)] : undefined);

  const queryId = useId();
  const nameId = useId();
  const collectionId = useId();
  const licenseId = useId();

  const licenseOf = (id: string) =>
    isStopsopa(id) ? STOPSOPA_LICENSE : (collections?.[prefixOf(id)]?.license?.title ?? UNKNOWN_LICENSE);

  async function start(text: string) {
    const searchId = ++engine.searchId;
    const phrases = parsePhrases(text);
    engine.phrases = phrases;
    engine.icons = new Set();
    pictures.clearQueue();
    setIds([]);
    setPicked("");

    if (phrases.length === 0) {
      setMessage("Type a phrase to search.");
      return;
    }
    setMessage("Searching…");

    if (engine.collections === null) {
      try {
        engine.collections = await loadCollections(cache);
        setCollections(engine.collections);
      } catch (error) {
        console.error(error);
        setMessage("Can't reach Iconify. Check the connection and search again.");
        return;
      }
    }

    const flush = () => {
      engine.timer = null;
      if (searchId === engine.searchId) {
        // own icons first
        setIds(
          [...engine.icons].sort(
            (a, b) =>
              Number(isStopsopa(b)) - Number(isStopsopa(a)) ||
              score(a, phrases) - score(b, phrases) ||
              a.localeCompare(b)
          )
        );
      }
    };

    // Own icons: the list is always fetched live, never from the cache. Not awaited: Iconify is searched meanwhile.
    let stopsopaFailed = false;
    const stopsopaSearch = (async () => {
      try {
        const list = await loadList();
        if (searchId === engine.searchId) {
          setStopsopa(list);
          searchList(list, phrases).forEach((icon) => engine.icons.add(icon));
          flush();
        }
      } catch (error) {
        console.error(error);
        stopsopaFailed = true;
      }
    })();

    // phrases with a valid result in the directory are not searched in Iconify at all
    const fromCache: string[] = [];
    const cachedCapped: string[] = [];
    const toFetch: string[] = [];
    for (const phrase of phrases) {
      const entry = cache ? await cache.getSearch(phrase) : null;
      if (entry) {
        fromCache.push(phrase);
        cachedCapped.push(...entry.capped);
        entry.ids.forEach((icon) => engine.icons.add(icon));
      } else {
        toFetch.push(phrase);
      }
    }
    if (searchId !== engine.searchId) {
      return;
    }
    if (fromCache.length > 0) {
      flush();
    }

    const perPhrase = new Map<string, Set<string>>(toFetch.map((phrase) => [phrase, new Set<string>()]));

    const result = await searchAll(
      toFetch,
      Object.keys(engine.collections as IconifyCollections),
      (found, phrase) => {
        found.forEach((icon) => {
          engine.icons.add(icon);
          perPhrase.get(phrase)?.add(icon);
        });
        // Batches arrive many times per second, so rendering is grouped.
        engine.timer ??= setTimeout(flush, 400);
      },
      () => searchId === engine.searchId
    );

    await stopsopaSearch;

    if (searchId === engine.searchId) {
      if (cache) {
        // only complete results: the search was not interrupted (checked above) and no request of the phrase failed
        for (const phrase of toFetch) {
          if (result.failedPhrases.has(phrase) === false) {
            const capped = result.capped.filter((item) => item.endsWith(` (${phrase})`));
            cache.setSearch(phrase, [...(perPhrase.get(phrase) as Set<string>)], capped).catch(console.error);
          }
        }
      }

      result.capped.push(...cachedCapped);

      let text = "Click an icon to copy its name.";
      if (fromCache.length > 0) {
        text += ` From cache: ${fromCache.join(", ")}.`;
      }
      if (result.capped.length) {
        text += ` Only the first ${API_LIMIT} shown from: ${result.capped.join(", ")}.`;
      }
      if (result.failed) {
        text += ` ${result.failed} requests failed, so some icons may be missing. Search again to retry.`;
      }
      if (stopsopaFailed) {
        text += ` Can't load own icons (${STOPSOPA_PREFIX}:).`;
      }
      setMessage(text);
      if (engine.timer) {
        clearTimeout(engine.timer);
      }
      flush();
    }
  }

  // options of the selects: only what was found
  const collectionOptions = useMemo(() => {
    const map = new Map(ids.map((id) => [prefixOf(id), collections?.[prefixOf(id)]?.name ?? prefixOf(id)]));
    // own icons ("stopsopa:") are rendered separately: first and highlighted
    map.delete(STOPSOPA_PREFIX);
    return [...map].sort((a, b) => a[1].localeCompare(b[1]));
  }, [ids, collections]);

  const licenseOptions = useMemo(() => [...new Set(ids.map(licenseOf))].sort(), [ids, collections]);

  const visible = useMemo(() => {
    return fuzzyFilter(ids, name).filter(
      (id) =>
        (collection === "" || prefixOf(id) === collection) &&
        (license === "" || licenseOf(id) === license)
    );
  }, [ids, collections, name, collection, license]);

  // a card close to the viewport requests all missing pictures of its collection, not only of the cards in view
  const pictures = usePictures(cache, saved, visible, (prefix) =>
    [...engine.icons].filter((id) => prefixOf(id) === prefix)
  );
  const { svgs, gridRef } = pictures;

  useEffect(() => {
    if (query) {
      start(query);
    }
  }, []);

  function onAction(action: string, id: string, anchor: HTMLElement | null) {
    setPicked(id);

    if (action === "explore") {
      if (isStopsopa(id)) {
        openStopsopaPage();
      } else {
        onExplore(prefixOf(id));
      }
    } else {
      cardAction(action, id, anchor, {
        copy,
        svgOf: pictures.svgOf,
        setMessage,
        onSave: (svg) =>
          onSave({
            id,
            svg,
            license: licenseOf(id),
            // own icon: its phrases from svg.json
            phrases: saved?.[id]?.phrases ?? (hintOf(id) || engine.phrases.join(", ")),
          }),
      });
    }
  }

  return (
    <div className="icons_search">
      <div className="gcp-css icons_header">
        <form
          data-testid="icon-search-form"
          onSubmit={(e) => {
            e.preventDefault();
            start(query);
          }}
        >
          <div className="input-wrapper">
            <input
              type="text"
              id={queryId}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="trash, delete, bin"
              data-testid="icon-search-query"
            />
            <label htmlFor={queryId}>Phrases, separated by commas</label>
          </div>
          <button type="submit" data-testid="icon-search-submit">
            Search
          </button>
        </form>
        <div className="icons_filters">
          <div className="input-wrapper">
            <input
              type="text"
              id={nameId}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. outline"
              data-testid="icon-filter-name"
            />
            <label htmlFor={nameId}>Filter by name</label>
          </div>
          {/* The empty first option means "all": gcp-css then shows the label inside the field. */}
          <div className="input-wrapper">
            <select
              id={collectionId}
              value={collection}
              onChange={(e) => setCollection(e.target.value)}
              data-testid="icon-filter-collection"
            >
              <option value=""></option>
              {ids.some(isStopsopa) && (
                <option
                  value={STOPSOPA_PREFIX}
                  className="icons_own_collection"
                  data-testid="icon-filter-collection-own"
                >
                  @{STOPSOPA_PREFIX}
                </option>
              )}
              {collectionOptions.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <label htmlFor={collectionId}>Collection</label>
          </div>
          <div className="input-wrapper">
            <select
              id={licenseId}
              value={license}
              onChange={(e) => setLicense(e.target.value)}
              data-testid="icon-filter-license"
            >
              <option value=""></option>
              {licenseOptions.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
            <label htmlFor={licenseId}>License</label>
          </div>
          <ClearButton
            label="clear all filters"
            disabled={name === "" && collection === "" && license === ""}
            onClick={() => setParams({ name: "", collection: "", license: "" })}
            testid="icon-filters-clear"
          />
        </div>
        <p className="icons_status" role="status" data-testid="icon-status">
          {visible.length} of {ids.length} icons. {message}
        </p>
      </div>
      <div ref={gridRef} className="gcp-css icons_grid" data-testid="icon-grid" onClick={(e) => gridClick(e, onAction)}>
        {visible.map((id) => (
          <Card
            key={id}
            id={id}
            svg={svgs[id] ?? saved?.[id]?.svg}
            license={licenseOf(id)}
            picked={picked === id}
            saved={Boolean(saved?.[id])}
            hint={hintOf(id)}
            explorable
            query={name}
            testid="icon"
          />
        ))}
      </div>
    </div>
  );
}

type LibraryTabProps = {
  saved: Record<string, SavedIcon> | null;
  copy: CopyFn;
  onEdit: (draft: Draft) => void;
  onDelete: (id: string) => Promise<void>;
  onExplore: (prefix: string) => void;
};

/**
 * Icons saved in firebase
 */
function LibraryTab({ saved, copy, onEdit, onDelete, onExplore }: LibraryTabProps) {
  const { params, setParam } = useLibraryParams();
  const filter = params.filter;
  const setFilter = (value: string) => setParam("filter", value);
  const [picked, setPicked] = useState("");
  const [toDelete, setToDelete] = useState("");
  const [message, setMessage] = useState("");

  const confirmRef = useRef<HTMLDivElement>(null);
  const filterRef = useRef<HTMLInputElement>(null);

  const filterId = useId();

  if (saved === null) {
    return <div data-testid="library-loading">Loading the library…</div>;
  }

  const all = Object.values(saved).sort((a, b) => a.id.localeCompare(b.id));

  // every word of the filter has to be in the symbol or in the phrases
  const words = filter
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean);
  const visible = all.filter((icon) => {
    const text = `${icon.id} ${icon.phrases}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });

  function closeConfirm() {
    confirmRef.current?.hidePopover();
  }

  async function onAction(action: string, id: string, anchor: HTMLElement | null) {
    const icon = (saved as Record<string, SavedIcon>)[id];
    setPicked(id);

    if (action === "name") {
      const copied = await copy(id, anchor);
      setMessage(copied ? `Copied ${id}.` : `Picked ${id}. Copying was blocked.`);
    }

    if (action === "svg") {
      const copied = await copy(icon.svg, anchor);
      setMessage(copied ? `Copied svg of ${id}.` : `Copying of svg of ${id} was blocked.`);
    }

    if (action === "explore") {
      if (isStopsopa(id)) {
        openStopsopaPage();
      } else {
        onExplore(prefixOf(id));
      }
    }

    // link "edit svg": not opened, its address is copied
    if (action === "editor") {
      const copied = await copy(editorLink(icon.svg), anchor, "copied link");
      setMessage(copied ? `Copied link to the editor of ${id}.` : `Copying of the link of ${id} was blocked.`);
    }

    if (action === "edit") {
      onEdit({ id, svg: icon.svg, license: icon.license, phrases: icon.phrases });
    }

    if (action === "delete") {
      setToDelete(id);
      // @ts-ignore - "source" (the element the popover is positioned to) is newer than the types of the project
      confirmRef.current?.showPopover({ source: anchor });
      // not a button: "delete" pressed with Enter held down would confirm at once. Out of the filter: Enter works
      confirmRef.current?.focus();
    }
  }

  return (
    <div className="icons_library">
      <div className="gcp-css icons_header">
        <div className="icons_filter_row">
          <div className="input-wrapper">
            <input
              ref={filterRef}
              type="text"
              id={filterId}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="e.g. trash"
              data-testid="library-filter"
            />
            <label htmlFor={filterId}>Search saved icons by name or phrase</label>
          </div>
          <ClearButton
            label="clear the filter"
            disabled={filter === ""}
            onClick={() => {
              setFilter("");
              filterRef.current?.focus();
            }}
            testid="library-filter-clear"
          />
        </div>
        <p className="icons_status" role="status" data-testid="library-status">
          {visible.length} of {all.length} saved icons. {message}
        </p>
      </div>
      <div className="gcp-css icons_grid" data-testid="library-grid" onClick={(e) => gridClick(e, onAction)}>
        {visible.map((icon) => (
          <Card
            key={icon.id}
            id={icon.id}
            svg={icon.svg}
            license={icon.license}
            phrases={icon.phrases}
            picked={picked === icon.id}
            explorable
            testid="library"
          />
        ))}
      </div>

      {/* confirmation of delete, one for all cards - next to the pressed "delete", click outside and Esc mean "no" */}
      <div
        ref={confirmRef}
        popover="auto"
        tabIndex={-1}
        data-popover
        className="top-left icons_confirm gcp-css"
        data-testid="library-delete-confirm"
      >
        <p>
          Remove <b>{toDelete}</b> from the library?
        </p>
        <div className="icons_confirm_buttons">
          <KeybindingTip shortcut="escape">
            <button
              type="button"
              className="secondary"
              data-keybinding="escape"
              onClick={closeConfirm}
              data-testid="library-delete-no"
            >
              no
            </button>
          </KeybindingTip>{" "}
          <KeybindingTip shortcut="enter">
            <button
              type="button"
              className="icons_red"
              data-keybinding="enter"
              onClick={async () => {
                closeConfirm();
                try {
                  await onDelete(toDelete);
                  setMessage(`Removed ${toDelete}.`);
                } catch (error) {
                  console.error(error);
                  setMessage(`Removing of ${toDelete} failed: ${String(error)}`);
                }
              }}
              data-testid="library-delete-yes"
            >
              yes, delete
            </button>
          </KeybindingTip>
        </div>
      </div>
    </div>
  );
}

type AiMdTabProps = {
  saved: Record<string, SavedIcon> | null;
  copy: CopyFn;
};

/**
 * Section "# stopsopa-icon" of ai.md assembled from every saved icon, ready to paste into ai.md of a project.
 * Format (stopsopa_icons skill): - [phrases](<directory>/<prefix>-<name>.svg) `<prefix>:<name>`
 */
function AiMdTab({ saved, copy }: AiMdTabProps) {
  const { params, setParam } = useAiMdParams();
  const directory = params.directory;
  const setDirectory = (value: string) => setParam("directory", value);
  // content of the textarea: the generated list, free to edit by hand before copying
  const [value, setValue] = useState("");
  // Icon under the mouse - as a row of the textarea or as its preview on the right: both are highlighted.
  // row: index of the hovered row of the textarea, null when the preview is hovered (then first row with that id)
  const [hovered, setHovered] = useState<{ id: string; row: number | null } | null>(null);
  // pictures of icons present in the textarea but not in the library (pasted list), null = Iconify doesn't have it
  const [fetched, setFetched] = useState<Record<string, string | null>>({});

  const directoryId = useId();
  const textId = useId();

  // as in ai.md: relative to the root of the project, without leading "/" or "./" and without "/" at the end
  const dir = directory
    .trim()
    .replace(/^(\.?\/)+/, "")
    .replace(/\/+$/, "");

  const lines = Object.values(saved ?? {})
    .map((icon) => {
      const file = `${icon.id.replace(":", "-")}.svg`;
      return `- [${icon.phrases}](${dir ? `${dir}/` : ""}${file}) \`${icon.id}\``;
    })
    .sort((a, b) => a.localeCompare(b)); // rows in alphabetical order: by phrases, a row starts with them

  const text = [
    "# stopsopa-icon",
    "",
    `Directory where to copy icon svg files in this project is \`${dir}\``,
    "",
    ...lines,
    "",
  ].join("\n");

  // the list changed (icon saved / edited / removed, another directory): the textarea starts from it again,
  // edits made by hand are dropped
  useEffect(() => {
    setValue(text);
  }, [text]);

  // The textarea is the source of truth of the previews on the right: one per row with an id, in order of the rows.
  // The id is read from the row itself (`prefix:name` at its end) - so a pasted or edited list is rendered too.
  const idOfRow = (row: string | undefined) => row?.match(/`([a-z0-9-]+:[a-z0-9._:-]+)`\s*$/i)?.[1] ?? null;
  const rows = value.split("\n");
  const ids = [...new Set(rows.map(idOfRow).filter((id): id is string => id !== null))];
  const missing = ids.filter((id) => !saved?.[id] && !(id in fetched));
  const missingKey = missing.join(" ");

  // icons not in the library are loaded from Iconify, after a pause in typing
  useEffect(() => {
    if (saved === null || missing.length === 0) {
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      const groups: Record<string, string[]> = {};
      for (const id of missing) {
        (groups[prefixOf(id)] ??= []).push(id.slice(id.indexOf(":") + 1));
      }
      const result: Record<string, string | null> = {};
      await Promise.all(
        Object.entries(groups).map(async ([prefix, names]) => {
          let found: Record<string, string> = {};
          try {
            found = await loadSvgs(prefix, names);
          } catch (e) {
            // unknown collection: all its icons stay "not found"
          }
          for (const name of names) {
            result[`${prefix}:${name}`] = found[name] ?? null;
          }
        }),
      );
      if (!cancelled) {
        setFetched((current) => ({ ...current, ...result }));
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [missingKey, saved === null]);

  if (saved === null) {
    return <div data-testid="aimd-loading">Loading the library…</div>;
  }

  // Rows of the textarea never wrap (white-space: pre), so the row under the mouse comes from its Y position.
  const onTextMouseMove = (e: React.MouseEvent<HTMLTextAreaElement>) => {
    const textarea = e.currentTarget;
    const style = getComputedStyle(textarea);
    const rect = textarea.getBoundingClientRect();
    const y = e.clientY - rect.top - textarea.clientTop - parseFloat(style.paddingTop) + textarea.scrollTop;
    const row = Math.floor(y / parseFloat(style.lineHeight));
    const id = idOfRow(rows[row]);
    setHovered(id ? { id, row } : null);
  };

  // The row is highlighted by background of the textarea itself (css: one stripe moved to --icons-aimd-row),
  // so nothing is selected and focus / caret are not touched.
  const hoveredRow = hovered ? (hovered.row ?? rows.findIndex((row) => idOfRow(row) === hovered.id)) : -1;

  return (
    <div className="gcp-css icons_aimd" data-testid="aimd">
      <div className="icons_aimd_bar">
        <button
          type="button"
          className="icons_aimd_copy"
          onClick={(e) => copy(value, e.currentTarget)}
          data-testid="aimd-copy"
        >
          {/* svg/coolicons-copy.svg - coolicons:copy (list of icons of the project: ai.md), inlined to follow the color of the text */}
          <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M3 9a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm4-6h12a2 2 0 0 1 2 2v12"
            />
          </svg>
          copy
        </button>
        <div className="input-wrapper">
          <input
            type="text"
            id={directoryId}
            placeholder=" "
            value={directory}
            onChange={(e) => setDirectory(e.target.value)}
            data-testid="aimd-directory"
          />
          <label htmlFor={directoryId}>Directory of svg files in the project</label>
        </div>
      </div>
      <div className="icons_aimd_columns">
        <div className="input-wrapper">
          <textarea
            id={textId}
            placeholder=" "
            rows={Math.max(8, value.split("\n").length + 1)}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onMouseMove={onTextMouseMove}
            onMouseLeave={() => setHovered(null)}
            spellCheck={false}
            style={hoveredRow < 0 ? undefined : ({ "--icons-aimd-row": hoveredRow } as React.CSSProperties)}
            data-testid="aimd-text"
          />
          <label htmlFor={textId}>ai.md - {lines.length} saved icons</label>
        </div>
        <div className="icons_aimd_icons" data-testid="aimd-icons">
          {ids.map((id) => {
            const svg = saved[id]?.svg ?? fetched[id];
            return (
              <div
                key={id}
                className={`icons_aimd_icon${hovered?.id === id ? " icons_aimd_icon_active" : ""}`}
                onMouseEnter={() => setHovered({ id, row: null })}
                onMouseLeave={() => setHovered(null)}
                onClick={(e) => copy(id, e.currentTarget, `copied ${id}`)}
                data-id={id}
                data-testid="aimd-icon"
              >
                {/* "?" - Iconify doesn't have it, "…" - still loading */}
                {svg ? <img alt={id} height={24} src={toSrc(svg)} /> : <span>{svg === null ? "?" : "…"}</span>}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

type SaveModalProps = {
  open: boolean;
  draft: Draft | null;
  /** already in the library: the form updates it */
  exists: boolean;
  /** false: not signed in, nothing can be saved */
  ready: boolean;
  onSubmit: (phrases: string) => Promise<void>;
  onClose: () => void;
};

/**
 * Form of one icon of the library: icon name (read only), search phrases, preview.
 * Stays mounted while closed (requirement of PopoverModal), driven by "open".
 */
function SaveModal({ open, draft, exists, ready, onSubmit, onClose }: SaveModalProps) {
  const [phrases, setPhrases] = useState("");
  const [invalid, setInvalid] = useState(false); // empty phrases were submitted
  const [failure, setFailure] = useState("");
  const [saving, setSaving] = useState(false);

  const phrasesRef = useRef<HTMLInputElement>(null);

  const nameId = useId();
  const phrasesId = useId();

  useEffect(() => {
    if (open && draft) {
      setPhrases(draft.phrases);
      setInvalid(false);
      setFailure("");
    }
  }, [open, draft]);

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();

    // Enter in a field gets here also when the button "save" is disabled
    if (saving || !ready) {
      return;
    }

    const value = parsePhrases(phrases).join(", ");

    if (value.length === 0) {
      setInvalid(true);
      phrasesRef.current?.focus();
      return;
    }

    setSaving(true);
    setFailure("");
    try {
      await onSubmit(value);
    } catch (error) {
      console.error(error);
      setFailure(`Saving failed: ${String(error)}`);
    }
    setSaving(false);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      onToggle={(isOpen) => {
        if (isOpen) {
          // the modal stays mounted, so autoFocus would work only once
          phrasesRef.current?.focus();
        }
      }}
      header={exists ? "Edit saved icon" : "Save icon to the library"}
      width="460px"
      // "class", not "className": Modal renders custom element <popover-modal> and passes this prop to it,
      // and React 18 writes className of a custom element as attribute "classname" (fixed in React 19)
      {...({ class: "gcp-css icons_modal" } as object)}
      data-testid="icon-save-modal"
      footer={
        <>
          <button type="button" className="secondary" onClick={onClose} data-testid="icon-save-cancel">
            cancel
          </button>
          <button type="button" onClick={() => submit()} disabled={saving || !ready} data-testid="icon-save-submit">
            {exists ? "update" : "save"}
          </button>
        </>
      }
    >
      <form onSubmit={submit} noValidate>
        {/* Enter in any field submits the form: with more than one field the browser does it only when the form
            has a submit button, and "save" is in the footer of the modal, outside of the form */}
        <button type="submit" hidden tabIndex={-1} aria-hidden="true" />
        <div className="icons_modal_preview" data-testid="icon-save-preview">
          {draft && [96, 48, 24].map((size) => <img key={size} alt="" height={size} src={toSrc(draft.svg)} />)}
        </div>
        <div className="input-wrapper">
          <input
            type="text"
            id={nameId}
            placeholder=" "
            value={draft?.id ?? ""}
            readOnly
            data-testid="icon-save-name"
          />
          <label htmlFor={nameId}>Icon name</label>
        </div>
        <div className="input-wrapper" data-error={invalid ? "" : undefined}>
          <input
            ref={phrasesRef}
            type="text"
            id={phrasesId}
            placeholder="trash, delete, bin"
            value={phrases}
            onChange={(e) => {
              setPhrases(e.target.value);
              setInvalid(false);
            }}
            aria-invalid={invalid ? "true" : undefined}
            data-testid="icon-save-phrases"
          />
          <label htmlFor={phrasesId}>Search phrases, separated by commas *</label>
          <div className="error" data-testid="icon-save-phrases-error">
            at least one phrase is required
          </div>
          <div className="helper-text">The icon is found in the library by these phrases and by its name</div>
        </div>
        {!ready && (
          <p className="icons_modal_failure" data-testid="icon-save-not-ready">
            Not signed in: open the tab "Library" and sign in to save icons.
          </p>
        )}
        {failure && (
          <p className="icons_modal_failure" data-testid="icon-save-failure">
            {failure}
          </p>
        )}
      </form>
    </Modal>
  );
}

// Installation of the page as an app. Chrome fires "beforeinstallprompt" once, when the page can be installed,
// possibly before React renders anything: so it is caught here, at the level of the module.
// The event is the only way to open the install dialog of the browser from a button of the page.
const install = {
  event: null as any, // BeforeInstallPromptEvent, not in the DOM types
  installed: false,
  listeners: new Set<() => void>(),
};

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault(); // no automatic banner of the browser, the button of the page opens the dialog
  install.event = event;
  install.listeners.forEach((listener) => listener());
});

window.addEventListener("appinstalled", () => {
  install.event = null;
  install.installed = true;
  install.listeners.forEach((listener) => listener());
});

/**
 * What the browser reports - to see why the page does or doesn't behave as the installed app
 */
function Environment() {
  return (
    <p className="icons_environment" data-testid="icon-environment">
      display mode: {displayMode()} | secure context: {window.isSecureContext ? "yes" : "no"} | access to directories:{" "}
      {isSupported() ? "yes" : "no"}
    </p>
  );
}

/**
 * Tab "Cache" - rendered only in the installed app
 */
function CacheTab({ cache, onChangeDirectory }: { cache: DirCache; onChangeDirectory: () => void }) {
  return (
    <div className="gcp-css icons_install" data-testid="icon-cache">
      <p>
        Cache directory: <b data-testid="icon-cache-directory">{cache.name}</b>
      </p>
      <p>
        Stored there: results of searches per phrase, lists of icons of collections and the list of collections (valid 7
        days), svg of every icon seen
        once (valid forever). To search a phrase in Iconify again before that time delete its file in directory
        "search". Picking another directory starts the search from scratch.
      </p>
      <button type="button" onClick={onChangeDirectory} data-testid="icon-cache-change">
        Pick another directory
      </button>
      <Environment />
    </div>
  );
}

/**
 * Tab "Install" - rendered only in a regular browser tab
 */
function InstallTab() {
  const [, setTick] = useState(0);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const listener = () => setTick((tick) => tick + 1);
    install.listeners.add(listener);
    return () => {
      install.listeners.delete(listener);
    };
  }, []);

  async function run() {
    const event = install.event;
    // the event can be used once: after a refusal the browser fires a new one (not always at once)
    install.event = null;
    setTick((tick) => tick + 1);
    try {
      await event.prompt();
      const choice = await event.userChoice;
      setMessage(choice.outcome === "accepted" ? "" : "Installation was cancelled.");
    } catch (error) {
      console.error(error);
      setMessage(`Installation failed: ${String(error)}`);
    }
  }

  return (
    <div className="gcp-css icons_install" data-testid="icon-install">
      <p>
        Installed as an app this page opens in its own window and keeps a cache in a directory of the disk picked on the
        first start: results of searches (for 7 days) and svg of every icon seen once, so Iconify is not asked for them
        again. In this browser tab nothing is cached.
      </p>
      {install.installed ? (
        <p data-testid="icon-install-done">Installed. Open the app "Icons" from the list of apps of the system.</p>
      ) : (
        <>
          <button type="button" onClick={run} disabled={install.event === null} data-testid="icon-install-button">
            Install app
          </button>
          {install.event === null && (
            <p data-testid="icon-install-unavailable">
              The browser doesn't offer the installation now: the app is already installed, the installation was just
              cancelled (reload the page), or the browser doesn't support it. In Chrome try the install icon at the
              right side of the address bar, or menu "Cast, save and share" - "Install page as app".
            </p>
          )}
        </>
      )}
      {message && <p data-testid="icon-install-message">{message}</p>}
      <Environment />
    </div>
  );
}

/** state of the directory of the cache. Regular browser tab: always "off" */
type DirectoryState =
  | { status: "off" } // regular browser tab: no cache
  | { status: "loading" } // checking the directory picked last time
  | { status: "unsupported" } // browser without the File System Access API
  | { status: "pick" } // no directory yet
  | { status: "allow"; handle: any } // directory known, the browser wants the permission to be confirmed
  | { status: "ready"; cache: DirCache; id: number }; // id: changes with every picked directory

/**
 * Directory of the cache (./dirCache.ts): needed only when the page runs installed as an app.
 */
function useDirectory() {
  const [state, setState] = useState<DirectoryState>(() => {
    if (isPwa()) {
      return isSupported() ? { status: "loading" } : { status: "unsupported" };
    }
    return { status: "off" };
  });
  const [failure, setFailure] = useState("");

  async function use(handle: any, ask: boolean) {
    const granted = await permission(handle, ask);
    if (granted) {
      setState({ status: "ready", cache: createDirCache(handle), id: Date.now() });
    } else {
      setState({ status: "allow", handle });
    }
  }

  useEffect(() => {
    if (state.status === "loading") {
      (async () => {
        try {
          const handle = await restoreDirectory();
          if (handle) {
            await use(handle, false);
          } else {
            setState({ status: "pick" });
          }
        } catch (error) {
          console.error(error);
          setState({ status: "pick" });
        }
      })();
    }
  }, []);

  // both need a click of the user: the browser shows its own dialog
  async function pick() {
    setFailure("");
    try {
      const handle = await pickDirectory();
      await use(handle, true);
    } catch (error: any) {
      // AbortError: the picker was closed, nothing changes
      if (error?.name !== "AbortError") {
        console.error(error);
        setFailure(String(error));
      }
    }
  }

  async function allow() {
    setFailure("");
    try {
      if (state.status === "allow") {
        await use(state.handle, true);
      }
    } catch (error) {
      console.error(error);
      setFailure(String(error));
    }
  }

  return { state, failure, pick, allow };
}

type DirectoryGateProps = {
  state: DirectoryState;
  failure: string;
  pick: () => void;
  allow: () => void;
};

/**
 * Screen shown instead of the app while the installed app has no directory for its cache
 */
function DirectoryGate({ state, failure, pick, allow }: DirectoryGateProps) {
  return (
    <div className="gcp-css icons_gate" data-testid="icon-directory-gate">
      <h1>Icons</h1>
      {state.status === "loading" && <p>Checking the cache directory…</p>}
      {state.status === "unsupported" && (
        <p data-testid="icon-directory-unsupported">
          This browser can't work with directories of the disk (File System Access API), and the installed app needs one
          for its cache. Use Chrome or Edge on a desktop, or open the page in a regular browser tab.
        </p>
      )}
      {state.status === "pick" && (
        <>
          <p>
            Pick a directory for the cache. Results of searches (for 7 days) and svg of every icon seen once are stored
            there, so Iconify is not asked for them again. The app doesn't start without it.
          </p>
          <button type="button" onClick={pick} data-testid="icon-directory-pick">
            Pick directory
          </button>
        </>
      )}
      {state.status === "allow" && (
        <>
          <p>
            The browser needs the access to the cache directory <b>{state.handle.name}</b> to be confirmed again.
          </p>
          <button type="button" onClick={allow} data-testid="icon-directory-allow">
            Allow access
          </button>{" "}
          <button type="button" className="secondary" onClick={pick} data-testid="icon-directory-pick">
            Pick another directory
          </button>
        </>
      )}
      {failure && (
        <p className="icons_gate_failure" data-testid="icon-directory-failure">
          {failure}
        </p>
      )}
    </div>
  );
}

const Main = () => {
  const directory = useDirectory();

  if (directory.state.status === "off" || directory.state.status === "ready") {
    const cache = directory.state.status === "ready" ? directory.state.cache : null;
    const id = directory.state.status === "ready" ? directory.state.id : 0;

    // key: another directory = fresh state of the search (pictures and results belong to the old cache)
    return <App key={id} cache={cache} onChangeDirectory={directory.pick} />;
  }

  return <DirectoryGate {...directory} />;
};

type AppProps = {
  cache: DirCache | null;
  onChangeDirectory: () => void;
};

const App = ({ cache, onChangeDirectory }: AppProps) => {
  const [saved, setSaved] = useState<Record<string, SavedIcon> | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [modal, setModal] = useState(false);

  const copiedRef = useRef<HTMLDivElement>(null);
  const copiedState = useRef({
    anchor: null as HTMLElement | null,
    timer: null as ReturnType<typeof setTimeout> | null,
  }).current;

  const { error, ready, get, set, del, signIn } = useCustomState<IconsState>({ section });

  const { params, setParam } = useTabParams();
  const { setParam: setExploreParam } = useExploreParams();

  // shortcuts of the page: elements with data-keybinding, they work only while visible
  useEffect(() => activate(), []);

  useEffect(() => {
    if (ready) {
      (async () => {
        const data = await get("icons");
        setSaved(data || {});
      })();
    }
  }, [ready]);

  // copies and shows "Copied" above the anchor (the pressed button). JS moves the anchor name to it.
  const copy: CopyFn = async (text, anchor, label = "Copied") => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return false;
    }

    const tooltip = copiedRef.current;
    if (tooltip && anchor) {
      if (copiedState.timer) {
        clearTimeout(copiedState.timer);
      }
      tooltip.hidePopover();
      copiedState.anchor?.style.removeProperty("anchor-name");
      copiedState.anchor = anchor;
      tooltip.textContent = label;
      anchor.style.setProperty("anchor-name", "--icons-copied");
      tooltip.showPopover();
      copiedState.timer = setTimeout(() => tooltip.hidePopover(), 1500);
    }
    return true;
  };

  function openModal(icon: Draft) {
    setDraft(icon);
    setModal(true);
  }

  async function save(phrases: string) {
    const icon = draft as Draft;

    const data: SavedIcon = {
      id: icon.id,
      phrases,
      svg: icon.svg,
      license: icon.license,
      createdAt: saved?.[icon.id]?.createdAt ?? new Date().toISOString(),
    };

    await set({ key: ["icons", icon.id], data });

    setSaved((prev) => ({ ...(prev || {}), [icon.id]: data }));
    setModal(false);
  }

  async function remove(id: string) {
    await del(["icons", id]);

    setSaved((prev) => {
      const next = { ...(prev || {}) };
      delete next[id];
      return next;
    });
  }

  function explore(prefix: string) {
    // first the collection: the change of the tab is the one which adds the entry of the history
    setExploreParam("name", "");
    setExploreParam("set", prefix);
    setParam("tab", "explore");
    window.scrollTo(0, 0);
  }

  const count = saved ? Object.keys(saved).length : 0;

  return (
    <div className="icons_app">
      <HeaderLinks copy={copy} />
      <Tabs index={TABS.indexOf(params.tab)} onChange={(index) => setParam("tab", TABS[index])}>
        <Tab label="Search" buttonProps={{ "data-testid": "icons-tab-search" }}>
          <SearchTab saved={saved} cache={cache} copy={copy} onSave={openModal} onExplore={explore} />
        </Tab>
        {/* lazy: nothing is asked from Iconify until the tab is opened */}
        <Tab label="Explore" lazy buttonProps={{ "data-testid": "icons-tab-explore" }}>
          <ExploreTab saved={saved} cache={cache} copy={copy} onSave={openModal} />
        </Tab>
        <Tab label={`Library (${count})`} buttonProps={{ "data-testid": "icons-tab-library" }}>
          {error || !ready ? (
            <CustomStateGate ready={ready} error={error} signIn={signIn} />
          ) : (
            <LibraryTab saved={saved} copy={copy} onEdit={openModal} onDelete={remove} onExplore={explore} />
          )}
        </Tab>
        <Tab label="ai.md" buttonProps={{ "data-testid": "icons-tab-aimd" }}>
          {error || !ready ? (
            <CustomStateGate ready={ready} error={error} signIn={signIn} />
          ) : (
            <AiMdTab saved={saved} copy={copy} />
          )}
        </Tab>
        {/* cache === null: regular browser tab, not the installed app */}
        {cache === null ? (
          <Tab label="Install" buttonProps={{ "data-testid": "icons-tab-install" }}>
            <InstallTab />
          </Tab>
        ) : (
          <Tab label="Cache" buttonProps={{ "data-testid": "icons-tab-cache" }}>
            <CacheTab cache={cache} onChangeDirectory={onChangeDirectory} />
          </Tab>
        )}
      </Tabs>

      <SaveModal
        open={modal}
        draft={draft}
        exists={Boolean(draft && saved?.[draft.id])}
        ready={ready && !error}
        onSubmit={save}
        onClose={() => setModal(false)}
      />

      <div ref={copiedRef} popover="manual" className="icons_copied" data-testid="icon-copied-tooltip">
        Copied
      </div>
    </div>
  );
};

const appContainer = document.getElementById("root");
if (appContainer) {
  createRoot(appContainer).render(<Main />);
}

// The installed app has no address bar of the browser: the page renders its own one (./UrlBar.tsx),
// in a React root of its own, so it is there also while DirectoryGate is shown instead of the app.
const urlBarContainer = document.getElementById("icons_urlbar");
if (urlBarContainer && isPwa()) {
  // class: padding of <body> for the fixed bar (UrlBar.css)
  document.documentElement.classList.add("icons_urlbar_on");
  createRoot(urlBarContainer).render(<UrlBar />);
}

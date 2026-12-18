/**
 * Side by side comparison of two fonts (pages/services/font_compare/index.html).
 *
 * Why: to judge a font it has to be seen in real UI (headings, text, forms, menus, dialogs), not only in
 * a pangram, and next to the alternative. The page renders the same set of canonical UI elements twice,
 * in two columns, and each column gets the font chosen in the fixed bar at the top.
 * Default for both columns is "no font": nothing is applied and the default font of the browser is visible.
 *
 * Bundled by esbuild to /dist/font_compare.entry.bundle.(js|css) (SERVICES_RULES.md, imports mode).
 *
 * Adding a font (no change in this file needed) = one record in fonts/fonts.json, then reload the page
 * or press "reload list":
 *   - from CDN (preferred, no files in the project):
 *       { "family": "<font-family declared by that css>", "css": "https://fonts.googleapis.com/css2?family=..." }
 *   - from local files (fonts not available on any CDN, e.g. commercial ones): create directory
 *     fonts/<dir>/ with font files and font.css with @font-face rules (urls relative to font.css):
 *       { "family": "<font-family from font.css>", "dir": "<dir>" }
 *   - native (installed with the operating system, nothing is loaded): no "css" and no "dir":
 *       { "family": "Georgia" }
 *     Generic keywords (system-ui, serif, ...) are allowed as "family" too.
 *   - the lists are grouped by that source: "Native" / "CDN" / "Local files"
 *   - optional in all: "name" (label on the list), "fallback" (families used after the font),
 *     "features" (value for font-feature-settings), "class" (css class in the integration snippet)
 *   Id of the font (value in the url) is "dir" when given, otherwise slug of "family".
 *
 * How it works:
 *   1. every section is rendered twice (side "a" and "b") from one template, ids get the side as suffix
 *   2. fonts/fonts.json is fetched (no cache) and both <select> are filled
 *   3. choosing a font loads its css - "css" url or fonts/<dir>/font.css - (once) and sets --fc-font-a / --fc-font-b on <html>,
 *      "no font" removes the variable (see font_compare.css)
 *      and the last section of the side (<ace-editor>, loaded in index.html) shows html needed to use
 *      that font on another page
 *   4. the choice is kept in the url: ?a=<dir>&b=<dir>
 *   5. popovers and modals are children of their column in the DOM, so they inherit its font even though
 *      they are displayed in the top layer
 */
// /css/gcp-css.css is not imported here on purpose: it must not go through esbuild (see its top comment),
// index.html loads it with <link>
import "../../../lib/popover/popover.css";
import "../../../lib/popover/popover.ts";
import "../../../lib/popover/modal.ts";
import "./font_compare.css";

type FontRecord = {
  family: string;
  // url of css with @font-face rules (CDN)
  css?: string;
  // local directory fonts/<dir>/ with font.css, used when there is no "css"
  dir?: string;
  // value for css font-feature-settings, e.g. "zero", "ss01"
  features?: string;
  // css class in the integration snippet, default: made from "family" (see fontClass())
  class?: string;
  name?: string;
  fallback?: string;
};

type Side = "a" | "b";

type Section = {
  title: string;
  html: (s: Side) => string;
};

type SourcePopover = HTMLElement & { showPopover(options?: { source?: HTMLElement }): void };

const NONE = "none";

const SIDES: Side[] = ["a", "b"];

const PANGRAM = "The quick brown fox jumps over the lazy dog";

const CITIES = [
  "Amsterdam",
  "Barcelona",
  "Berlin",
  "Gdańsk",
  "Kraków",
  "Lisbon",
  "London",
  "Los Angeles",
  "Łódź",
  "München",
  "New York",
  "Paris",
  "Poznań",
  "Prague",
  "Reykjavík",
  "São Paulo",
  "Tokyo",
  "Toronto",
  "Wrocław",
  "Zürich",
];

const FILES = ["report_2026.pdf", "photo_0142.jpg", "invoice-Q4.xlsx"];

/**
 * Today as YYYY-MM-DD in local time, initial value of the date field
 */
function today(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function calendar(s: Side): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  // monday first
  const offset = (new Date(year, month, 1).getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const head = now.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const pad = (n: number) => String(n).padStart(2, "0");

  let cells = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => `<span>${d}</span>`).join("");
  cells += "<i></i>".repeat(offset);
  for (let d = 1; d <= days; d += 1) {
    const value = `${year}-${pad(month + 1)}-${pad(d)}`;
    const today = d === now.getDate() ? ` class="fc-today"` : "";
    cells += `<button type="button"${today} data-fc-date="${value}" data-testid="fc-date-${s}-${d}">${d}</button>`;
  }

  return `<div class="fc-calendar-head">${head}</div><div class="fc-calendar-grid">${cells}</div>`;
}

const sections: Section[] = [
  {
    title: "Your text (editable, synced between sides)",
    html: (s) =>
      `<div class="fc-editable" contenteditable="plaintext-only" data-fc-sync data-testid="fc-editable-${s}">Type anything here. Zażółć gęślą jaźń. 0123456789</div>`,
  },
  {
    title: "Headings",
    html: () => `
      <h1>Heading 1 - ${PANGRAM}</h1>
      <h2>Heading 2 - ${PANGRAM}</h2>
      <h3>Heading 3 - ${PANGRAM}</h3>
      <h4>Heading 4 - ${PANGRAM}</h4>
      <h5>Heading 5 - ${PANGRAM}</h5>
      <h6>Heading 6 - ${PANGRAM}</h6>`,
  },
  {
    title: "Text",
    html: () => `
      <p>
        Typography is the art and technique of arranging type to make written language <strong>legible,
        readable and appealing</strong> when displayed. The arrangement of type involves selecting typefaces,
        point sizes, line lengths, <em>line spacing, letter spacing</em> and spaces between pairs of letters.
        See <a href="#" data-fc-noop>the documentation</a> for details, <small>small print included</small>.
      </p>
      <p>
        On 18.12.2026 at 17:54 the order #40218 for 1,299.00 EUR (approx. $1,412.57) was shipped to
        "Kraków, ul. Długa 7/12" - tracking: RR123456789PL. Questions? Call +48 600 100 200.
      </p>
      <blockquote>"Type is a beautiful group of letters, not a group of beautiful letters." - Matthew Carter</blockquote>
      <ul>
        <li>Unordered item one</li>
        <li>Unordered item two with <strong>bold</strong> and <em>italic</em></li>
      </ul>
      <ol>
        <li>Ordered item one</li>
        <li>Ordered item two</li>
      </ol>`,
  },
  {
    title: "Weights",
    html: () =>
      [100, 200, 300, 400, 500, 600, 700, 800, 900]
        .map(
          (w) =>
            `<div class="fc-line" style="font-weight: ${w}">${w} ${PANGRAM}</div>` +
            `<div class="fc-line" style="font-weight: ${w}; font-style: italic">${w} italic ${PANGRAM}</div>`,
        )
        .join(""),
  },
  {
    title: "Sizes",
    html: () =>
      [10, 11, 12, 13, 14, 16, 18, 20, 24, 32, 48]
        .map((px) => `<div class="fc-line" style="font-size: ${px}px">${px}px ${PANGRAM}</div>`)
        .join(""),
  },
  {
    title: "Glyphs",
    html: () => `
      <div class="fc-glyphs">
        <div>ABCDEFGHIJKLMNOPQRSTUVWXYZ</div>
        <div>abcdefghijklmnopqrstuvwxyz</div>
        <div>0123456789</div>
        <div>.,:;!? '" () [] {} &lt;&gt; / \\ | @ # $ % ^ &amp; * _ - + = ~ \`</div>
        <div>Il1| O0o rn m cl d 5S 2Z 8B</div>
        <div>ąćęłńóśźż ĄĆĘŁŃÓŚŹŻ äöüß éèêë ñ ç å ø</div>
        <div>-> => != === &lt;= >= :: // /* */ ...</div>
      </div>`,
  },
  {
    title: "Table",
    html: () => `
      <table>
        <thead>
          <tr><th>Invoice</th><th>Customer</th><th>Date</th><th class="fc-num">Amount</th></tr>
        </thead>
        <tbody>
          <tr><td>INV-00118</td><td>Acme Sp. z o.o.</td><td>2026-11-30</td><td class="fc-num">1,111.11</td></tr>
          <tr><td>INV-00119</td><td>Müller GmbH</td><td>2026-12-01</td><td class="fc-num">98,765.43</td></tr>
          <tr><td>INV-00120</td><td>Łukasz Żółw</td><td>2026-12-18</td><td class="fc-num">40.00</td></tr>
        </tbody>
      </table>`,
  },
  {
    title: "Form (gcp-css)",
    html: (s) => `
      <form class="gcp-css" data-fc-form data-testid="fc-form-${s}">
        <h2>Project</h2>
        <p>Details of the new project. See the <a href="#" data-fc-noop>documentation</a>.</p>

        <div class="input-wrapper">
          <input type="text" id="fc-name-${s}" placeholder=" " value="my-project-01" aria-describedby="fc-name-${s}-helper" data-testid="fc-name-${s}" />
          <label for="fc-name-${s}">Project name *</label>
          <div class="helper-text" id="fc-name-${s}-helper">Lowercase letters and digits</div>
        </div>

        <div class="input-wrapper" data-error>
          <input type="email" id="fc-email-${s}" placeholder=" " value="john.doe@" aria-invalid="true" aria-describedby="fc-email-${s}-error" data-testid="fc-email-${s}" />
          <label for="fc-email-${s}">Email</label>
          <div class="error" id="fc-email-${s}-error">Enter a valid email address</div>
        </div>

        <div class="input-wrapper">
          <select id="fc-type-${s}" data-testid="fc-type-${s}">
            <option value=""></option>
            <option value="compute" selected>Compute Engine</option>
            <option value="storage">Cloud Storage</option>
          </select>
          <label for="fc-type-${s}">Resource type</label>
        </div>

        <div class="input-wrapper">
          <textarea id="fc-desc-${s}" placeholder=" " rows="3" data-testid="fc-desc-${s}">Multiline description of the project.
Second line.</textarea>
          <label for="fc-desc-${s}">Description</label>
        </div>

        <div class="radio-wrapper">
          <input type="radio" id="fc-plan-standard-${s}" name="fc-plan-${s}" checked data-testid="fc-plan-standard-${s}" />
          <label for="fc-plan-standard-${s}">Standard plan</label>
          <div class="helper-text">Basic compute resources.</div>

          <input type="radio" id="fc-plan-advanced-${s}" name="fc-plan-${s}" data-testid="fc-plan-advanced-${s}" />
          <label for="fc-plan-advanced-${s}">Advanced plan</label>
          <div class="helper-text">For data-intensive workloads.</div>
        </div>

        <div class="checkbox-wrapper">
          <input type="checkbox" id="fc-agree-${s}" data-testid="fc-agree-${s}" />
          <label for="fc-agree-${s}">I agree to the terms and conditions</label>
        </div>

        <button type="submit" data-testid="fc-submit-${s}">Create</button>
        <button type="button" class="secondary" data-testid="fc-cancel-${s}">Cancel</button>
        <button type="button" disabled data-testid="fc-disabled-${s}">Disabled</button>
      </form>`,
  },
  {
    title: "Hamburger menu (nested)",
    html: (s) => `
      <button type="button" class="fc-burger" popovertarget="fc-nav-${s}" aria-label="Menu" data-testid="fc-burger-${s}"><span></span><span></span><span></span></button>
      <ul id="fc-nav-${s}" class="fc-menu bottom-left" popover data-popover data-fc-nav>
        <li><a href="#" data-testid="fc-nav-${s}-home">Home</a></li>
        <li popovertarget="fc-nav-products-${s}" tabindex="0" data-testid="fc-nav-${s}-products">
          Products
          <ul id="fc-nav-products-${s}" class="fc-menu right-top" popover data-popover>
            <li><a href="#" data-testid="fc-nav-${s}-compute">Compute</a></li>
            <li popovertarget="fc-nav-storage-${s}" tabindex="0" data-testid="fc-nav-${s}-storage">
              Storage
              <ul id="fc-nav-storage-${s}" class="fc-menu right-top" popover data-popover>
                <li><a href="#" data-testid="fc-nav-${s}-buckets">Buckets</a></li>
                <li><a href="#" data-testid="fc-nav-${s}-archive">Archive</a></li>
              </ul>
            </li>
          </ul>
        </li>
        <li><a href="#" data-testid="fc-nav-${s}-pricing">Pricing</a></li>
        <li><a href="#" data-testid="fc-nav-${s}-contact">Contact</a></li>
      </ul>`,
  },
  {
    title: "Context menu (right click on a row or press ⋯)",
    html: (s) => `
      <ul class="fc-files">
        ${FILES.map(
          (file, i) =>
            `<li data-fc-file="${file}" data-testid="fc-file-${s}-${i}"><span>${file}</span><button type="button" data-fc-file-more aria-label="Actions" data-testid="fc-file-more-${s}-${i}">⋯</button></li>`,
        ).join("")}
      </ul>
      <div class="fc-log" data-fc-file-log data-testid="fc-file-log-${s}"></div>
      <ul id="fc-file-menu-${s}" class="fc-menu bottom-left" popover data-popover data-fc-file-menu>
        <li><button type="button" data-fc-action="Open" data-testid="fc-file-open-${s}">Open</button></li>
        <li><button type="button" data-fc-action="Rename" data-testid="fc-file-rename-${s}">Rename</button></li>
        <li><button type="button" data-fc-action="Duplicate" data-testid="fc-file-duplicate-${s}">Duplicate</button></li>
        <li><button type="button" data-fc-action="Delete" data-testid="fc-file-delete-${s}">Delete</button></li>
      </ul>`,
  },
  {
    title: "Combobox list (type to filter)",
    html: (s) => `
      <div class="gcp-css input-wrapper" style="max-width: 320px">
        <input type="text" id="fc-city-${s}" placeholder=" " value="Kraków" autocomplete="off" style="anchor-name: --fc-city-${s}" data-fc-city data-testid="fc-city-${s}" />
        <label for="fc-city-${s}">City</label>
      </div>
      <ul id="fc-city-list-${s}" class="fc-menu fc-city-list bottom-left" popover data-popover style="position-anchor: --fc-city-${s}" data-fc-city-list data-testid="fc-city-list-${s}"></ul>`,
  },
  {
    title: "Picker (calendar)",
    html: (s) => `
      <div class="fc-inline">
        <div class="gcp-css input-wrapper">
          <input type="text" id="fc-date-${s}" placeholder=" " value="${today()}" readonly style="anchor-name: --fc-date-${s}" data-fc-date-input data-testid="fc-date-${s}" />
          <label for="fc-date-${s}">Date</label>
        </div>
        <button type="button" class="fc-pick-open" popovertarget="fc-date-picker-${s}" aria-label="Choose a date" data-testid="fc-date-open-${s}">📅</button>
      </div>
      <div id="fc-date-picker-${s}" class="fc-pop fc-calendar bottom-left" popover data-popover style="position-anchor: --fc-date-${s}" data-fc-date-picker>
        ${calendar(s)}
      </div>`,
  },
  {
    title: "Modal dialog",
    html: (s) => `
      <div class="gcp-css">
        <button type="button" popovertarget="fc-modal-${s}" data-testid="fc-modal-open-${s}">Delete the file</button>
      </div>
      <popover-modal id="fc-modal-${s}" class="gcp-css" header="Delete the file?" width="440px" animation="fade" light-dismiss>
        <p>File "report_2026.pdf" (1.4 MB) will be removed permanently. This can not be undone.</p>
        <button slot="footer" class="secondary" popovertarget="fc-modal-${s}" popovertargetaction="hide" data-testid="fc-modal-cancel-${s}">Cancel</button>
        <button slot="footer" popovertarget="fc-modal-${s}" popovertargetaction="hide" data-testid="fc-modal-delete-${s}">Delete</button>
      </popover-modal>`,
  },
  {
    // content is set in apply() every time the font of the side changes
    title: "Font switched on with a class, off with no + class (classes from the snippet below)",
    html: (s) => `<div class="fc-classdemo" id="fc-classdemo-${s}" data-testid="fc-classdemo-${s}"></div>`,
  },
  {
    // content is set in apply() every time the font of the side changes
    title: "How to integrate this font",
    html: (s) => `<ace-editor id="fc-integrate-${s}" lang="html" readonly data-testid="fc-integrate-${s}"></ace-editor>`,
  },
];

const root = document.documentElement;
const main = document.getElementById("fc-main") as HTMLElement;
const status = document.getElementById("fc-status") as HTMLElement;
const selects: Record<Side, HTMLSelectElement> = {
  a: document.getElementById("fc-font-a") as HTMLSelectElement,
  b: document.getElementById("fc-font-b") as HTMLSelectElement,
};

let fonts: FontRecord[] = [];

function render() {
  main.innerHTML = sections
    .map(
      (section) => `
        <section class="fc-row">
          <div class="fc-title">${section.title}</div>
          ${SIDES.map((s) => `<div class="fc-cell fc-cell-${s}" data-fc-side="${s}">${section.html(s)}</div>`).join("")}
        </section>`,
    )
    .join("");
}

/**
 * The same block on the same side of the page, e.g. the menu belonging to the clicked row
 */
function inCell<T extends HTMLElement>(from: Element, selector: string): T {
  const cell = from.closest(".fc-cell") as HTMLElement;
  return cell.querySelector(selector) as T;
}

function fontId(font: FontRecord): string {
  return (
    font.dir ||
    font.family
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
  );
}

type Source = "native" | "cdn" | "local";

const SOURCES: { source: Source; label: string }[] = [
  { source: "native", label: "Native (nothing loaded)" },
  { source: "cdn", label: "Loaded from CDN" },
  { source: "local", label: "Loaded from local files" },
];

// css keywords, must not be quoted in font-family
const GENERIC = [
  "serif",
  "sans-serif",
  "monospace",
  "cursive",
  "fantasy",
  "system-ui",
  "ui-serif",
  "ui-sans-serif",
  "ui-monospace",
  "ui-rounded",
  "math",
  "emoji",
];

function fontSource(font: FontRecord): Source {
  if (font.css) {
    return "cdn";
  }
  if (font.dir) {
    return "local";
  }
  return "native";
}

/**
 * Css class used in the integration snippet: "class" of the record or family in lowercase with "_"
 * in place of other characters: IBM Plex Mono -> ibm_plex_mono
 */
function fontClass(font: FontRecord): string {
  return (
    font.class ||
    font.family
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "")
  );
}

function loadFontCss(font: FontRecord) {
  const id = `fc-font-css-${fontId(font)}`;
  if (fontSource(font) === "native" || document.getElementById(id)) {
    return;
  }
  const link = document.createElement("link");
  link.id = id;
  link.rel = "stylesheet";
  link.href = font.css || new URL(`fonts/${font.dir}/font.css`, location.href).href;
  document.head.append(link);
}

function writeUrl() {
  const url = new URL(location.href);
  for (const s of SIDES) {
    const value = selects[s].value;
    if (value === NONE) {
      url.searchParams.delete(s);
    } else {
      url.searchParams.set(s, value);
    }
  }
  history.replaceState(null, "", url);
}

/**
 * Value for css font-family, e.g. "Inter", sans-serif
 */
function fontFamily(font: FontRecord): string {
  const family = GENERIC.includes(font.family) ? font.family : `"${font.family}"`;
  return font.fallback ? `${family}, ${font.fallback}` : family;
}

/**
 * Html snippet shown in the editor under the column: what to put on a page to use the font
 */
function integration(font: FontRecord | undefined): string {
  if (!font) {
    return `<!-- no font selected: default font of the browser, nothing to integrate -->`;
  }

  // not applied globally: one class switches the font on, "no" + class switches it off for a child
  const cls = fontClass(font);
  let on = "";
  let off = "";
  if (font.features) {
    const list = font.features.split(/\s*,\s*/).join(",\n      ");
    on = `\n    font-feature-settings:\n      ${list};`;
    off = `\n    font-feature-settings: revert;`;
  }

  const style = `<style>
  .${cls} {
    font-family: ${fontFamily(font)};${on}
  }

  .no${cls} {
    font-family: revert;${off}
  }
</style>

<div class="${cls}">
  ${font.name || font.family}
  <div class="no${cls}">default font of the browser again</div>
</div>`;

  const source = fontSource(font);

  if (source === "native") {
    return `<!--
  ${font.family}: native font, installed with the operating system. Nothing to load.
  Not installed on given device: the next family from the list is used.
-->
${style}`;
  }

  if (source === "cdn") {
    const css = font.css as string;
    const origin = new URL(css).origin;
    let preconnect = `<link rel="preconnect" href="${origin}" />`;
    if (origin === "https://fonts.googleapis.com") {
      preconnect += `\n<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />`;
    }
    return `<!--
  ${font.family}: loaded from CDN. In <head>.
  Only rel="stylesheet" loads something (css with @font-face, font files are fetched from there).
  rel="preconnect" loads nothing: optional hint to open connections to the CDN earlier.
-->
${preconnect}
<link rel="stylesheet" href="${css}" />

<!--
  Alternative to the rel="stylesheet" line only (preconnect lines can stay), at the top of a css file,
  slower - the browser finds it later:
  @import url("${css}");
-->

${style}`;
  }

  const path = new URL(`fonts/${font.dir}/font.css`, location.href).pathname;
  return `<!--
  ${font.family}: loaded from local files.
  Copy the directory with font.css and font files to your project. In <head>:
-->
<link rel="stylesheet" href="${path}" />

${style}`;
}

/**
 * Real css of the classes shown in the integration snippets (.inter / .nointer ...) for all fonts,
 * used by the "switched on with a class" section. Rebuilt after every load of fonts.json.
 */
function writeClassesCss() {
  const id = "fc-classes-css";
  let style = document.getElementById(id);
  if (!style) {
    style = document.createElement("style");
    style.id = id;
    document.head.append(style);
  }
  style.textContent = fonts
    .map((font) => {
      const cls = fontClass(font);
      const features = font.features || "normal";
      return (
        `.${cls} { font-family: ${fontFamily(font)}; font-feature-settings: ${features}; }\n` +
        `.no${cls} { font-family: revert; font-feature-settings: revert; }`
      );
    })
    .join("\n");
}

/**
 * Nested boxes: outside of the class -> class -> no + class -> class again
 */
function classDemo(font: FontRecord | undefined): string {
  if (!font) {
    return `<div class="fc-classdemo-box"><code>no font selected</code><p>${PANGRAM} 0123456789</p></div>`;
  }
  const cls = fontClass(font);
  const text = `<p>${PANGRAM} 0123456789</p>`;
  return `
    <div class="fc-classdemo-box">
      <code>no class: default font of the browser</code>
      ${text}
      <div class="fc-classdemo-box ${cls}">
        <code>&lt;div class="${cls}"&gt;</code>
        ${text}
        <div class="fc-classdemo-box no${cls}">
          <code>&lt;div class="no${cls}"&gt;</code>
          ${text}
          <div class="fc-classdemo-box ${cls}">
            <code>&lt;div class="${cls}"&gt;</code>
            ${text}
          </div>
        </div>
      </div>
    </div>`;
}

function apply(side: Side, id: string | null) {
  const font = fonts.find((f) => fontId(f) === id);
  const prop = `--fc-font-${side}`;
  const propFeatures = `--fc-features-${side}`;
  if (font) {
    loadFontCss(font);
    root.style.setProperty(prop, fontFamily(font));
    selects[side].value = fontId(font);
  } else {
    root.style.removeProperty(prop);
    selects[side].value = NONE;
  }
  if (font?.features) {
    root.style.setProperty(propFeatures, font.features);
  } else {
    root.style.removeProperty(propFeatures);
  }

  // assigning value is safe also before <ace-editor> is initialized
  const editor = document.getElementById(`fc-integrate-${side}`) as HTMLElement & { value: string };
  editor.value = integration(font);

  (document.getElementById(`fc-classdemo-${side}`) as HTMLElement).innerHTML = classDemo(font);
}

/**
 * Fetches fonts/fonts.json and rebuilds both lists, the current choice (or the one from the url) is kept
 */
async function loadFonts() {
  const params = new URLSearchParams(location.search);
  const wanted: Record<Side, string | null> = {
    a: selects.a.value || params.get("a"),
    b: selects.b.value || params.get("b"),
  };

  status.textContent = "";
  try {
    const res = await fetch(new URL("fonts/fonts.json", location.href), { cache: "no-store" });
    if (!res.ok) {
      throw new Error(`status ${res.status}`);
    }
    const json = await res.json();
    fonts = json as FontRecord[];
  } catch (e) {
    fonts = [];
    status.textContent = `fonts/fonts.json: ${(e as Error).message}`;
  }

  writeClassesCss();

  for (const s of SIDES) {
    const none = new Option("no font (browser default)", NONE);
    const groups: HTMLOptGroupElement[] = [];
    for (const { source, label } of SOURCES) {
      const list = fonts.filter((font) => fontSource(font) === source);
      if (list.length > 0) {
        const group = document.createElement("optgroup");
        group.label = label;
        group.append(...list.map((font) => new Option(font.name || font.family, fontId(font))));
        groups.push(group);
      }
    }
    selects[s].replaceChildren(none, ...groups);
    apply(s, wanted[s]);
  }
  writeUrl();
}

function showCities(input: HTMLInputElement) {
  const list = inCell<HTMLElement>(input, "[data-fc-city-list]");
  const needle = input.value.trim().toLowerCase();
  const items = CITIES.filter((city) => city.toLowerCase().includes(needle));
  list.replaceChildren(
    ...items.map((text) => {
      const li = document.createElement("li");
      li.textContent = text;
      return li;
    }),
  );
  list.togglePopover(items.length > 0);
}

function openFileMenu(row: HTMLElement, source: HTMLElement) {
  const menu = inCell<SourcePopover>(row, "[data-fc-file-menu]");
  menu.dataset.fcFile = row.dataset.fcFile;
  menu.hidePopover();
  menu.showPopover({ source });
}

function bind() {
  for (const s of SIDES) {
    selects[s].addEventListener("change", () => {
      apply(s, selects[s].value);
      writeUrl();
    });
  }

  (document.getElementById("fc-swap") as HTMLElement).addEventListener("click", () => {
    const a = selects.a.value;
    const b = selects.b.value;
    apply("a", b);
    apply("b", a);
    writeUrl();
  });

  (document.getElementById("fc-reload") as HTMLElement).addEventListener("click", loadFonts);

  main.addEventListener("submit", (e) => e.preventDefault());

  main.addEventListener("input", (e) => {
    const target = e.target as HTMLElement;

    if (target.matches("[data-fc-sync]")) {
      for (const other of main.querySelectorAll("[data-fc-sync]")) {
        if (other !== target) {
          other.textContent = target.textContent;
        }
      }
      return;
    }

    if (target.matches("[data-fc-city]")) {
      showCities(target as HTMLInputElement);
    }
  });

  main.addEventListener("contextmenu", (e) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>("[data-fc-file]");
    if (!row) {
      return;
    }
    e.preventDefault();
    openFileMenu(row, row);
  });

  main.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;

    if (target.closest("[data-fc-noop], [data-fc-nav] a")) {
      e.preventDefault();
    }

    // hamburger: a click on a link closes the whole tree
    const navLink = target.closest("[data-fc-nav] a");
    if (navLink) {
      (navLink.closest("[data-fc-nav]") as HTMLElement).hidePopover();
      return;
    }

    // context menu: visible button for keyboard / touch users
    const more = target.closest<HTMLElement>("[data-fc-file-more]");
    if (more) {
      openFileMenu(more.closest("[data-fc-file]") as HTMLElement, more);
      return;
    }

    const action = target.closest<HTMLElement>("[data-fc-action]");
    if (action) {
      const menu = action.closest("[data-fc-file-menu]") as HTMLElement;
      inCell(menu, "[data-fc-file-log]").textContent = `${action.dataset.fcAction}: ${menu.dataset.fcFile}`;
      menu.hidePopover();
      return;
    }

    const city = target.closest("[data-fc-city-list] li");
    if (city) {
      const list = city.closest("[data-fc-city-list]") as HTMLElement;
      inCell<HTMLInputElement>(list, "[data-fc-city]").value = city.textContent || "";
      list.hidePopover();
      return;
    }

    const date = target.closest<HTMLElement>("[data-fc-date]");
    if (date) {
      const picker = date.closest("[data-fc-date-picker]") as HTMLElement;
      inCell<HTMLInputElement>(picker, "[data-fc-date-input]").value = date.dataset.fcDate || "";
      picker.hidePopover();
    }
  });
}

render();
bind();
loadFonts();

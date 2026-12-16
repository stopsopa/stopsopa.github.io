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
 *
 * Flat mode (SERVICES_RULES.md): this file is only transpiled to index.js, not bundled, so no npm libraries here.
 * Imports of project files keep the .ts extension (node runs the same files in tests), the browser gets *.js thanks to
 * the importmap in index.html. Every new *.ts imported here, also indirectly, has to be added to that importmap
 * and can't be ignored in transpile.ignore.
 *
 * Rendering: the url is the state, render() runs after every change of it. Existing elements are updated in place and
 * never recreated while typing, otherwise the input would lose focus.
 */
import { createQueryParams } from "../../queryparams/core/queryParams.ts";
import { createLocationStore } from "../../queryparams/core/locationStore.ts";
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

const store = createLocationStore(
  createQueryParams({
    list: {
      default: [] as Entry[],
      fastChanging: true,
      key: "l",
      encode: (value) => encodeEntries(value),
      decode: (value) => decodeEntries(value),
    },
  })
);

const getList = () => store.getParams().list;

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

let lastId = 0;

const uniqueId = () => `jsd-${++lastId}`;

/** Creates an element, attributes exactly as in html. Strings in children become text, never html. */
function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);

  Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, value));
  element.append(...children);

  return element;
}

/** Only for the constants below, never for data from the user */
function icon(svg: string): Element {
  const template = document.createElement("template");

  template.innerHTML = svg.trim();

  return template.content.firstElementChild!;
}

/** svg/gg-trash.svg */
const TRASH_ICON = `
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
  <g fill="currentColor">
    <path
      fill-rule="evenodd"
      d="M17 5V4a2 2 0 0 0-2-2H9a2 2 0 0 0-2 2v1H4a1 1 0 0 0 0 2h1v11a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3V7h1a1 1 0 1 0 0-2zm-2-1H9v1h6zm2 3H7v11a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1z"
      clip-rule="evenodd"
    />
    <path d="M9 9h2v8H9zm4 0h2v8h-2z" />
  </g>
</svg>`;

/** svg/logos-npm.svg, color of the text instead of red: red is not readable on the blue button */
const NPM_ICON = `
<svg xmlns="http://www.w3.org/2000/svg" width="43" height="14" viewBox="0 0 512 165" aria-hidden="true">
  <path
    fill="currentColor"
    d="M157.538 164.103h65.641v-32.82h65.642V0H157.538zM223.18 32.82H256v65.64h-32.82zM315.077 0v131.282h65.64V32.821h32.821v98.461h32.821V32.821h32.82v98.461H512V0zM0 131.282h65.641V32.821h32.82v98.461h32.821V0H0z"
  />
</svg>`;

/** svg/bxl-github.svg */
const GITHUB_ICON = `
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
  <path
    fill="currentColor"
    fill-rule="evenodd"
    d="M12.026 2c-5.509 0-9.974 4.465-9.974 9.974c0 4.406 2.857 8.145 6.821 9.465c.499.09.679-.217.679-.481c0-.237-.008-.865-.011-1.696c-2.775.602-3.361-1.338-3.361-1.338c-.452-1.152-1.107-1.459-1.107-1.459c-.905-.619.069-.605.069-.605c1.002.07 1.527 1.028 1.527 1.028c.89 1.524 2.336 1.084 2.902.829c.091-.645.351-1.085.635-1.334c-2.214-.251-4.542-1.107-4.542-4.93c0-1.087.389-1.979 1.024-2.675c-.101-.253-.446-1.268.099-2.64c0 0 .837-.269 2.742 1.021a9.6 9.6 0 0 1 2.496-.336a9.6 9.6 0 0 1 2.496.336c1.906-1.291 2.742-1.021 2.742-1.021c.545 1.372.203 2.387.099 2.64c.64.696 1.024 1.587 1.024 2.675c0 3.833-2.33 4.675-4.552 4.922c.355.308.675.916.675 1.846c0 1.334-.012 2.41-.012 2.737c0 .267.178.577.687.479C19.146 20.115 22 16.379 22 11.974C22 6.465 17.535 2 12.026 2"
    clip-rule="evenodd"
  />
</svg>`;

/** svg/coolicons-copy.svg */
const COPY_ICON = `
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
  <path
    fill="none"
    stroke="currentColor"
    stroke-linecap="round"
    stroke-linejoin="round"
    stroke-width="2"
    d="M3 9a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm4-6h12a2 2 0 0 1 2 2v12"
  />
</svg>`;

/** Read only input with a link, buttons "copy" and "open". */
function createLinkOutput(testid: string) {
  const id = uniqueId();
  const input = h("input", {
    type: "text",
    id,
    readonly: "",
    placeholder: " ",
    "data-testid": `${testid}-input`,
  });
  const labelElement = h("label", { for: id });
  const copyButton = h(
    "button",
    { type: "button", class: "secondary jsd-link-copy", "data-testid": `${testid}-copy` },
    icon(COPY_ICON)
  );
  // empty on purpose: gcp-css draws "opens in new tab" icon for target="_blank"
  const open = h("a", {
    target: "_blank",
    rel: "noreferrer",
    class: "jsd-link-open",
    "data-testid": `${testid}-open`,
  });
  // manual: closed only by the timer, not by a click outside
  const tooltip = h("span", {
    popover: "manual",
    "data-popover": "",
    class: "top jsd-tooltip",
    role: "status",
  });
  const element = h(
    "div",
    { class: "jsd-link" },
    h("div", { class: "input-wrapper jsd-link-input" }, input, labelElement),
    h("div", { class: "jsd-link-actions" }, copyButton, open),
    tooltip
  );
  let timer: ReturnType<typeof setTimeout> | undefined;

  input.addEventListener("focus", () => input.select());

  copyButton.addEventListener("click", async () => {
    let result = "copied";

    try {
      await navigator.clipboard.writeText(input.value);
    } catch (e) {
      result = `can't copy: ${(e as Error).message}`;
    }

    // removed from the page while waiting for the clipboard
    if (!tooltip.isConnected) {
      return;
    }

    tooltip.textContent = result;
    clearTimeout(timer);

    if (!tooltip.matches(":popover-open")) {
      // "source" makes the button an anchor for popover.css
      (tooltip as any).showPopover({ source: copyButton });
    }

    timer = setTimeout(() => {
      // hidePopover() throws when the element is no longer on the page
      if (tooltip.isConnected) {
        tooltip.hidePopover();
      }
    }, 1500);
  });

  return {
    element,
    update(label: string, link: string) {
      labelElement.textContent = label;
      copyButton.setAttribute("aria-label", `Copy: ${label}`);
      open.setAttribute("aria-label", `Open in new tab: ${label}`);
      open.href = link;

      if (input.value !== link) {
        input.value = link;
      }
    },
  };
}

/** onChange missing: the field is read only */
function createFieldInput(field: Field, testid: string, onChange?: (value: string) => void) {
  const id = uniqueId();
  const input = h("input", {
    type: "text",
    id,
    placeholder: " ",
    autocomplete: "off",
    spellcheck: "false",
    "data-testid": testid,
  });
  const errorElement = h("div", { class: "error", id: `${id}-error` });
  const element = h(
    "div",
    { class: "input-wrapper" },
    input,
    h("label", { for: id }, field.label),
    errorElement,
    h("div", { class: "helper-text", id: `${id}-helper` }, field.helper)
  );

  if (onChange) {
    input.addEventListener("input", () => onChange(input.value));
  } else {
    input.readOnly = true;
    element.classList.add("jsd-readonly");
  }

  return {
    element,
    update(value: string, error: string | null = null) {
      // assigning the same value would move the caret while typing
      if (input.value !== value) {
        input.value = value;
      }

      errorElement.textContent = error;
      element.toggleAttribute("data-error", Boolean(error));
      input.setAttribute("aria-describedby", error ? `${id}-helper ${id}-error` : `${id}-helper`);

      if (error) {
        input.setAttribute("aria-invalid", "true");
      } else {
        input.removeAttribute("aria-invalid");
      }
    },
  };
}

/** Inputs of one entry. They depend on its type, so switching the type replaces the whole set. */
type Fields = { elements: HTMLElement[]; update: (entry: Entry) => void };

type ChangeEntry = (change: (entry: Entry) => Entry) => void;

const changeValue =
  (name: string, value: string) =>
  (entry: Entry): Entry => ({ ...entry, values: { ...entry.values, [name]: value } });

/** GitHub or npm, every field filled in by hand */
function createManualFields(type: EntryType, index: number, onChange: ChangeEntry): Fields {
  const inputs = FIELDS[type].map((field) => ({
    name: field.name,
    input: createFieldInput(field, `entry-${index}-${field.name}`, (value) => onChange(changeValue(field.name, value))),
  }));

  return {
    elements: [h("div", { class: "jsd-fields" }, ...inputs.map(({ input }) => input.element))],
    update(entry) {
      const { error } = getLink(entry);

      // only a path can be filled in and still incorrect
      inputs.forEach(({ name, input }) => input.update(entry.values[name], name === "path" ? error : null));
    },
  };
}

/** GitHub from url: the same fields as in manual mode are filled in from the url, only ref can be changed */
function createUrlFields(index: number, onChange: ChangeEntry): Fields {
  const [urlField, refField] = FIELDS.u;
  const urlInput = createFieldInput(urlField, `entry-${index}-url`, (value) => onChange(() => changeUrl(value)));
  const inputs = FIELDS.g.map((field) => {
    const testid = `entry-${index}-${field.name}`;

    return {
      name: field.name,
      input:
        field.name === "ref"
          ? createFieldInput(refField, testid, (value) => onChange(changeValue("ref", value)))
          : createFieldInput({ ...field, label: field.label.replace(" *", ""), helper: "from the url" }, testid),
    };
  });

  return {
    elements: [urlInput.element, h("div", { class: "jsd-fields" }, ...inputs.map(({ input }) => input.element))],
    update(entry) {
      const { file, error } = parseUrl(entry.values.url);

      urlInput.update(entry.values.url, error);
      inputs.forEach(({ name, input }) =>
        input.update(name === "ref" ? entry.values.ref : file?.[name as "user" | "repository" | "path"] ?? "")
      );
    },
  };
}

/** Asks before removing: "No", click outside and Esc cancel */
function createRemoveButton(label: string, testid: string, onRemove: () => void): HTMLElement[] {
  const id = uniqueId();
  const yes = h("button", { type: "button", "data-testid": `${testid}-yes` }, "Yes, remove");
  const confirm = h(
    "div",
    {
      id,
      popover: "auto",
      "data-popover": "",
      class: "bottom-right jsd-confirm",
      "data-testid": `${testid}-confirm`,
    },
    h("p", {}, `Remove ${label}?`),
    h(
      "button",
      {
        type: "button",
        class: "secondary",
        popovertarget: id,
        popovertargetaction: "hide",
        "data-testid": `${testid}-no`,
      },
      "No"
    ),
    yes
  );

  yes.addEventListener("click", () => {
    // before onRemove: entries are matched by index, so the next entry takes over this element
    confirm.hidePopover();
    onRemove();
  });

  return [
    h(
      "button",
      {
        type: "button",
        class: "secondary jsd-icon-button",
        popovertarget: id,
        "aria-label": `Remove ${label}`,
        "data-testid": testid,
      },
      icon(TRASH_ICON)
    ),
    confirm,
  ];
}

/** Radio: how to fill in a file from GitHub */
function createTypeSwitch(index: number, onChange: ChangeEntry) {
  const id = uniqueId();
  const element = h("div", {
    class: "radio-wrapper",
    role: "radiogroup",
    "aria-label": "How to fill in the file",
  });

  const radios = (
    [
      { type: "u", label: "From url of a file", testid: `entry-${index}-type-url` },
      { type: "g", label: "Manually", testid: `entry-${index}-type-manual` },
    ] as const
  ).map(({ type, label, testid }) => {
    const input = h("input", {
      type: "radio",
      id: `${id}-${type}`,
      name: id,
      "data-testid": testid,
    });

    input.addEventListener("change", () => onChange((entry) => switchGithubType(entry, type)));
    element.append(input, h("label", { for: `${id}-${type}` }, label));

    return { type, input };
  });

  return {
    element,
    update(entry: Entry) {
      radios.forEach(({ type, input }) => {
        input.checked = entry.type === type;
      });
    },
  };
}

/** One entry of the list. Serves both GitHub types (u, g), but an npm entry needs its own one. */
function createEntryForm(isNpm: boolean, index: number) {
  const name = isNpm ? "npm" : "github";
  const label = `${index + 1}. ${name}`;

  const onChange: ChangeEntry = (change) =>
    store.setParam(
      "list",
      getList().map((current, i) => (i === index ? change(current) : current))
    );
  const onRemove = () =>
    store.setParam(
      "list",
      getList().filter((_, i) => i !== index)
    );

  const typeSwitch = isNpm ? null : createTypeSwitch(index, onChange);
  const fieldsBox = h("div");
  const linkOutput = createLinkOutput(`entry-${index}-link`);
  const element = h(
    "div",
    { class: "jsd-entry", "data-testid": `entry-${index}` },
    h(
      "div",
      { class: "jsd-entry-head" },
      h("h2", { class: "jsd-entry-name" }, icon(isNpm ? NPM_ICON : GITHUB_ICON), h("span", {}, label)),
      ...createRemoveButton(label, `entry-${index}-remove`, onRemove)
    ),
    ...(typeSwitch ? [typeSwitch.element] : []),
    fieldsBox
  );

  let type: EntryType | null = null;
  let fields: Fields | null = null;

  return {
    element,
    isNpm,
    update(entry: Entry) {
      if (fields === null || type !== entry.type) {
        type = entry.type;
        fields = type === "u" ? createUrlFields(index, onChange) : createManualFields(type, index, onChange);
        fieldsBox.replaceChildren(...fields.elements);
      }

      typeSwitch?.update(entry);
      fields.update(entry);

      const { link } = getLink(entry);

      if (link === null) {
        linkOutput.element.remove();
      } else {
        linkOutput.update("Link", link);

        if (!linkOutput.element.isConnected) {
          element.append(linkOutput.element);
        }
      }
    },
  };
}

function createAddButton(type: EntryType, svg: string, label: string, testid: string) {
  const button = h(
    "button",
    { type: "button", class: "jsd-icon-button", "aria-label": label, "data-testid": testid },
    "+ ",
    icon(svg)
  );

  button.addEventListener("click", () => store.setParam("list", [...getList(), createEntry(type)]));

  return button;
}

const entriesBox = h("div");
const combinedBox = h("div");
const combinedOutput = createLinkOutput("combined-link");
const combinedSkipped = h("p", { "data-testid": "combined-skipped" });
const forms: ReturnType<typeof createEntryForm>[] = [];

/** url -> page */
function render() {
  const list = getList();

  forms.splice(list.length).forEach((form) => form.element.remove());

  list.forEach((entry, index) => {
    const isNpm = entry.type === "n";

    if (forms[index]?.isNpm !== isNpm) {
      const form = createEntryForm(isNpm, index);

      if (forms[index]) {
        forms[index].element.replaceWith(form.element);
      } else {
        entriesBox.append(form.element);
      }

      forms[index] = form;
    }

    forms[index].update(entry);
  });

  const correct = list.filter((entry) => getLink(entry).link !== null);
  const skipped = list.length - correct.length;

  if (correct.length > 1) {
    combinedOutput.update(`Combined link (${correct.length} files)`, buildLink(correct));
    combinedSkipped.textContent = `Not included, incomplete or incorrect: ${skipped}`;
    combinedSkipped.hidden = skipped === 0;

    if (!combinedOutput.element.isConnected) {
      combinedBox.append(combinedOutput.element, combinedSkipped);
    }
  } else {
    combinedBox.replaceChildren();
  }
}

document
  .getElementById("root")!
  .append(
    entriesBox,
    h(
      "div",
      { class: "jsd-add" },
      createAddButton("u", GITHUB_ICON, "Add file from github", "add-github"),
      createAddButton("n", NPM_ICON, "Add file from npm", "add-npm")
    ),
    combinedBox
  );

// also back / forward
store.subscribe(render);
render();

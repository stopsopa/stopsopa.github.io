/**
 * toast.ts (toast.js) + toast.css - toasts in the style of the Google Cloud console, built on the Popover
 * API. API modelled on the Toaster of Blueprint (show / dismiss / clear / getToasts, keys, intents, actions).
 * React: ToasterContextProvider.tsx next to this file.
 *
 * Copy from the popover skill, used by pages/services/url/url.entry.tsx.
 *
 *   <link rel="stylesheet" href="toast.css" />
 *
 *   import { show, dismiss, clear, getToasts, defaults } from "./toast.js";
 *
 *   show({ message: "Saved" });                                    // text (never interpreted as HTML)
 *   show({ html: "<b>Upload</b> failed", intent: "danger" });      // HTML
 *   show({ message: nodeWithMyButtons });                          // any DOM node, its listeners work
 *   show({ message: "Deleted", action: { text: "Undo", onClick: undo } });
 *
 *   const instance = show({ message: "Uploading...", timeout: 0 }); // 0: stays until dismissed
 *   instance.update({ message: "Uploading 50%" });
 *   instance.dismiss();                                            // animated, returns a promise
 *
 * Where the settings come from, the first one which gives it wins:
 *   1. the options of show()
 *   2. the toaster: <popover-toaster position="bottom-left" timeout="8000" max-toasts="3">
 *      or toaster.defaults = { ... } (any option), or the props of <ToasterContextProvider>
 *   3. defaults exported by this module: defaults.timeout = 5000 (every toaster of the page)
 *   4. built in: position "top-right", timeout 5000, theme "light", intent "none", close button, pause on hover
 *
 * Colors: theme "light" (default), "dark", "auto" (as the system), "tinted", "accent", "brand", or your own
 * (.toast[data-theme="mine"] in your css), and single colors over it: colors: { background: "#fff" }.
 * Both are settings like the others: per toast, per toaster / provider, or for all with defaults.
 *
 * The functions exported by this module use the default toaster: <popover-toaster default> of the page, or
 * one they create. More toasters: put more elements to the page and call their methods:
 * document.querySelector("#mine").show({ ... }). Keep a toaster outside of hidden (display: none) parts of
 * the page: there its toasts are not rendered.
 *
 * How it uses the Popover API: the <popover-toaster> element has popover="manual":
 * - "manual": no light dismiss, Esc doesn't close it and it doesn't close other popovers
 * - top layer: toasts are above everything, <dialog> and other popovers included, no z-index
 * It is shown with the first toast and hidden with the last one. It covers the window but lets every click
 * through (pointer-events), only the toasts catch them. One stack of toasts per position.
 */

export type Intent = "none" | "primary" | "success" | "warning" | "danger";

export type Position =
  "top-left" | "top" | "top-right" | "bottom-left" | "bottom" | "bottom-right";

/** built in themes of toast.css. Your own: any name + .toast[data-theme="name"] { --toast-...: ... } */
export type Theme =
  "light" | "dark" | "auto" | "tinted" | "accent" | "brand" | (string & {});

export const themes = [
  "light",
  "dark",
  "auto",
  "tinted",
  "accent",
  "brand",
] as const;

/** single colors, over the theme. Each one is a custom property of toast.css: --toast-<name> */
export type ToastColors = Partial<
  Record<
    | "background"
    | "color"
    | "border"
    | "action"
    | "hover"
    | "primary"
    | "success"
    | "warning"
    | "danger"
    | "accent",
    string
  >
>;

export const positions: Position[] = [
  "top-left",
  "top",
  "top-right",
  "bottom-left",
  "bottom",
  "bottom-right",
];

export type ToastAction = {
  text: string;
  onClick: (event: MouseEvent, toast: ToastInstance) => void;
  /** dismiss the toast after onClick. Default true */
  dismiss?: boolean;
};

export type ToastOptions = {
  /** text (inserted as text, safe for user input) or any DOM node (its buttons and listeners keep working) */
  message?: string | Node;
  /** HTML, inserted with innerHTML: never with text coming from the user */
  html?: string;
  /** look and icon. Default "none" */
  intent?: Intent;
  /** true: the icon of the intent (none for "none"), false: no icon, string: SVG / HTML markup, or a node */
  icon?: boolean | string | Node;
  /** buttons on the right of the message, like "Undo", "View" */
  action?: ToastAction | ToastAction[];
  /** look: "light" (default), "dark", "auto" (as the system), "tinted", "accent", "brand" or your own */
  theme?: Theme;
  /** single colors over the theme: { background: "#fff", action: "#e37400" } */
  colors?: ToastColors;
  /** milliseconds after which the toast dismisses itself. 0: never (only dismiss() / the close button). Default 5000 */
  timeout?: number;
  /** corner / edge of the window. Default "top-right" */
  position?: Position;
  /** the × button. Default true */
  closeButton?: boolean;
  /** the countdown waits while the mouse is over the toast. Default true */
  pauseOnHover?: boolean;
  /** called once, when the toast starts to go away. expired: true when it was the timeout */
  onDismiss?: (expired: boolean) => void;
  /** called once, when the element is removed (after the exit animation) */
  onRemove?: () => void;
  /** show() with the key of a toast which is on the screen updates it in place instead of adding another one */
  key?: string;
  /** extra class(es) of the toast element */
  className?: string;
};

export type ToastInstance = {
  key: string;
  /** the .toast element */
  element: HTMLElement;
  /** options the toast was shown / last updated with (after merging with the defaults) */
  options: ToastOptions;
  /** changes the toast in place (message, intent, action ...) and restarts its countdown */
  update: (options: ToastOptions) => ToastInstance;
  /** animated. Resolved when the toast is gone. Safe to call many times */
  dismiss: () => Promise<void>;
};

/** settings of a toaster: the defaults of the options of its toasts + how many toasts can be on the screen */
export type ToasterDefaults = Omit<
  ToastOptions,
  "message" | "html" | "key" | "onDismiss" | "onRemove" | "action"
> & {
  /** the oldest toasts are dismissed when there are more. 0: no limit. Default 0 */
  maxToasts?: number;
};

/** for every toaster of the page, below the settings of the toaster itself */
export const defaults: Required<
  Omit<ToasterDefaults, "icon" | "className" | "colors">
> &
  Pick<ToasterDefaults, "icon" | "className" | "colors"> = {
  theme: "light",
  intent: "none",
  icon: true,
  timeout: 5000,
  position: "top-right",
  closeButton: true,
  pauseOnHover: true,
  maxToasts: 0,
};

// Material icons (Apache License 2.0), the ones the Google Cloud console uses
const svg = (path: string) =>
  `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor"><path d="${path}"/></svg>`;

const icons: Record<Intent, string> = {
  none: "",
  primary: svg(
    "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z",
  ),
  success: svg(
    "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z",
  ),
  warning: svg("M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z"),
  danger: svg(
    "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z",
  ),
};

const closeIcon = svg(
  "M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z",
);

let counter = 0;

/** attributes of <popover-toaster> -> its defaults */
const attributes = {
  position: (value: string) =>
    positions.includes(value as Position)
      ? { position: value as Position }
      : {},
  timeout: (value: string) =>
    Number.isFinite(Number(value)) ? { timeout: Number(value) } : {},
  intent: (value: string) => ({ intent: value as Intent }),
  theme: (value: string) => ({ theme: value }),
  "max-toasts": (value: string) =>
    Number.isFinite(Number(value)) ? { maxToasts: Number(value) } : {},
};

/**
 * <popover-toaster> - container of toasts. Attributes: position, timeout, intent, theme, max-toasts.
 * Property defaults: any option (they win over the attributes). Methods: show, dismiss, clear, getToasts.
 */
export class ToasterElement extends HTMLElement {
  static observedAttributes = Object.keys(attributes);

  /** defaults of this toaster: any option of show() + maxToasts. Undefined: the module defaults apply */
  defaults: ToasterDefaults = {};

  #toasts = new Map<string, ToastInstance>();

  connectedCallback() {
    this.popover = "manual";
    this.setAttribute("role", "region");
    this.setAttribute(
      "aria-label",
      this.getAttribute("aria-label") || "Notifications",
    );
  }

  /** the settings in force: module defaults < attributes < defaults property */
  settings(): typeof defaults {
    const fromAttributes = Object.entries(attributes).reduce(
      (all, [name, parse]) =>
        this.hasAttribute(name)
          ? { ...all, ...parse(this.getAttribute(name)!) }
          : all,
      {},
    );
    const own = Object.fromEntries(
      Object.entries(this.defaults).filter(([, value]) => value !== undefined),
    );
    return { ...defaults, ...fromAttributes, ...own };
  }

  #stack(position: Position): HTMLElement {
    let stack = this.querySelector<HTMLElement>(
      `:scope > .toast-stack[data-position="${position}"]`,
    );
    if (!stack) {
      stack = document.createElement("div");
      stack.className = "toast-stack";
      stack.dataset.position = position;
      this.append(stack);
    }
    return stack;
  }

  show(options: ToastOptions): ToastInstance {
    const existing = options.key ? this.#toasts.get(options.key) : undefined;
    if (existing) {
      return existing.update(options);
    }

    const key = options.key || `toast-${++counter}`;
    const element = document.createElement("div");
    element.className = "toast";
    element.dataset.key = key;

    let timer: ReturnType<typeof setTimeout> | undefined;
    let dismissing: Promise<void> | undefined;
    let current: ToastOptions = {};

    const close = (expired: boolean): Promise<void> => {
      dismissing ??= (async () => {
        clearTimeout(timer);
        this.#toasts.delete(key);
        current.onDismiss?.(expired);
        element.classList.add("toast-closing");
        // wait for the transition defined in toast.css (none: resolves immediately)
        await Promise.allSettled(
          element.getAnimations().map((animation) => animation.finished),
        );
        element.remove();
        current.onRemove?.();
        if (this.#toasts.size === 0 && this.matches(":popover-open")) {
          this.hidePopover();
        }
      })();
      return dismissing;
    };

    const start = () => {
      clearTimeout(timer);
      if (current.timeout! > 0) {
        timer = setTimeout(() => close(true), current.timeout);
      }
    };

    const instance: ToastInstance = {
      key,
      element,
      get options() {
        return current;
      },
      dismiss: () => close(false),
      update: (changes: ToastOptions) => {
        if (dismissing) return instance;
        // a new message replaces the old one, whichever kind it was
        const content =
          "message" in changes || "html" in changes
            ? { message: undefined, html: undefined }
            : {};
        current = {
          ...this.settings(),
          ...current,
          ...content,
          ...changes,
          key,
        };
        this.#render(element, instance);
        // another position: move to its stack
        const stack = this.#stack(current.position!);
        if (element.parentElement !== stack) stack.append(element);
        start();
        return instance;
      },
    };

    element.addEventListener("mouseenter", () => {
      if (current.pauseOnHover) clearTimeout(timer);
    });
    element.addEventListener("mouseleave", () => {
      if (current.pauseOnHover && !dismissing) start();
    });

    this.#toasts.set(key, instance);
    if (!this.isConnected) document.body.append(this);
    if (!this.matches(":popover-open")) this.showPopover();

    instance.update(options);

    // too many: the oldest go
    const { maxToasts } = this.settings();
    if (maxToasts > 0) {
      [...this.#toasts.values()]
        .slice(0, -maxToasts)
        .forEach((toast) => toast.dismiss());
    }

    return instance;
  }

  #render(element: HTMLElement, instance: ToastInstance) {
    const options = instance.options;
    const intent = options.intent || "none";

    element.className = `toast toast-${intent}${options.className ? ` ${options.className}` : ""}`;
    element.dataset.theme = options.theme || "light";
    element.removeAttribute("style");
    for (const [name, color] of Object.entries(options.colors || {})) {
      if (color) element.style.setProperty(`--toast-${name}`, color);
    }
    element.setAttribute(
      "role",
      intent === "danger" || intent === "warning" ? "alert" : "status",
    );
    element.replaceChildren();

    const icon = options.icon === true ? icons[intent] : options.icon;
    if (icon) {
      const wrapper = document.createElement("span");
      wrapper.className = "toast-icon";
      if (typeof icon === "string") wrapper.innerHTML = icon;
      else wrapper.append(icon);
      element.append(wrapper);
    }

    const body = document.createElement("div");
    body.className = "toast-message";
    if (options.html !== undefined) body.innerHTML = options.html;
    else if (typeof options.message === "string")
      body.textContent = options.message;
    else if (options.message) body.append(options.message);
    element.append(body);

    const actions = ([] as ToastAction[]).concat(options.action || []);
    for (const action of actions) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "toast-action";
      button.textContent = action.text;
      button.addEventListener("click", (event) => {
        action.onClick(event, instance);
        if (action.dismiss !== false) instance.dismiss();
      });
      element.append(button);
    }

    if (options.closeButton) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "toast-close";
      button.setAttribute("aria-label", "Dismiss");
      button.innerHTML = closeIcon;
      button.addEventListener("click", () => instance.dismiss());
      element.append(button);
    }
  }

  /** dismisses the toast with this key (or this instance) */
  dismiss(key: string | ToastInstance): Promise<void> {
    const toast = typeof key === "string" ? this.#toasts.get(key) : key;
    return toast ? toast.dismiss() : Promise.resolve();
  }

  /** dismisses all toasts of this toaster */
  clear(): Promise<void> {
    return Promise.all(
      [...this.#toasts.values()].map((toast) => toast.dismiss()),
    ).then(() => undefined);
  }

  /** toasts on the screen, the oldest first */
  getToasts(): ToastInstance[] {
    return [...this.#toasts.values()];
  }
}

if (!customElements.get("popover-toaster")) {
  customElements.define("popover-toaster", ToasterElement);
}

declare global {
  interface HTMLElementTagNameMap {
    "popover-toaster": ToasterElement;
  }
}

/**
 * the default toaster, used by show(), dismiss(), clear(), getToasts() of this module: <popover-toaster default>
 * when the page has one (to set its attributes in the markup), otherwise one created and appended to <body>.
 * Other <popover-toaster> elements are never used by these functions: call their own methods.
 */
export function getToaster(): ToasterElement {
  let toaster = document.querySelector<ToasterElement>(
    "popover-toaster[default]",
  );
  if (!toaster) {
    toaster = document.createElement("popover-toaster");
    toaster.setAttribute("default", "");
    document.body.append(toaster);
  }
  return toaster;
}

/** shows a toast in the default toaster */
export const show = (options: ToastOptions): ToastInstance =>
  getToaster().show(options);

/** dismisses a toast of the default toaster, by its key or instance */
export const dismiss = (key: string | ToastInstance): Promise<void> =>
  getToaster().dismiss(key);

/** dismisses all toasts of the default toaster */
export const clear = (): Promise<void> => getToaster().clear();

/** toasts of the default toaster on the screen, the oldest first */
export const getToasts = (): ToastInstance[] => getToaster().getToasts();

/**
 * pages/mac/ui/ui.js
 *
 * Interactive "pictures" of the macOS UI (pages/mac/ui/index.html).
 * Purpose: hover / focus / click any part of a picture and see the name of that UI element,
 * its alternative names, how to open it and links to official Apple documentation. See SPEC.md.
 *
 * Steps:
 *  1. ELEMENTS - single source of truth, one entry per UI element (key = data-k of hotspots)
 *  2. one popover per entry is created in #mac-ui-popovers
 *  3. every hotspot <button class="hs" data-k="..."> gets name label + hover / lock behaviour
 *     (popovers are popover="manual", showing / hiding is fully controlled here, no interestfor):
 *     - hover mode: pointer over a hotspot (or keyboard focus) shows its popover, leaving hotspot
 *       and popover hides it, moving to another hotspot switches to its popover immediately
 *     - click (Enter / Space) on a hotspot locks its popover: it stays, hover is ignored,
 *       click on another hotspot locks that one instead
 *     - pointer down outside the picture of the locked hotspot (and outside the popover) or Esc
 *       hides it and hover mode returns
 *  4. glossary table (#mac-ui-glossary) is generated from ELEMENTS + hotspots found in pictures
 *
 * Adding new element:
 *  - add entry to ELEMENTS
 *  - add <button class="hs" data-k="newkey" data-testid="..." style="--x: ..; --y: ..; --w: ..; --h: .."></button>
 *    inside .mac-scene of a picture (coordinates in units of the svg viewBox 0 0 1600 1000)
 */

const SUPPORT = "https://support.apple.com/guide/mac-help/";
const HIG = "https://developer.apple.com/design/human-interface-guidelines/";

/**
 * name  - name shown in the popover (and in "show all names" labels)
 * list  - true: element from the original list (SPEC.md), false: extra element visible in pictures
 * group - optional key of the element this one is part of (popover shows "Part of: ...")
 * alt   - alternative names
 * desc  - what it is
 * open  - how to open / trigger it (optional)
 * links - official pages, v: false = url not verified (see SPEC.md "Research and Sources")
 */
const ELEMENTS = {
  finder: {
    name: "Finder",
    list: true,
    alt: [
      "Finder window (a window of the Finder app)",
      "Finder icon (blue-white face, always first in the Dock)",
      "file manager / file browser",
      "File Explorer (Windows equivalent)",
    ],
    desc: "macOS's file management application. Always running, its windows browse files and folders.",
    open: "Click the Finder icon in the Dock; ⌘N when Finder is the active app; ⌥⌘Space opens a Finder search window.",
    links: [{ t: "Mac User Guide: Finder", u: SUPPORT + "mchlp2605/mac", v: false }],
  },
  spotlight: {
    name: "Spotlight",
    list: true,
    alt: [
      "Spotlight search",
      "Spotlight bar / search field",
      "magnifier icon in the menu bar",
      "Start menu search (Windows equivalent)",
    ],
    desc: "System-wide search: apps, files, settings, calculations, definitions, web suggestions. Floating bar in the middle of the screen.",
    open: "⌘Space, or the magnifier icon in the menu bar.",
    links: [{ t: "Mac User Guide: Find what you need with Spotlight", u: SUPPORT + "mchlp1008/mac", v: true }],
  },
  controlcentre: {
    name: "Control Centre",
    list: true,
    alt: [
      "Control Center (US spelling, used by Apple)",
      "Control Centre icon (two toggles in the menu bar)",
      "quick settings",
      "Quick Settings / Action Center (Windows equivalent)",
    ],
    desc: "Panel with quick access to system controls: Wi-Fi, Bluetooth, AirDrop, Focus, Stage Manager, Screen Mirroring, Display brightness, Sound, Now Playing.",
    open: "Click the Control Centre icon (two toggles) in the menu bar.",
    links: [{ t: "Mac User Guide: Control Center", u: SUPPORT + "mchl50f94f8f/mac", v: false }],
  },
  notificationcentre: {
    name: "Notification Centre",
    list: true,
    alt: [
      "Notification Center (US spelling, used by Apple)",
      "Today view (older macOS)",
      "notification panel / sidebar",
    ],
    desc: "Column at the right edge of the screen: notifications at the top, widgets below them.",
    open: "Click the date & time in the menu bar, or swipe left with two fingers from the right edge of the trackpad.",
    links: [
      { t: "Mac User Guide: Notification Center", u: SUPPORT + "mchl2fb1258f/mac", v: false },
      { t: "HIG: Notifications", u: HIG + "notifications", v: true },
    ],
  },
  notification: {
    name: "Notification",
    list: false,
    alt: ["banner (disappears by itself)", "alert (stays until you act on it)", "notification card"],
    desc: "A single message from an app. Shown briefly in the top-right corner, then kept in Notification Centre.",
    open: "Style per app: System Settings → Notifications → app.",
    links: [{ t: "HIG: Notifications", u: HIG + "notifications", v: true }],
  },
  missioncontrol: {
    name: "Mission Control",
    list: true,
    alt: [
      "Exposé (name before 2011)",
      "window overview",
      "App Exposé = only the windows of the current app (Ctrl+↓)",
      "Task View (Windows equivalent)",
    ],
    desc: "Zoomed-out overview of all open windows of the current Space, with the Spaces bar along the top.",
    open: "F3 (Mission Control key), Ctrl+↑, swipe up with three fingers, or a hot corner.",
    links: [{ t: "Mac User Guide: Mission Control", u: SUPPORT + "mh35798/mac", v: false }],
  },
  spaces: {
    name: "Spaces",
    list: true,
    alt: [
      "desktops (Desktop 1, Desktop 2, …)",
      "virtual desktops",
      "Spaces bar (row of thumbnails at the top of Mission Control)",
      "workspaces (Linux)",
    ],
    desc: "Separate virtual desktops, each with its own windows. An app in full screen gets its own Space too.",
    open: "Switch: Ctrl+← / Ctrl+→ or swipe left/right with three fingers. Add: + at the right of the Spaces bar in Mission Control.",
    links: [{ t: "Mac User Guide: Work in multiple spaces", u: SUPPORT + "mh14112/mac", v: false }],
  },
  fullscreen: {
    name: "Full-screen app (own Space)",
    list: false,
    alt: ["full-screen mode", "full-screen Space"],
    desc: "An app in full screen occupies its own Space, shown in the Spaces bar next to the desktops.",
    open: "Green button of the window controls, or Fn+F / Ctrl+⌘F.",
    links: [{ t: "HIG: Windows", u: HIG + "windows", v: true }],
  },
  stagemanager: {
    name: "Stage Manager",
    list: true,
    alt: ["the stage (window in the centre)", "Stage Manager tile in Control Centre"],
    desc: "Window management feature: the window you work in is in the centre, other recently used apps shrink into a strip on the left. Click one in the strip to swap it in.",
    open: "Control Centre → Stage Manager, or System Settings → Desktop & Dock → Stage Manager.",
    links: [{ t: "Mac User Guide: Use Stage Manager", u: SUPPORT + "mchl534ba392/mac", v: true }],
  },
  stagestrip: {
    name: "Stage Manager strip (recent apps)",
    list: false,
    alt: ["recent apps", "the strip", "app sets / window groups"],
    desc: "Left column of Stage Manager with thumbnails of recently used apps. Apple has no special product name for it - it describes it as recent apps on the left side.",
    links: [{ t: "Mac User Guide: Use Stage Manager", u: SUPPORT + "mchl534ba392/mac", v: true }],
  },
  menu: {
    name: "Menu",
    list: true,
    alt: [
      "pull-down / drop-down menu (opened from a menu title in the menu bar)",
      "menu title = the word in the menu bar (File, Edit, …)",
      "menu item = one row; ⌘N on the right = keyboard shortcut (key equivalent)",
      "context menu / shortcut menu = menu opened with right-click (Ctrl-click)",
    ],
    desc: "A list of commands or options. Here: the File menu of Finder opened from the menu bar.",
    open: "Click a menu title in the menu bar; right-click anything for a context menu.",
    links: [{ t: "HIG: Menus", u: HIG + "menus", v: true }],
  },
  menubar: {
    name: "Menu bar",
    list: false,
    alt: ["top bar", "global menu bar"],
    desc: "Bar along the top of the screen. Left: Apple menu, app menu, menus of the active app. Right: menu bar extras, Spotlight, Control Centre, date & time.",
    links: [
      { t: "Mac User Guide: Menu bar", u: SUPPORT + "mchlp1446/mac", v: false },
      { t: "HIG: The menu bar", u: HIG + "the-menu-bar", v: true },
    ],
  },
  applemenu: {
    name: "Apple menu",
    list: false,
    alt: [" menu", "apple logo menu"],
    desc: "Always the first menu: About This Mac, System Settings, App Store, Recent Items, Force Quit, Sleep, Restart, Shut Down, Lock Screen, Log Out.",
    links: [{ t: "HIG: The menu bar", u: HIG + "the-menu-bar", v: true }],
  },
  appmenu: {
    name: "App menu",
    list: false,
    alt: ["application menu", "menu with the bold name of the active app (here: Finder / Safari)"],
    desc: "Menu named after the active app: About, Settings… (⌘,), Hide (⌘H), Quit (⌘Q).",
    links: [{ t: "HIG: The menu bar", u: HIG + "the-menu-bar", v: true }],
  },
  menuextras: {
    name: "Menu bar extras",
    list: false,
    alt: [
      "status items (NSStatusItem - developer term)",
      "status menus / status bar icons",
      "menu bar icons, menu bar apps (apps living only there, e.g. Amphetamine, TG Pro)",
      "menulets (informal)",
      "system tray / notification area (Windows equivalent)",
    ],
    desc: "Group of icons on the right side of the menu bar - Apple's own (Wi-Fi, battery, Bluetooth…) and third-party ones (here: Docker, Amphetamine, TG Pro, Dropbox). Each opens its own menu. Apps like Bartender or Ice hide / rearrange them.",
    open: "Rearrange: ⌘-drag an icon. Remove: ⌘-drag it out of the menu bar.",
    links: [
      { t: "HIG: The menu bar (Menu bar extras)", u: HIG + "the-menu-bar", v: true },
      { t: "AppKit: NSStatusItem", u: "https://developer.apple.com/documentation/appkit/nsstatusitem", v: false },
    ],
  },
  docker: {
    name: "Docker Desktop",
    list: false,
    group: "menuextras",
    alt: ["Docker whale icon", "Docker Desktop status menu"],
    desc: "Third-party: menu bar extra of Docker Desktop (whale; animates while the engine starts). Menu: Dashboard, Settings, Restart, Quit Docker Desktop.",
    links: [{ t: "Docker Desktop", u: "https://www.docker.com/products/docker-desktop/", v: false }],
  },
  amphetamine: {
    name: "Amphetamine",
    list: false,
    group: "menuextras",
    alt: ["pill icon", "keep-awake app"],
    desc: "Third-party (William Gustafson, Mac App Store): keeps the Mac awake. Click the pill to start / end a session.",
    links: [{ t: "Mac App Store: Amphetamine", u: "https://apps.apple.com/us/app/amphetamine/id937984704", v: false }],
  },
  tgpro: {
    name: "TG Pro",
    list: false,
    group: "menuextras",
    alt: ["temperature gauge", "thermometer / temperature in the menu bar", "fan control"],
    desc: "Third-party (Tunabelly Software): shows CPU / GPU temperature in the menu bar, fan speeds and fan control.",
    links: [{ t: "TG Pro", u: "https://www.tunabellysoftware.com/tgpro/", v: false }],
  },
  dropbox: {
    name: "Dropbox",
    list: false,
    group: "menuextras",
    alt: ["Dropbox open-box icon", "sync status icon"],
    desc: "Third-party: Dropbox desktop app. Shows sync status, opens recent files, preferences, pause syncing.",
    links: [{ t: "Dropbox desktop app", u: "https://www.dropbox.com/desktop", v: false }],
  },
  dialog: {
    name: "Dialog",
    list: true,
    alt: [
      "alert (Apple's term for this small dialog)",
      "modal window / modal dialog",
      "panel (Open… / Save… panels)",
      "message box (Windows)",
    ],
    desc: "A small window asking you to make a choice or provide information. Floats on its own, not attached to a window (unlike a sheet).",
    links: [{ t: "HIG: Alerts", u: HIG + "alerts", v: true }],
  },
  sheet: {
    name: "Sheet",
    list: true,
    alt: ["document-modal dialog", "attached dialog", "slide-down sheet"],
    desc: "A dialog attached to a particular window - slides down from its title bar / toolbar. Blocks only that window, the rest of the app keeps working.",
    links: [{ t: "HIG: Sheets", u: HIG + "sheets", v: true }],
  },
  tooltip: {
    name: "Tooltip",
    list: true,
    alt: ["help tag (Apple's term)", "tool tip", "hover text"],
    desc: "Small description appearing when the pointer rests over something for a moment (here: over the Share button).",
    open: "Hover and wait ~1 second.",
    links: [{ t: "HIG: Offering help", u: HIG + "offering-help", v: true }],
  },
  badge: {
    name: "Badge",
    list: true,
    alt: ["notification badge", "app icon badge", "Dock badge", "badge count", "red dot"],
    desc: "Small notification indicator on an app icon, usually a red circle with a number (here: 3 unread emails in Mail).",
    open: "On/off per app: System Settings → Notifications → app → Badge application icon.",
    links: [
      { t: "HIG: Notifications", u: HIG + "notifications", v: true },
      {
        t: "AppKit: NSDockTile.badgeLabel",
        u: "https://developer.apple.com/documentation/appkit/nsdocktile/badgelabel",
        v: false,
      },
    ],
  },
  cursor: {
    name: "Cursor / Pointer",
    list: true,
    alt: [
      "pointer (Apple's term)",
      "mouse pointer / arrow",
      "I-beam / text cursor (shape over text)",
      "spinning wait cursor / beach ball (app busy)",
    ],
    desc: "The arrow you move with your mouse or trackpad.",
    open: "Shake the mouse to make it big for a moment (Accessibility → Display → Pointer).",
    links: [
      { t: "Mac User Guide: Make the pointer easier to see", u: SUPPORT + "mchlp2920/mac", v: true },
      { t: "HIG: Pointing devices", u: HIG + "pointing-devices", v: true },
    ],
  },
  wallpaper: {
    name: "Wallpaper",
    list: true,
    alt: ["desktop picture (older Apple term)", "desktop background", "the desktop (whole area behind windows)"],
    desc: "The desktop background picture.",
    open: "System Settings → Wallpaper.",
    links: [{ t: "Mac User Guide: Choose your desktop picture", u: SUPPORT + "mchlp3013/mac", v: true }],
  },
  widget: {
    name: "Widget",
    list: true,
    alt: ["desktop widget", "Notification Centre widget", "Dashboard widget (old, removed in macOS Catalina)"],
    desc: "Small interactive or informational app element (calendar, weather, reminders…). Lives on the desktop or in Notification Centre.",
    open: "Right-click the desktop → Edit Widgets…",
    links: [
      { t: "Mac User Guide: Add and customize widgets", u: SUPPORT + "mchl52be5da5/mac", v: true },
      { t: "HIG: Widgets", u: HIG + "widgets", v: true },
    ],
  },
  dock: {
    name: "Dock",
    list: false,
    alt: ["taskbar (Windows equivalent)", "app launcher bar"],
    desc: "Bar at the bottom: apps on the left, separator, then Downloads stack, minimized windows and Trash. A dot under an icon = the app is running.",
    links: [
      { t: "Mac User Guide: Use the Dock", u: SUPPORT + "mh35859/mac", v: true },
      { t: "HIG: Dock menus", u: HIG + "dock-menus", v: true },
    ],
  },
  settings: {
    name: "System Settings",
    list: false,
    alt: ["System Preferences (name until macOS Ventura)", "gear icon"],
    desc: "App with all settings of the system.",
    links: [],
  },
  windowcontrols: {
    name: "Window controls",
    list: false,
    alt: ["traffic lights", "close / minimize / zoom (full screen) buttons"],
    desc: "Red = close, yellow = minimize to the Dock, green = full screen / tile the window.",
    links: [{ t: "HIG: Windows", u: HIG + "windows", v: true }],
  },
  toolbar: {
    name: "Toolbar (title bar)",
    list: false,
    alt: ["title bar", "window toolbar", "unified toolbar"],
    desc: "Top area of a window: window title, back / forward, view options, Share, Tags, Search.",
    links: [{ t: "HIG: Windows", u: HIG + "windows", v: true }],
  },
  sidebar: {
    name: "Sidebar",
    list: false,
    alt: ["Finder sidebar", "source list"],
    desc: "Left column of a Finder window: Favourites, iCloud, Locations, Tags.",
    links: [],
  },
};

const popId = (key) => "mac-ui-pop-" + key;

// small DOM helper: element with class and text (text never parsed as html)
function h(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) {
    el.className = cls;
  }
  if (text !== undefined) {
    el.textContent = text;
  }
  return el;
}

// list of links, unverified ones get grey "(link not verified)" note
function linksList(links) {
  const ul = h("ul");
  links.forEach((l) => {
    const li = h("li");
    const a = h("a", "", l.t);
    a.href = l.u;
    a.target = "_blank";
    a.rel = "noopener";
    li.appendChild(a);
    if (l.v === false) {
      li.appendChild(h("span", "unverified", " (link not verified)"));
    }
    ul.appendChild(li);
  });
  return ul;
}

// 2. one popover per element
const host = document.getElementById("mac-ui-popovers");

Object.entries(ELEMENTS).forEach(([key, el]) => {
  const pop = h("div", "mac-ui-pop bottom");
  pop.id = popId(key);
  pop.setAttribute("popover", "manual");
  pop.setAttribute("data-popover", "");
  pop.setAttribute("data-testid", popId(key));

  // visible only in lock mode (class "locked")
  pop.appendChild(h("div", "lock-note", "📌 Locked - click outside the picture or press Esc to release"));

  const title = h("div", "t", el.name);
  title.appendChild(el.list ? h("span", "tag", "on the list") : h("span", "tag extra", "extra"));
  pop.appendChild(title);

  // element which is one of a group (e.g. third-party icon in Menu bar extras): show name of the group
  if (el.group) {
    pop.appendChild(h("div", "label", "Part of: " + ELEMENTS[el.group].name + " (" + ELEMENTS[el.group].alt[0] + ")"));
  }

  pop.appendChild(h("div", "", el.desc));

  if (el.alt.length) {
    pop.appendChild(h("div", "label", "Also called:"));
    const ul = h("ul");
    el.alt.forEach((a) => ul.appendChild(h("li", "", a)));
    pop.appendChild(ul);
  }

  if (el.open) {
    pop.appendChild(h("div", "label", "How to open:"));
    pop.appendChild(h("div", "", el.open));
  }

  if (el.links.length) {
    pop.appendChild(h("div", "label", "Official:"));
    pop.appendChild(linksList(el.links));
  }

  host.appendChild(pop);
});

// 3. hover / lock behaviour (see top comment)
const SHOW_DELAY = 250;
const HIDE_DELAY = 300;
let current = null; // { hs, pop } - popover shown now
let locked = false;
let showTimer;
let hideTimer;

// shows popover of the hotspot anchored to it (each hotspot has own anchor-name, set below)
function show(hs) {
  if (current && current.hs === hs) {
    return;
  }
  hideNow();
  const pop = document.getElementById(popId(hs.dataset.k));
  pop.style.positionAnchor = hs.style.anchorName;
  pop.showPopover();
  current = { hs, pop };
}

// hides current popover and leaves lock mode
function hideNow() {
  clearTimeout(showTimer);
  clearTimeout(hideTimer);
  if (current) {
    if (current.pop.matches(":popover-open")) {
      current.pop.hidePopover();
    }
    current.pop.classList.remove("locked");
    current.hs.classList.remove("hs-locked");
  }
  current = null;
  locked = false;
}

function scheduleShow(hs) {
  if (locked) {
    return;
  }
  clearTimeout(showTimer);
  clearTimeout(hideTimer);
  if (current) {
    // already in hover mode: switch without delay
    show(hs);
  } else {
    showTimer = setTimeout(() => show(hs), SHOW_DELAY);
  }
}

function scheduleHide() {
  clearTimeout(showTimer);
  if (locked) {
    return;
  }
  clearTimeout(hideTimer);
  hideTimer = setTimeout(hideNow, HIDE_DELAY);
}

function lock(hs) {
  show(hs);
  clearTimeout(showTimer);
  clearTimeout(hideTimer);
  locked = true;
  current.pop.classList.add("locked");
  current.hs.classList.add("hs-locked");
}

// pointer moved from hotspot onto its popover (to click a link): keep it open
document.querySelectorAll(".mac-ui-pop").forEach((pop) => {
  pop.addEventListener("pointerenter", () => clearTimeout(hideTimer));
  pop.addEventListener("pointerleave", scheduleHide);
});

// release lock: pointer down outside the picture of the locked hotspot and outside the popover
document.addEventListener("pointerdown", (e) => {
  if (!locked) {
    return;
  }
  if (e.target.closest(".mac-ui-pop")) {
    return;
  }
  if (e.target.closest(".mac-scene") === current.hs.closest(".mac-scene")) {
    return;
  }
  hideNow();
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && current) {
    hideNow();
  }
});

document.querySelectorAll(".mac-ui-picture .hs").forEach((hs, i) => {
  const key = hs.dataset.k;
  const el = ELEMENTS[key];
  hs.type = "button";
  if (el) {
    hs.style.anchorName = "--mac-ui-hs-" + i;
    hs.addEventListener("pointerenter", () => scheduleShow(hs));
    hs.addEventListener("pointerleave", scheduleHide);
    hs.addEventListener("focus", () => scheduleShow(hs));
    hs.addEventListener("blur", scheduleHide);
    hs.addEventListener("click", () => lock(hs));
    hs.setAttribute("aria-label", el.name);
    hs.dataset.name = el.name;

    /**
     * Real text node with the name (not css ::after content): shown by "show all names" checkbox,
     * then searchable with the browser's find in page (⌘F) - browser scrolls to it and highlights it.
     */
    hs.appendChild(h("span", "hs-name", el.name));
  } else {
    console.error(`mac/ui: hotspot data-k="${key}" has no entry in ELEMENTS`, hs);
    hs.classList.add("hs-missing");
  }
});

/**
 * 4. glossary: one row per element, elements from the list first.
 * Click on the name scrolls to the first hotspot of that element and opens its popover.
 */
const tbody = document.querySelector("#mac-ui-glossary tbody");

Object.entries(ELEMENTS)
  .sort(([, a], [, b]) => Number(b.list) - Number(a.list) || a.name.localeCompare(b.name))
  .forEach(([key, el]) => {
    const tr = h("tr");

    const tdName = h("td");
    const btn = h("button", "", el.name);
    btn.type = "button";
    btn.setAttribute("data-testid", "mac-ui-glossary-" + key);
    btn.addEventListener("click", () => {
      const hs = document.querySelector(`.mac-ui-picture .hs[data-k="${key}"]`);
      hs.scrollIntoView({ behavior: "smooth", block: "center" });
      hs.classList.add("flash");
      setTimeout(() => {
        hs.classList.remove("flash");
        hs.click();
      }, 700);
    });
    tdName.appendChild(btn);
    tr.appendChild(tdName);

    tr.appendChild(h("td", "", el.list ? "yes" : "extra"));
    tr.appendChild(h("td", "", el.alt.join("; ")));

    // pictures in which this element has a hotspot
    const tdWhere = h("td");
    const pictures = new Set(
      [...document.querySelectorAll(`.mac-ui-picture .hs[data-k="${key}"]`)].map((hs) => hs.closest(".mac-ui-picture"))
    );
    pictures.forEach((p) => {
      const a = h("a", "", p.dataset.title);
      a.href = "#" + p.id;
      tdWhere.appendChild(a);
      tdWhere.appendChild(h("br"));
    });
    tr.appendChild(tdWhere);

    const tdLinks = h("td");
    tdLinks.appendChild(linksList(el.links));
    tr.appendChild(tdLinks);

    tbody.appendChild(tr);
  });

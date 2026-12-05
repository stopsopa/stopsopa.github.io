# Conversation Context - macOS UI elements page (pages/mac/ui)

## Overview

Page `pages/mac/ui/index.html`: interactive svg "pictures" of the macOS UI. Hover / focus / click any part of a
picture and a popover shows the name of that UI element, alternative names, how to open it and official Apple links.
Purpose (user's words): "to not have any doubts how each element is called in the future".

## Objectives and Background

- Inspiration: Apple's labelled screenshots of the macOS desktop (Apple menu, App menu, Help menu, Finder window,
  The desktop, Menu bar, Control Center, Wi-Fi, Finder, System Settings, Dock).
- Elements required by the user ("the list"):

| Name                | Description                                                       |
| ------------------- | ----------------------------------------------------------------- |
| Finder              | macOS's file management application                               |
| Spotlight           | System-wide search                                                |
| Control Centre      | Quick access to system controls                                   |
| Notification Centre | Notifications and widgets                                         |
| Mission Control     | Overview of open windows and desktops                             |
| Stage Manager       | Window management feature                                         |
| Spaces              | Separate virtual desktops                                         |
| Menu                | A list of commands or options                                     |
| Dialog              | A small window asking you to make a choice or provide information |
| Sheet               | A dialog attached to a particular window                          |
| Tooltip             | Small description appearing when hovering over something          |
| Badge               | Small notification indicator, often a red circle with a number    |
| Cursor / Pointer    | The arrow you move with your mouse or trackpad                    |
| Wallpaper           | The desktop background picture                                    |
| Widget              | Small interactive or informational app element                    |

- Requirements from the user:
  - smallest possible number of interactive pictures
  - hover / click behaviour, popovers made with the `popover` skill
  - popovers list alternative names of each element
  - links to the most official pages about each element
  - default page setup of the project (github.js), linked from parent `pages/mac/index.template.html`
  - everything documented here, in the structure of the `context-logger` skill

## Important Decisions and Rationale

- **4 pictures** (minimum found that keeps every picture readable and physically plausible):
  1. Desktop (`#mac-ui-desktop`): wallpaper, menu bar (Apple menu, app menu, opened File menu, menu bar extras,
     Spotlight / Control Centre icons, clock), desktop widgets, Finder window (window controls, toolbar, sidebar)
     with attached sheet, tooltip on Share button + pointer, floating dialog (alert), Dock with Finder icon,
     System Settings icon and badge on Mail.
  2. Overlays (`#mac-ui-overlays`): Spotlight, Control Centre (with Stage Manager tile), Notification Centre
     (notifications + widgets). Not possible at once in real macOS - stated in the picture.
  3. Mission Control + Spaces (`#mac-ui-mission`): Spaces bar (Desktop 1, Desktop 2, full-screen Safari, +),
     spread windows.
  4. Stage Manager (`#mac-ui-stage`): strip of recent apps left, window on the stage, Dock.
  - Spaces merged into Mission Control (Spaces bar lives there). Stage Manager can't be merged with anything.
- **Hotspots are html `<button class="hs">` over the svg, not svg elements.** `popovertarget` / `interestfor` work
  natively only on `<button>` / `<a href>`; svg elements would need popover.js and `showPopover({ source })`
  which expects an HTMLElement. Buttons also give keyboard focus for free.
- Hotspot coordinates are in units of the svg viewBox `0 0 1600 1000`: `style="--x; --y; --w; --h"`, converted to %
  in ui.css. The scene has `aspect-ratio: 16 / 10` so % match the svg exactly.
- Later hotspots in the DOM are on top: order = big areas first, small details last.
- **Single source of truth `ELEMENTS` in ui.js**: popovers and glossary table are generated from it.
- One popover per element (`#mac-ui-pop-KEY`), shared by all hotspots of that element.
- **Hover / lock behaviour (3rd request, replaced the first version)**:
  - First version: `popover="auto"` + `interestfor` (+ polyfill) + `popovertarget` show. User's complaint: popover
    stayed after hover out and disappeared on hovering another element; no way to pin one on purpose.
  - Now required and implemented (all in ui.js, `popover="manual"`, no `interestfor`, polyfill removed):
    - hover mode: hover (or keyboard focus) shows (250ms delay, no delay when switching between hotspots),
      leaving hotspot + popover hides (300ms, so the pointer can move onto the popover to click links)
    - click / Enter / Space on a hotspot = **lock**: popover stays, hover is ignored; click on another hotspot locks
      that one instead
    - release: pointer down outside the picture (`.mac-scene`) of the locked hotspot and outside the popover, or Esc;
      then hover mode returns. Clicks inside the same picture (not on a hotspot) keep the lock.
    - lock indication: popover gets class `locked` - darker background (#e8ecf4), 2px blue frame, stronger shadow,
      blue strip on top "📌 Locked - click outside the picture or press Esc to release"; locked hotspot gets
      `hs-locked` (solid blue outline + blue tint) so it is visible which element the popover belongs to.
  - Anchoring: every hotspot gets unique `anchor-name: --mac-ui-hs-N`, popover gets inline `position-anchor` before
    `showPopover()` (inline style overrides `position-anchor: auto` of popover.css; works without
    `showPopover({ source })`).
  - Glossary click: pointer down releases the old lock, then `hs.click()` locks the new one.
- Extra elements (not on the list, but visible and named in Apple's screenshots): Menu bar, Apple menu, App menu,
  Menu bar extras, Dock, System Settings, Window controls, Toolbar, Sidebar, Notification, Full-screen app,
  Stage Manager strip. Marked "extra" in popovers, the list ones "on the list".
- Shared svg `<defs>` (gradients, shadow filter, app icon `<symbol>`s, right side of menu bar `#mac-ui-mbr`) in one
  hidden svg (not `display: none` - breaks gradients in some browsers).
- "show all names" checkbox (`#mac-ui-show-names`) prints every hotspot name over the pictures.
  First version used css `::after { content: attr(data-name) }` - **not findable with browser find in page (⌘F)**
  (generated content is not part of the DOM text). Fixed: ui.js appends real `<span class="hs-name">` text into
  every hotspot, css shows it only when the checkbox is checked (`:has`). With the checkbox off the labels are
  `display: none`, so ⌘F doesn't find them there (the glossary table is always findable).
- **Menu bar extras (2nd request)**: the user asked for third-party icons in the menu bar (Docker, Amphetamine,
  TG Pro, Dropbox) and for the name of all such icons as a whole.
  - Name of the group: **Menu bar extras** (Apple's HIG term); developer term **status items** (`NSStatusItem`);
    informal: status menus, menu bar icons / menu bar apps, menulets; Windows equivalent: system tray.
    Apple uses the same term for its own icons (Wi-Fi, battery…) - no separate official name for third-party ones.
  - Icons drawn in the shared `#mac-ui-mbr` symbol (x 1127-1272), so they appear in every picture with a menu bar.
  - Hotspots: one wide `menuextras` hotspot (x 1118-1340, includes Wi-Fi) for the group + one small hotspot per app
    on top of it (`docker`, `amphetamine`, `tgpro`, `dropbox`) in all 3 pictures with a menu bar.
    The group stays hoverable in the gaps between icons and over Wi-Fi.
  - New optional `group` field in ELEMENTS: app popovers show "Part of: Menu bar extras (status items …)".
  - Links to vendor pages of the 4 apps are from memory - marked unverified.
- Glossary table at the bottom: click a name -> scrolls to the first hotspot, flashes it, opens its popover.
- Page setup choices (page skill asks about them, defaulted without asking to do it in one go): TOC yes
  (auto-generated from h2), no domain-replace promise script, no `allLoaded` script, `wide` body attribute
  (pictures need width), `<title>stopsopa.github.io</title>`.

## Requirements and Constraints

- Plain css with nesting, styles local to the page (ui.css), data-testid on every interactive element
  (hotspots `mac-ui-<picture>-<what>`, popovers `mac-ui-pop-<key>`, glossary `mac-ui-glossary-<key>`,
  checkbox `mac-ui-show-names`).
- popover.css copied verbatim from the popover skill into this directory (changes must be reported upstream,
  see the skill's [report-tweaks]).
- interestfor polyfill no longer used (behaviour is custom, see "Hover / lock behaviour").
- No headings inside popovers (github.js would give them anchors / TOC entries).

## Research and Sources

Verified (seen in Apple's Mac User Guide table of contents or HTTP 200 of HIG pages):

- Spotlight: https://support.apple.com/guide/mac-help/mchlp1008/mac
- Stage Manager: https://support.apple.com/guide/mac-help/mchl534ba392/mac
- Wallpaper: https://support.apple.com/guide/mac-help/mchlp3013/mac
- Widgets: https://support.apple.com/guide/mac-help/mchl52be5da5/mac
- Pointer: https://support.apple.com/guide/mac-help/mchlp2920/mac
- Dock: https://support.apple.com/guide/mac-help/mh35859/mac (also already linked from pages/mac/index.template.html)
- HIG: menus, the-menu-bar, alerts, sheets, windows, popovers, offering-help, widgets, pointing-devices,
  notifications, dock-menus, app-icons under https://developer.apple.com/design/human-interface-guidelines/

Not verified (from memory, marked "(link not verified)" on the page):

- Finder `mchlp2605`, Control Center `mchl50f94f8f`, Notification Center `mchl2fb1258f`,
  Mission Control `mh35798`, Spaces `mh14112`, Menu bar `mchlp1446`,
  AppKit `NSDockTile.badgeLabel` (badge).
- A research sub-agent reported long-form urls for Finder / Control Center / Notification Center / Menu bar with ids
  like `mchlws12345m2`, `mchlc9d0e1f2` - looked fabricated (sequential patterns), so they were NOT used.
- HIG `badges` slug returns 404 - no dedicated HIG page for badges.

Terminology findings used in popovers:

- Tooltip = "help tag" in Apple's terminology; Dialog = "alert" (small) or "panel" (Open/Save); Cursor = "pointer";
  Wallpaper = "desktop picture" (older); Mission Control = "Exposé" (old); System Settings = "System Preferences"
  until Ventura; Dashboard widgets removed in Catalina; Apple spells "Control Center" / "Notification Center" (US).

## Current State

Done:

- `pages/mac/ui/index.html` - 4 pictures, glossary, github.js setup
- `pages/mac/ui/ui.js` - ELEMENTS data, popovers, hotspot wiring, glossary
- `pages/mac/ui/ui.css` - scene / hotspot / popover / glossary styles
- `pages/mac/ui/popover.css` - copy from the popover skill
- link added in `pages/mac/index.template.html` (TOC list)

Not checked in a browser yet (no commands are run by the AI in this project).

## Open Questions

- Verify the unverified Apple links listed above (open them, replace if redirected / 404).
- Visual check of hotspot alignment and popover placement in Chrome and Safari (Safari: anchor positioning support).

## Next Steps

- User runs the dev server and checks the page; fix coordinates / links after feedback.
- Possible e2e test: hover `mac-ui-desktop-badge` -> `mac-ui-pop-badge` visible.

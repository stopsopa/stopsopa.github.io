---
name: key-span-tooltip-vanilla
description: key-span-tooltip-vanilla
license: GPL-2.0-only
metadata:
  author: stopsopa
  version: "1.0.0"
  website: https://github.com/stopsopa/stopsopa.github.io
  created: "2026-12-31 09:12:09"
---

# Show the shortcut of a button on hover (Plain HTML / JavaScript)

Sits in the middle between `keys-opus56` and `popover-vanilla-toggletip`. Its only job: show the user, on mouse hover, what
keybinding is on the given button. Read those skills for the setup. Hover on a `<span>` needs also `popover.js`, it
comes with `popover-vanilla-tooltip`.

**Why the span**: a button can point to only one popover. The shortcut is bound to a `<span>` around it, so the button
can still have its own tooltip or menu.

## Example

```html
<span class="keybinding-wrap" popovertarget="tip-save" popovertargetaction="hide" data-popover-hover>
  <button type="button" data-keybinding="alt+s">Save</button>
</span>
<span id="tip-save" popover="hint" data-popover class="bottomright keybinding-tip"></span>
```

(where `bottomright` position is default, you can be asked to change that)

And then we have to somewhere in the code once

```html
<style>
  /* as big as the button, otherwise the tooltip covers it */
  .keybinding-wrap {
    display: inline-flex;
  }
</style>

<script type="module">
  import { activate, formatShortcut } from "./keys/keys.js";

  activate({
    onCreated(el) {
      const id = el.closest(".keybinding-wrap")?.getAttribute("popovertarget");
      if (id) document.getElementById(id).textContent = formatShortcut(el);
    },
  });
</script>
```

`popovertargetaction="hide"` has to stay: without it every click of the button toggles the tooltip.

## Button with its own tooltip

`popover="manual"` on the shortcut, because two hints close each other, and a different side:

```html
<span class="keybinding-wrap" popovertarget="tip-save" popovertargetaction="hide" data-popover-hover>
  <button type="button" interestfor="tip-info" data-keybinding="alt+s">Save</button>
</span>
<span id="tip-save" popover="manual" data-popover class="bottomright keybinding-tip"></span>
<span id="tip-info" popover="hint" data-popover class="top tooltip">Saves the project</span>
```

## Button in a group

The same: the span is around the button, the tooltip is bound to the span, the button stays free for its own tooltips.
If css of the group styles only direct children (`.group > button`), extend that css to
`.group > .keybinding-wrap > button`. Don't drop the span.

```html
<div class="button-group">
  <button type="button">Day</button>
  <span class="keybinding-wrap" popovertarget="tip-week" popovertargetaction="hide" data-popover-hover>
    <button type="button" data-keybinding="alt+o">Week</button>
  </span>
  <button type="button">Month</button>
</div>
<span id="tip-week" popover="hint" data-popover class="bottomright keybinding-tip"></span>
```

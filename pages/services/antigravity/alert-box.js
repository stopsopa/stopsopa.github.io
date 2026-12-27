/**
 * AlertBox Web Component
 *
 * A reusable alert/callout component with GitHub-style alerts.
 * Supports five types: note, tip, important, warning, and caution.
 *
 * Usage:
 * <alert-box type="note">Your message here</alert-box>
 * <alert-box type="warning">Warning message with <strong>HTML</strong></alert-box>
 *
 * @element alert-box
 * @attr {string} type - The alert type: "note", "tip", "important", "warning", or "caution"
 * @slot - Default slot for alert content (accepts HTML)
 */
class AlertBox extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
  }

  connectedCallback() {
    this.render();
  }

  static get observedAttributes() {
    return ["type", "data-oneline", "alert"];
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue !== newValue) {
      this.render();
    }
  }

  /**
   * Convert hex color to rgba with alpha transparency
   * @param {string} hex - Hex color code (e.g., '#ddf4ff')
   * @param {number} alpha - Alpha value (0-1)
   * @returns {string} RGBA color string
   */
  hexToRgba(hex, alpha = 0.5) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  /**
   * Get configuration for the specified alert type
   * @returns {Object} Configuration object with color, bg, border, label, and icon
   */
  getConfig() {
    const type = this.getAttribute("type") || "note";

    const configs = {
      note: {
        color: "#0969da",
        bg: "#ddf4ff",
        border: "#54aeff",
        label: "Note",
        icon: "M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM6.5 7.75A.75.75 0 0 1 7.25 7h1a.75.75 0 0 1 .75.75v2.75h.25a.75.75 0 0 1 0 1.5h-2a.75.75 0 0 1 0-1.5h.25v-2h-.25a.75.75 0 0 1-.75-.75ZM8 6a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z",
      },
      tip: {
        color: "#1a7f37",
        bg: "#dafbe1",
        border: "#4ac26b",
        label: "Tip",
        icon: "M8 1.5c-2.363 0-4 1.69-4 3.75 0 .984.424 1.625.984 2.304l.214.253c.223.264.47.556.673.848.284.411.537.896.621 1.49a.75.75 0 0 1-1.484.211c-.04-.282-.163-.547-.37-.847a8.456 8.456 0 0 0-.542-.68c-.084-.1-.173-.205-.268-.32C3.201 7.75 2.5 6.766 2.5 5.25 2.5 2.31 4.863 0 8 0s5.5 2.31 5.5 5.25c0 1.516-.701 2.5-1.328 3.259-.095.115-.184.22-.268.319-.207.245-.383.453-.541.681-.208.3-.33.565-.37.847a.751.751 0 0 1-1.485-.212c.084-.593.337-1.078.621-1.489.203-.292.45-.584.673-.848.075-.088.147-.173.213-.253.561-.679.985-1.32.985-2.304 0-2.06-1.637-3.75-4-3.75ZM5.75 12h4.5a.75.75 0 0 1 0 1.5h-4.5a.75.75 0 0 1 0-1.5ZM6 15.25a.75.75 0 0 1 .75-.75h2.5a.75.75 0 0 1 0 1.5h-2.5a.75.75 0 0 1-.75-.75Z",
      },
      important: {
        color: "#8250df",
        bg: "#fbefff",
        border: "#bf8aff",
        label: "Important",
        icon: "M0 1.75C0 .784.784 0 1.75 0h12.5C15.216 0 16 .784 16 1.75v9.5A1.75 1.75 0 0 1 14.25 13H8.06l-2.573 2.573A1.458 1.458 0 0 1 3 14.543V13H1.75A1.75 1.75 0 0 1 0 11.25Zm1.75-.25a.25.25 0 0 0-.25.25v9.5c0 .138.112.25.25.25h2a.75.75 0 0 1 .75.75v2.19l2.72-2.72a.749.749 0 0 1 .53-.22h6.5a.25.25 0 0 0 .25-.25v-9.5a.25.25 0 0 0-.25-.25Zm7 2.25v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 9a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z",
      },
      warning: {
        color: "#9a6700",
        bg: "#fff8c5",
        border: "#d4a72c",
        label: "Warning",
        icon: "M6.457 1.047c.659-1.234 2.427-1.234 3.086 0l6.082 11.378A1.75 1.75 0 0 1 14.082 15H1.918a1.75 1.75 0 0 1-1.543-2.575Zm1.763.707a.25.25 0 0 0-.44 0L1.698 13.132a.25.25 0 0 0 .22.368h12.164a.25.25 0 0 0 .22-.368Zm.53 3.996v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 11a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z",
      },
      caution: {
        color: "#d1242f",
        bg: "#ffebe9",
        border: "#ff8182",
        label: "Caution",
        icon: "M4.47.22A.749.749 0 0 1 5 0h6c.199 0 .389.079.53.22l4.25 4.25c.141.14.22.331.22.53v6a.749.749 0 0 1-.22.53l-4.25 4.25A.749.749 0 0 1 11 16H5a.749.749 0 0 1-.53-.22L.22 11.53A.749.749 0 0 1 0 11V5c0-.199.079-.389.22-.53Zm.84 1.28L1.5 5.31v5.38l3.81 3.81h5.38l3.81-3.81V5.31L10.69 1.5ZM8 4a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 8 4Zm0 8a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z",
      },
    };

    return configs[type] || configs.note;
  }

  /**
   * Render the component's shadow DOM
   */
  render() {
    const config = this.getConfig();
    const isOneline = this.hasAttribute("data-oneline");
    const bgColor = this.hexToRgba(config.bg, 0.5);

    // Get the custom alert label if specified, otherwise use the default
    const customAlert = this.getAttribute("alert");
    const labelText = customAlert || config.label;

    if (isOneline) {
      // One-line layout: icon + label + content on same line
      this.shadowRoot.innerHTML = `
        <style>
          :host {
            display: block;
            margin: 16px 0;
          }

          .alert-box {
            display: flex;
            flex-direction: row;
            align-items: flex-start;
            padding: 8px 16px;
            border-left: 4px solid ${config.border};
            background-color: ${bgColor};
            font-size: 14px;
            line-height: 1.6;
          }

          .icon {
            flex-shrink: 0;
            width: 16px;
            height: 16px;
            margin-right: 8px;
            margin-top: 2px;
            fill: ${config.color};
          }

          .label {
            flex-shrink: 0;
            font-weight: 600;
            color: ${config.color};
            margin-right: 8px;
          }

          .content {
            flex: 1;
            color: #24292f;
          }

          .content ::slotted(*) {
            margin: 0;
          }

          .content ::slotted(*:not(:last-child)) {
            margin-bottom: 8px;
          }
        </style>
        <div class="alert-box">
          <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
            <path d="${config.icon}"></path>
          </svg>
          <div class="label">${labelText}</div>
          <div class="content">
            <slot></slot>
          </div>
        </div>
      `;
    } else {
      // Multi-line layout: header (icon + label) above content
      this.shadowRoot.innerHTML = `
        <style>
          :host {
            display: block;
            margin: 16px 0;
          }

          .alert-box {
            display: flex;
            flex-direction: column;
            padding: 8px 16px;
            border-left: 4px solid ${config.border};
            background-color: ${bgColor};
            font-size: 14px;
            line-height: 1.6;
          }

          .header {
            display: flex;
            align-items: flex-start;
            margin-bottom: 4px;
          }

          .icon {
            flex-shrink: 0;
            width: 16px;
            height: 16px;
            margin-right: 8px;
            margin-top: 2px;
            fill: ${config.color};
          }

          .label {
            font-weight: 600;
            color: ${config.color};
          }

          .content {
            color: #24292f;
          }

          .content ::slotted(*) {
            margin: 0;
          }

          .content ::slotted(*:not(:last-child)) {
            margin-bottom: 8px;
          }
        </style>
        <div class="alert-box">
          <div class="header">
            <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
              <path d="${config.icon}"></path>
            </svg>
            <div class="label">${labelText}</div>
          </div>
          <div class="content">
            <slot></slot>
          </div>
        </div>
      `;
    }
  }
}

// Register the custom element if it hasn't been defined yet
if (!customElements.get("alert-box")) {
  customElements.define("alert-box", AlertBox);
}

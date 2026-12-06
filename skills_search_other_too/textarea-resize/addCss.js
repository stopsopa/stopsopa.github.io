/**
 * =================
 * Transpiled with transpile.ts, see transpile.ignore
 * =================
 */
function removeCss(options = {}) {
  const { id } = options;
  if (typeof id !== "string" || !id.trim()) {
    return;
  }
  const styleId = `css_${id.trim()}`;
  const styleElement = document.querySelector(`#${styleId}`);
  if (styleElement) {
    styleElement.remove();
  }
}
function addCss(css, options = {}) {
  const { id } = options;
  let styleId;
  let styleElement;
  const head = document.head || document.getElementsByTagName("head")[0];
  if (typeof id === "string" && id.trim()) {
    styleId = `css_${id.trim()}`;
    styleElement = document.querySelector(`#${styleId}`);
  }
  if (!styleElement) {
    styleElement = document.createElement("style");
    if (styleId) {
      styleElement.id = styleId;
    }
    head.appendChild(styleElement);
  }
  styleElement.textContent = css;
  return {
    unmountStyle: () => {
      styleElement?.remove();
    },
    styleElement
  };
}
export {
  addCss,
  removeCss
};

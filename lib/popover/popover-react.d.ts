/**
 * TypeScript + React only: attributes React passes to the DOM, but its types do not know (yet).
 * Copy this file into your project (anywhere tsconfig.json "include" covers), nothing to import.
 *
 *   <button interestfor="id">                    native, interest invokers (Chrome / Edge 142+, polyfill elsewhere)
 *   <span popoverTarget="id">                    natively only on <button> / <input>, on any element with popover.js
 *   <span popoverTarget="id" data-popover-hover> data-* attributes need no types
 *
 * Demo: https://stopsopa.github.io/popover/
 */
import "react";

declare module "react" {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- module augmentation: the name has to match the one of React
  interface HTMLAttributes<T> {
    /** interest invokers: https://developer.mozilla.org/en-US/docs/Web/API/Popover_API/Using_interest_invokers */
    interestfor?: string;
    /** natively only on <button> / <input>. With popover.js on any element */
    popoverTarget?: string;
    popoverTargetAction?: "hide" | "show" | "toggle";
  }
}

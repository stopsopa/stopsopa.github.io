/**
 * Popover attributes React 18 types don't know in lowercase form.
 * React 18 passes unknown lowercase attributes to the DOM unchanged, so we write them lowercase in JSX:
 *
 *   <button popovertarget="id" popovertargetaction="show" interestfor="id">
 *
 * Based on popover-react.d.ts of the popover skill (that one targets React 19 camelCase names).
 */
import "react";

declare module "react" {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- module augmentation: the name has to match the one of React
  interface HTMLAttributes<T> {
    /** interest invokers: https://developer.mozilla.org/en-US/docs/Web/API/Popover_API/Using_interest_invokers */
    interestfor?: string;
    popovertarget?: string;
    popovertargetaction?: "hide" | "show" | "toggle";
  }
}

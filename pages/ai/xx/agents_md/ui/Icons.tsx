/**
 * Icons of the buttons of a row of the tab "Snippets" (SearchTab.tsx): inline svg, colour of the text around
 * (currentColor), 16px. Buttons with an icon only take much less room in the table than labels - the label is in
 * the tooltip and in "aria-label" of the button.
 *
 *   <button aria-label="clone"><CloneIcon /></button>
 *
 * Source of every icon: /ai.md "stopsopa-icon" ("stopsopa_icons" skill), files in /svg.
 * <PlaceholderIcon phrase="edit" />: dashed square with "?" - an icon which was not picked yet
 * (found later by data-icon-placeholder="edit" and replaced with the picked one).
 */
import React from "react";

// svg/coolicons-copy.svg (coolicons:copy)
export function CloneIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
        d="M3 9a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm4-6h12a2 2 0 0 1 2 2v12"
      />
    </svg>
  );
}

// svg/gg-trash.svg (gg:trash)
export function TrashIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <g fill="currentColor">
        <path
          fillRule="evenodd"
          d="M17 5V4a2 2 0 0 0-2-2H9a2 2 0 0 0-2 2v1H4a1 1 0 0 0 0 2h1v11a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3V7h1a1 1 0 1 0 0-2zm-2-1H9v1h6zm2 3H7v11a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1z"
          clipRule="evenodd"
        />
        <path d="M9 9h2v8H9zm4 0h2v8h-2z" />
      </g>
    </svg>
  );
}

// svg/fa7-solid-edit.svg (fa7-solid:edit, Font Awesome Free, license CC BY 4.0: https://fontawesome.com/license/free)
export function EditIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 640 640" aria-hidden="true">
      <path
        fill="currentColor"
        d="M535.6 85.7c-21.9-21.9-57.3-21.9-79.2 0L432 110.1l97.9 97.9l24.4-24.4c21.9-21.9 21.9-57.3 0-79.2zm-299.2 220c-6.1 6.1-10.8 13.6-13.5 21.9l-29.6 88.8c-2.9 8.6-.6 18.1 5.8 24.6s15.9 8.7 24.6 5.8l88.8-29.6c8.2-2.7 15.7-7.4 21.9-13.5L496 241.9L398.1 144zM160 128c-53 0-96 43-96 96v256c0 53 43 96 96 96h256c53 0 96-43 96-96v-96c0-17.7-14.3-32-32-32s-32 14.3-32 32v96c0 17.7-14.3 32-32 32H160c-17.7 0-32-14.3-32-32V224c0-17.7 14.3-32 32-32h96c17.7 0 32-14.3 32-32s-14.3-32-32-32z"
      />
    </svg>
  );
}

// svg/uix-sharp-detach.svg (uix-sharp:detach)
export function DetachIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="none"
        stroke="currentColor"
        strokeLinecap="square"
        strokeMiterlimit="3.5"
        strokeWidth="1.5"
        d="m18.5 11.5l-1.485 1.485m-3.96 3.96L11.75 18.25q-.161.109-.331.204q-.169.095-.346.175q-.178.079-.361.144q-.184.064-.372.112t-.38.08t-.385.047t-.388.013t-.388-.02q-.194-.018-.385-.053t-.379-.086q-.187-.052-.369-.119q-.183-.067-.359-.15q-.175-.083-.343-.181t-.328-.209q-.159-.112-.307-.237q-.149-.125-.287-.262q-.137-.138-.262-.287t-.237-.307t-.209-.328q-.098-.168-.181-.343t-.15-.359q-.067-.182-.119-.369q-.051-.188-.086-.379t-.053-.385q-.019-.193-.02-.388q-.002-.194.013-.388q.015-.193.047-.385t.08-.38t.112-.372q.065-.183.144-.361q.08-.177.175-.346q.095-.17.204-.331l1.25-1.25m3.96-3.96l2.54-2.54q.104-.104.219-.198q.114-.094.236-.176q.123-.082.253-.151q.131-.07.267-.126q.136-.057.278-.1q.141-.043.286-.071q.145-.029.291-.044q.147-.014.295-.014t.295.014q.146.015.291.044t.286.071q.142.043.278.1q.136.056.267.126q.13.069.253.151q.122.082.236.176q.115.094.219.198t.198.219q.094.114.176.236q.082.123.151.253q.07.131.126.267q.057.136.1.278q.043.141.071.286q.029.145.044.291q.014.147.014.295t-.014.295q-.015.146-.044.291t-.071.286q-.043.142-.1.278q-.056.136-.126.267q-.069.13-.151.253q-.082.122-.176.236q-.094.115-.198.219l-2.551 2.551m-3.96 3.96l-.239.239q-.104.05-.215.083t-.225.049q-.115.016-.231.014q-.115-.002-.229-.021t-.224-.056t-.212-.09t-.196-.122t-.175-.15t-.15-.175t-.122-.196t-.09-.212t-.056-.224t-.021-.229t.014-.231q.016-.114.049-.225t.083-.215l.267-.295m3.757-4.153L13.5 8m-10-4.5l17 17"
      />
    </svg>
  );
}

// svg/fa6-solid-paperclip.svg (fa6-solid:paperclip, Font Awesome Free, license CC BY 4.0: https://fontawesome.com/license/free): "add to projects"
export function AddToProjectsIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 448 512" aria-hidden="true">
      <path
        fill="currentColor"
        d="M364.2 83.8c-24.4-24.4-64-24.4-88.4 0l-184 184c-42.1 42.1-42.1 110.3 0 152.4s110.3 42.1 152.4 0l152-152c10.9-10.9 28.7-10.9 39.6 0s10.9 28.7 0 39.6l-152 152c-64 64-167.6 64-231.6 0s-64-167.6 0-231.6l184-184c46.3-46.3 121.3-46.3 167.6 0s46.3 121.3 0 167.6l-176 176c-28.6 28.6-75 28.6-103.6 0s-28.6-75 0-103.6l144-144c10.9-10.9 28.7-10.9 39.6 0s10.9 28.7 0 39.6l-144 144c-6.7 6.7-6.7 17.7 0 24.4s17.7 6.7 24.4 0l176-176c24.4-24.4 24.4-64 0-88.4"
      />
    </svg>
  );
}

export function PlaceholderIcon({ phrase }: { phrase: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-icon-placeholder={phrase}
    >
      <rect x="3" y="3" width="18" height="18" rx="3" strokeDasharray="3 3" />
      <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.2M12 16.5h.01" />
    </svg>
  );
}

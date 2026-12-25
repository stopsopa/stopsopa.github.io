/**
 * Antigravity tracker - cell of the table with quota of one model of one account:
 * percent input, progress bar (drag, keyboard), time left, date of renewal, buttons.
 *
 * Values being edited live here as drafts, the database is written once - at the end of the interaction.
 */
import React, { useRef, useState } from "react";
import { clampPercent, formatTimeLeft } from "./antigravity.lib.ts";
import type { ModelStatus } from "./antigravity.lib.ts";
import { tipOf } from "./HoverTips.tsx";
import "./ModelCell.css";

/**
 * Helper to pick progress bar color based on percentage availability
 */
function getProgressColor(percent: number): string {
  if (percent >= 100) {
    return "var(--cf-green)"; // green belt
  } else if (percent >= 50) {
    return "var(--cf-blue)";
  } else if (percent >= 20) {
    return "var(--cf-amber)";
  } else {
    return "var(--cf-danger)"; // red
  }
}

/**
 * Calculates percentage from a mouse event on the progress bar track
 */
function calculatePercentFromEvent(e: React.MouseEvent<HTMLDivElement>): number {
  const rect = e.currentTarget.getBoundingClientRect();
  return Math.round(clampPercent(((e.clientX - rect.left) / rect.width) * 100));
}

/**
 * Keyboard control of the progress bar (role="slider"): arrows +-1, PageUp/PageDown +-10, Home 0, End 100.
 * Returns undefined for other keys.
 */
function percentFromKey(key: string, current: number): number | undefined {
  const steps: Record<string, number> = {
    ArrowRight: current + 1,
    ArrowUp: current + 1,
    ArrowLeft: current - 1,
    ArrowDown: current - 1,
    PageUp: current + 10,
    PageDown: current - 10,
    Home: 0,
    End: 100,
  };
  const target = steps[key];
  return target === undefined ? undefined : clampPercent(target);
}

interface ModelCellProps {
  // account + model, suffix of all data-testid
  id: string;
  modelName: string;
  status: ModelStatus;
  renewalHours: number;
  // time simulation is on: nothing can be edited
  isLocked: boolean;
  isExpiredPending: boolean;
  compactMode: boolean;
  // resolves after the write, never throws
  onPercent: (percent: number) => Promise<unknown>;
  onSetQuota: () => void;
  onExpiredNow: (button: HTMLElement) => void;
}

export default function ModelCell({
  id,
  modelName,
  status,
  renewalHours,
  isLocked,
  isExpiredPending,
  compactMode,
  onPercent,
  onSetQuota,
  onExpiredNow,
}: ModelCellProps) {
  // Percentage shown while the bar is moved, before it is saved. null = nothing in progress
  const [draftPercent, setDraftPercent] = useState<number | null>(null);
  // Text typed into the percent input and not saved yet. null = nothing typed
  const [inputDraft, setInputDraft] = useState<string | null>(null);

  /*
   * Number of the last interaction (drag or keyboard).
   * A write started by interaction N removes the draft only when N is still the last one -
   * otherwise it would wipe the draft of a newer drag started before the write finished.
   */
  const sequence = useRef(0);

  // Use draft percentage for instant visual feedback during drag
  const displayPct = draftPercent ?? status.percentage;

  /*
   * End of the interaction with the bar (pointer up / key up): ONE Firebase write, the draft is removed
   * after the write finished, so the bar never jumps back to the old value.
   */
  async function commitDraft(percent: number) {
    const current = sequence.current;
    await onPercent(percent);
    if (sequence.current === current) {
      setDraftPercent(null);
    }
  }

  /*
   * Percent number input: typing changes only the local text, nothing is written.
   * Commit on blur and on Enter = ONE Firebase write. Escape restores the stored value.
   * Empty / not a number / the same value as stored: no write, the text is just dropped.
   */
  async function commitInput() {
    const text = inputDraft;
    if (text === null) {
      return;
    }

    const percent = clampPercent(parseFloat(text));
    if (isNaN(percent) || percent === status.percentage) {
      setInputDraft(null);
      return;
    }

    await onPercent(percent);

    // slow write: the text is removed only when the user didn't type something new meanwhile
    setInputDraft((prev) => (prev === text ? null : prev));
  }

  return (
    <td data-testid={`cell-${id}`}>
      <div className="cf-quota-cell">
        {/* 1. Percent input */}
        <div className="cf-percent">
          <input
            type="number"
            min="0"
            max="100"
            disabled={isLocked}
            value={inputDraft ?? String(displayPct)}
            onChange={(e) => setInputDraft(e.target.value)}
            onBlur={commitInput}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                commitInput();
              } else if (e.key === "Escape") {
                setInputDraft(null);
              }
            }}
            className="cf-percent-input"
            aria-label={`${modelName} available percentage`}
            data-testid={`input-percent-${id}`}
          />
          <span className="cf-percent-sign">%</span>
        </div>

        {/* 2. Progress bar */}
        <div
          className="cf-bar"
          {...tipOf("Click or drag to adjust percentage")}
          role="slider"
          tabIndex={0}
          aria-label={`${modelName} available percentage`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={displayPct}
          aria-disabled={isLocked}
          onPointerDown={(e) => {
            // no capture = move and up are ignored too
            if (isLocked) {
              return;
            }
            // capture: move / up events come to the bar also when the pointer is outside of it
            e.currentTarget.setPointerCapture(e.pointerId);
            sequence.current += 1;
            setDraftPercent(calculatePercentFromEvent(e));
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              setDraftPercent(calculatePercentFromEvent(e));
            }
          }}
          onPointerUp={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
              commitDraft(calculatePercentFromEvent(e));
            }
          }}
          onPointerCancel={() => setDraftPercent(null)}
          onKeyDown={(e) => {
            const percent = percentFromKey(e.key, displayPct);
            if (percent !== undefined && !isLocked) {
              e.preventDefault();
              if (!e.repeat) {
                sequence.current += 1;
              }
              setDraftPercent(percent);
            }
          }}
          onKeyUp={(e) => {
            if (draftPercent !== null && percentFromKey(e.key, draftPercent) !== undefined) {
              commitDraft(draftPercent);
            }
          }}
          data-testid={`progressbar-wrapper-${id}`}
        >
          <div
            className="cf-bar-fill"
            style={{ width: `${displayPct}%`, backgroundColor: getProgressColor(displayPct) }}
            data-testid={`progressbar-fill-${id}`}
          />
        </div>

        {/* 3. Time left label — fixed width so progress bar is same size in every row */}
        <span className="cf-time-left">
          {status.isRenewed ? <strong className="cf-renewed">Renewed</strong> : formatTimeLeft(status.remainingMs)}
        </span>

        {/* 4. Renews at timestamp — fixed width so progress bar is same size in every row */}
        <span className="cf-renews-at" {...tipOf(`Renews at: ${status.renewsAt}`)}>
          {status.renewsAt}
        </span>

        {/* 5. Set Quota & Expired Now buttons. Locked = disabled, a tooltip doesn't work there (see HoverTips.tsx) */}
        {compactMode ? null : (
          <div className="cf-quota-buttons">
            <button
              type="button"
              className="cf-btn cf-btn-secondary cf-btn-sm"
              onClick={onSetQuota}
              disabled={isLocked}
              {...(isLocked ? {} : tipOf("Set model percentage and hours until renew"))}
              data-testid={`btn-set-quota-${id}`}
            >
              Set Quota...
            </button>
            <button
              type="button"
              className="cf-btn cf-btn-secondary cf-btn-sm"
              onClick={(e) => onExpiredNow(e.currentTarget)}
              disabled={isLocked || isExpiredPending}
              {...(isLocked ? {} : tipOf(`Mark expired now (0%, renews in ${renewalHours}h)`))}
              data-testid={`btn-expired-now-${id}`}
            >
              Expired Now
            </button>
          </div>
        )}
      </div>
    </td>
  );
}

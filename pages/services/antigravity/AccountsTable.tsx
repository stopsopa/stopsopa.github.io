/**
 * Antigravity tracker - table of accounts, one column per model: sorting, resizable columns, choosing current account.
 */
import React, { useState } from "react";
import { getModelStatus, nextSort, sortAccounts } from "./antigravity.lib.ts";
import type { SortConfig, SortType } from "./antigravity.lib.ts";
import type { AntigravityData } from "./useAntigravityData.ts";
import { noteCardOf, tipOf } from "./HoverTips.tsx";
import ModelCell from "./ModelCell.tsx";
import useColumnWidths, { modelColumn } from "./useColumnWidths.ts";
import usePending from "./usePending.ts";
import usePopconfirm from "./Popconfirm.tsx";
import "./AccountsTable.css";

interface AccountsTableProps {
  data: AntigravityData;
  // time used for displaying quotas, might be simulated
  now: number;
  // time simulation is on: quotas can't be edited
  isQuotaLocked: boolean;
  compactMode: boolean;
  showDisabled: boolean;
  // encoded email -> email as it should be displayed (might be masked)
  emailLabel: (encodedEmail: string) => string;
  onEditNote: (encodedEmail: string) => void;
  onEditAccount: (encodedEmail: string) => void;
  onSetQuota: (encodedEmail: string, modelName: string) => void;
}

export default function AccountsTable({
  data,
  now,
  isQuotaLocked,
  compactMode,
  showDisabled,
  emailLabel,
  onEditNote,
  onEditAccount,
  onSetQuota,
}: AccountsTableProps) {
  const { settings, accounts, isRefreshing } = data;
  const [sort, setSort] = useState<SortConfig | null>(null);
  const { widthOf, startResize } = useColumnWidths(settings.models);
  const { pending, withPending } = usePending();
  const expiredConfirm = usePopconfirm("expired-now");

  // Disabled accounts are removed here, before sorting and rendering - the empty state has to know what is really visible
  const allEntries = Object.entries(accounts);
  const visibleEntries = allEntries.filter(([, account]) => showDisabled || !account.disabled);
  const hiddenDisabledCount = allEntries.length - visibleEntries.length;
  const sortedEntries = sortAccounts(visibleEntries, sort, settings.current, now);

  // Columns really rendered: current, email, note, one per model + actions (hidden in compact mode)
  const renderedColumnsCount = settings.models.length + (compactMode ? 3 : 4);

  const isSortedBy = (type: SortType, modelName?: string) => sort?.type === type && sort.modelName === modelName;

  function sortIcon(type: SortType, modelName?: string): string {
    if (isSortedBy(type, modelName)) {
      return sort?.direction === "asc" ? "▲" : "▼";
    } else {
      return "↕";
    }
  }

  function ariaSort(isSorted: boolean): "ascending" | "descending" | "none" {
    if (isSorted) {
      return sort?.direction === "asc" ? "ascending" : "descending";
    } else {
      return "none";
    }
  }

  const resizer = (column: string) => (
    <div
      className="cf-col-resizer"
      onPointerDown={(e) => startResize(e, column)}
      data-testid={`resizer-${column}`}
    />
  );

  function toggleCurrent(encodedEmail: string) {
    withPending("current", () => data.toggleCurrentAccount(encodedEmail));
  }

  function askExpiredNow(button: HTMLElement, encodedEmail: string, modelName: string) {
    expiredConfirm.ask(button, {
      question: (
        <p>
          Mark <strong>{modelName}</strong> of <strong>{emailLabel(encodedEmail)}</strong> as expired?
          <br />
          Sets 0% and renewal in {settings.renewalHours}h, current values are lost.
        </p>
      ),
      yes: "Yes, expired",
      onYes: () =>
        withPending(`expired::${encodedEmail}::${modelName}`, () => data.markModelExpired(encodedEmail, modelName)),
    });
  }

  return (
    <>
      <div className="cf-table-container" data-refreshing={isRefreshing}>
        <table className="cf-table" data-testid="table-accounts">
          <thead>
            <tr>
              <th className="cf-th-center" style={{ width: widthOf("current") }}>
                Current
                {resizer("current")}
              </th>
              <th className="cf-th-email" aria-sort={ariaSort(isSortedBy("email"))}>
                <button
                  type="button"
                  className="cf-th-button"
                  onClick={() => setSort(nextSort(sort, "email"))}
                  {...tipOf("Sort by account email (unsorted / asc / desc)")}
                  data-testid="header-sort-email"
                >
                  Account Email {sortIcon("email")}
                </button>
              </th>
              <th className="cf-th-center" style={{ width: widthOf("note") }}>
                Note
                {resizer("note")}
              </th>
              {settings.models.map((modelName) => {
                const isSortedPct = isSortedBy("percentage", modelName);
                const isSortedRenews = isSortedBy("renewsAt", modelName);

                return (
                  <th
                    key={modelName}
                    style={{ width: widthOf(modelColumn(modelName)) }}
                    aria-sort={ariaSort(isSortedPct || isSortedRenews)}
                  >
                    <div className="cf-model-head">
                      <span className="cf-model-name">{modelName}</span>
                      <div className="cf-model-sort">
                        <button
                          type="button"
                          onClick={() => setSort(nextSort(sort, "percentage", modelName))}
                          className="cf-sort-btn"
                          data-active={isSortedPct}
                          {...tipOf("Sort by quota percentage (unsorted / asc / desc)")}
                          data-testid={`sort-pct-${modelName}`}
                        >
                          % {sortIcon("percentage", modelName)}
                        </button>
                        <button
                          type="button"
                          onClick={() => setSort(nextSort(sort, "renewsAt", modelName))}
                          className="cf-sort-btn"
                          data-active={isSortedRenews}
                          {...tipOf("Sort by renewsAt date (unsorted / asc / desc)")}
                          data-testid={`sort-renews-${modelName}`}
                        >
                          Renews {sortIcon("renewsAt", modelName)}
                        </button>
                      </div>
                    </div>
                    {resizer(modelColumn(modelName))}
                  </th>
                );
              })}
              <th style={{ width: widthOf("actions") }} hidden={compactMode}>
                Actions
                {resizer("actions")}
              </th>
            </tr>
          </thead>
          <tbody>
            {sortedEntries.length > 0 ? (
              sortedEntries.map(([encodedEmail, account]) => {
                const isCurrent = settings.current === encodedEmail;
                const note = (account.notes || "").trim();

                return (
                  <tr
                    key={encodedEmail}
                    className="cf-account-row"
                    data-current={isCurrent}
                    data-disabled={Boolean(account.disabled)}
                    data-testid={`row-account-${encodedEmail}`}
                  >
                    <td className="cf-td-center">
                      <div className="gcp-css radio-wrapper cf-current-radio">
                        <input
                          type="radio"
                          checked={isCurrent}
                          readOnly
                          aria-label="Current account"
                          onClick={() => toggleCurrent(encodedEmail)}
                          onKeyDown={(e) => {
                            // natively a selected radio can't be unselected from the keyboard
                            if (e.key === " " && isCurrent) {
                              e.preventDefault();
                              toggleCurrent(encodedEmail);
                            }
                          }}
                          {...tipOf("Click to select as current account (or click again to unselect)")}
                          data-testid={`radio-current-${encodedEmail}`}
                        />
                      </div>
                    </td>
                    <td>
                      <strong>{emailLabel(encodedEmail)}</strong>
                    </td>
                    <td className="cf-td-note">
                      {note ? (
                        <button
                          type="button"
                          className="cf-note-icon"
                          aria-label="Edit note"
                          onClick={() => onEditNote(encodedEmail)}
                          {...noteCardOf(note)}
                          data-testid={`icon-note-${encodedEmail}`}
                        >
                          📝
                        </button>
                      ) : null}
                    </td>

                    {/* Individual Model Columns */}
                    {settings.models.map((modelName) => (
                      <ModelCell
                        key={modelName}
                        id={`${encodedEmail}-${modelName}`}
                        modelName={modelName}
                        status={getModelStatus(account, modelName, now)}
                        renewalHours={settings.renewalHours}
                        isLocked={isQuotaLocked}
                        isExpiredPending={Boolean(pending[`expired::${encodedEmail}::${modelName}`])}
                        compactMode={compactMode}
                        onPercent={(percent) => data.savePercent(encodedEmail, modelName, percent)}
                        onSetQuota={() => onSetQuota(encodedEmail, modelName)}
                        onExpiredNow={(button) => askExpiredNow(button, encodedEmail, modelName)}
                      />
                    ))}

                    <td hidden={compactMode}>
                      <div className="cf-action-buttons">
                        <button
                          type="button"
                          className="cf-btn cf-btn-secondary cf-btn-sm"
                          onClick={() => onEditNote(encodedEmail)}
                          {...tipOf("Add or edit note for this account")}
                          data-testid={`button-note-account-${encodedEmail}`}
                        >
                          Note
                        </button>
                        <button
                          type="button"
                          className="cf-btn cf-btn-secondary cf-btn-sm"
                          onClick={() => onEditAccount(encodedEmail)}
                          {...tipOf("Edit account email, disabled state, or delete")}
                          data-testid={`button-edit-account-${encodedEmail}`}
                        >
                          Edit
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={renderedColumnsCount} className="cf-td-empty" data-testid="cell-empty-table">
                  {hiddenDisabledCount > 0
                    ? `All accounts are disabled (${hiddenDisabledCount} hidden). Tick "Show disabled accounts" to see them.`
                    : "No Antigravity accounts registered yet. Use the form above to add an account."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {/* outside of the container: it blocks clicks while refreshing */}
      {expiredConfirm.element}
    </>
  );
}

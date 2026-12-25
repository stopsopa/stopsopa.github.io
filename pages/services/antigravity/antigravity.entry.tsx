/**
 * Antigravity AI Usage Tracker - how much quota of each model is left on each Google account and when it renews.
 *
 * This file: session gate, layout of the page and which modal is open. The rest:
 *   antigravity.lib.ts        types of the stored data, pure functions
 *   useAntigravityData.ts     loading, refreshing and all writes to the database
 *   AccountsTable.tsx         the table (+ ModelCell.tsx, useColumnWidths.ts)
 *   TimeSimulationPanel.tsx   clock and its simulation
 *   SettingsModal.tsx, QuotaModal.tsx, EditAccountModal.tsx, NoteModal.tsx (+ Modal.tsx)
 *   ErrorReports.tsx          errors shown to the user
 *   HoverTips.tsx, Popconfirm.tsx, usePending.ts, useLocalStorageState.ts   small shared pieces
 */
import React, { useState } from "react";
import ReactDOM from "react-dom/client";
// first: css of the components below builds on it
import "./antigravity.entry.css";
import CustomStateGate from "../../CustomStateGate.tsx";
import { decodeEmailKey, firebaseConsoleUrl, maskEmail } from "./antigravity.lib.ts";
import useAntigravityData from "./useAntigravityData.ts";
import type { AntigravityData } from "./useAntigravityData.ts";
import useLocalStorageState from "./useLocalStorageState.ts";
import usePending from "./usePending.ts";
import { AntigravityErrorBoundary, ErrorStack, useReportedErrors } from "./ErrorReports.tsx";
import { HoverTips, tipOf } from "./HoverTips.tsx";
import TimeSimulationPanel, { useSimulatedTime } from "./TimeSimulationPanel.tsx";
import AccountsTable from "./AccountsTable.tsx";
import SettingsModal from "./SettingsModal.tsx";
import QuotaModal from "./QuotaModal.tsx";
import EditAccountModal from "./EditAccountModal.tsx";
import NoteModal from "./NoteModal.tsx";

function AddAccountForm({ onAdd }: { onAdd: AntigravityData["addAccount"] }) {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { pending, withPending } = usePending();

  async function add() {
    const trimmed = email.trim();
    if (trimmed) {
      const result = await onAdd(trimmed);
      if (result === "saved") {
        setEmail("");
      } else if (result === "exists") {
        setError("Account with this email already exists - nothing was changed.");
      }
    }
  }

  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          withPending("add", add);
        }}
        className="cf-add-account-bar"
        data-testid="form-add-account"
      >
        <input
          type="email"
          placeholder="Enter Google account email (e.g. user@gmail.com)"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setError(null);
          }}
          required
          data-testid="input-new-account-email"
        />
        <button
          type="submit"
          className="cf-btn cf-btn-primary"
          disabled={pending["add"]}
          data-testid="button-submit-add-account"
        >
          Add Account
        </button>
      </form>
      {error ? (
        <div className="cf-form-error" role="alert" data-testid="error-add-account">
          {error}
        </div>
      ) : null}
    </>
  );
}

type OpenModal =
  | { type: "settings" }
  | { type: "note"; encodedEmail: string }
  | { type: "account"; encodedEmail: string }
  | { type: "quota"; encodedEmail: string; modelName: string };

/**
 * Main Antigravity AI Usage Tracker Component
 */
export function AntigravityTracker() {
  const { reportedErrors, reportError, dismissError } = useReportedErrors();
  const data = useAntigravityData(reportError);
  const { ready, error, signIn, signOut, username, userId, settings } = data;

  const time = useSimulatedTime(settings.renewalHours);
  const [modal, setModal] = useState<OpenModal | null>(null);

  // Show disabled accounts filter toggle
  const [showDisabledAccounts, setShowDisabledAccounts] = useState<boolean>(false);
  // Compact mode: hides Set Quota / Expired Now buttons and the Actions column
  const [compactMode, setCompactMode] = useLocalStorageState("antigravity_compact_mode", false, Boolean);
  // Hide emails mode: replaces the username part of emails with stars
  const [hideEmails, setHideEmails] = useLocalStorageState("antigravity_hide_emails", false, Boolean);

  function displayEmail(email: string): string {
    return hideEmails ? maskEmail(email) : email;
  }

  function emailLabel(encodedEmail: string): string {
    return displayEmail(decodeEmailKey(encodedEmail));
  }

  if (error) {
    return (
      <div className="cf-app-container">
        <div data-testid="error-screen">
          <CustomStateGate ready={ready} error={error} signIn={signIn} />
        </div>
      </div>
    );
  }

  if (ready) {
    const consoleUrl = firebaseConsoleUrl(userId);
    const closeModal = () => setModal(null);

    return (
      <div className="cf-app-container" data-testid="antigravity-app">
        {/* Cloudflare styled Header */}
        <header className="cf-header" data-testid="header-container">
          <div className="cf-header-inner">
            <div className="cf-logo-title">
              <span className="cf-badge-icon">AGY</span>
              <h1>Antigravity AI Tracker</h1>
            </div>
            <div className="cf-user-info">
              <span className="cf-user-email" data-testid="user-display">
                {displayEmail(username || "")}
              </span>
              <button
                type="button"
                className="cf-btn-signout"
                onClick={() => signOut()}
                data-testid="button-signout"
              >
                Sign out
              </button>
              <button
                type="button"
                className="cf-btn-settings"
                onClick={() => setModal({ type: "settings" })}
                {...tipOf("Configuration & Models")}
                data-testid="button-open-settings"
              >
                ⚙ Settings
              </button>
            </div>
          </div>
        </header>

        <main className="cf-main-content">
          <TimeSimulationPanel time={time} />

          {/* Accounts Management Panel */}
          <section className="cf-panel" data-testid="accounts-panel">
            <div className="cf-panel-header">
              <div className="cf-panel-title">
                <h2>Antigravity Accounts</h2>
                <button
                  type="button"
                  className="cf-btn cf-btn-secondary cf-btn-sm"
                  onClick={() => data.refresh({ dim: true })}
                  {...tipOf("Refresh data")}
                  data-testid="button-refresh-accounts"
                >
                  ↻ Refresh
                </button>
              </div>
              <div className="cf-panel-actions">
                <div className="gcp-css checkbox-wrapper cf-panel-toggle">
                  <input
                    id="showDisabledAccountsInput"
                    type="checkbox"
                    checked={showDisabledAccounts}
                    onChange={(e) => setShowDisabledAccounts(e.target.checked)}
                    data-testid="checkbox-show-disabled-accounts"
                  />
                  <label htmlFor="showDisabledAccountsInput">Show disabled accounts</label>
                </div>
                <button
                  type="button"
                  className="cf-btn cf-btn-secondary cf-btn-sm"
                  onClick={() => setCompactMode(!compactMode)}
                  {...tipOf(compactMode ? "Show actions & quota buttons" : "Hide actions & quota buttons")}
                  data-active={compactMode}
                  data-testid="button-toggle-compact-mode"
                >
                  {compactMode ? "⊞ Full" : "⊟ Compact"}
                </button>
                <button
                  type="button"
                  className="cf-btn cf-btn-secondary cf-btn-sm"
                  onClick={() => setHideEmails(!hideEmails)}
                  {...tipOf(hideEmails ? "Show emails" : "Hide emails (mask username with stars)")}
                  data-active={hideEmails}
                  data-testid="button-toggle-hide-emails"
                >
                  {hideEmails ? "👁 Show Emails" : "🙈 Hide Emails"}
                </button>
              </div>
            </div>
            <div className="cf-panel-body">
              <AddAccountForm onAdd={data.addAccount} />

              <AccountsTable
                data={data}
                now={time.effectiveNow}
                isQuotaLocked={time.isEnabled}
                compactMode={compactMode}
                showDisabled={showDisabledAccounts}
                emailLabel={emailLabel}
                onEditNote={(encodedEmail) => setModal({ type: "note", encodedEmail })}
                onEditAccount={(encodedEmail) => setModal({ type: "account", encodedEmail })}
                onSetQuota={(encodedEmail, modelName) => setModal({ type: "quota", encodedEmail, modelName })}
              />
            </div>
          </section>
        </main>

        {modal?.type === "settings" ? <SettingsModal data={data} onClose={closeModal} /> : null}
        {modal?.type === "quota" ? (
          <QuotaModal
            data={data}
            encodedEmail={modal.encodedEmail}
            modelName={modal.modelName}
            emailLabel={emailLabel(modal.encodedEmail)}
            onClose={closeModal}
          />
        ) : null}
        {modal?.type === "account" ? (
          <EditAccountModal
            data={data}
            encodedEmail={modal.encodedEmail}
            emailLabel={emailLabel(modal.encodedEmail)}
            onClose={closeModal}
          />
        ) : null}
        {modal?.type === "note" ? (
          <NoteModal
            data={data}
            encodedEmail={modal.encodedEmail}
            emailLabel={emailLabel(modal.encodedEmail)}
            onClose={closeModal}
          />
        ) : null}

        <ErrorStack errors={reportedErrors} onDismiss={dismissError} />
        <HoverTips />

        {/* Footer with Firebase console dashboard link - straight to the data of this page */}
        {consoleUrl ? (
          <footer className="cf-footer" data-testid="footer-container">
            <a href={consoleUrl} target="_blank" rel="noopener noreferrer" data-testid="link-firebase-dashboard">
              Data of this page in Firebase Console
            </a>
          </footer>
        ) : null}
      </div>
    );
  } else {
    return (
      <div className="cf-app-container">
        {/* shared "not ready" screen with "Sign in" button - the only way back in after "Sign out" (ready: false) */}
        <div data-testid="connecting-screen">
          <CustomStateGate ready={ready} error={error} signIn={signIn} />
        </div>
      </div>
    );
  }
}

const rootElement = document.getElementById("root");
if (rootElement) {
  const root = ReactDOM.createRoot(rootElement);
  root.render(
    <AntigravityErrorBoundary>
      <AntigravityTracker />
    </AntigravityErrorBoundary>,
  );
}

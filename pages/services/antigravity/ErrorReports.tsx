/**
 * Antigravity tracker - everything about showing errors to the user:
 * - useReportedErrors() + <ErrorStack>: failed load / save / delete, listed in the corner until dismissed
 * - <AntigravityErrorBoundary>: exception thrown during render
 */
import React, { useRef, useState } from "react";

/*
 * Errors visible to the user (stack of <alert-box> in the corner, each with "Dismiss").
 * Before a failed load / save / delete was only in the console and looked exactly like a success.
 * The same message is not added twice (e.g. refresh on focus failing again and again while offline).
 */
interface ReportedError {
  id: number;
  message: string;
  detail: string;
}

export function useReportedErrors() {
  const [reportedErrors, setReportedErrors] = useState<ReportedError[]>([]);
  const reportedErrorId = useRef(0);

  function reportError(message: string, err?: unknown) {
    console.error(`${message}:`, err);
    reportedErrorId.current += 1;
    const item = { id: reportedErrorId.current, message, detail: err instanceof Error ? err.message : "" };
    setReportedErrors((prev) => (prev.some((other) => other.message === message) ? prev : [...prev, item]));
  }

  function dismissError(id: number) {
    setReportedErrors((prev) => prev.filter((item) => item.id !== id));
  }

  return { reportedErrors, reportError, dismissError };
}

// <alert-box> web component is loaded in index.html (alert-box.js)
export function ErrorStack({ errors, onDismiss }: { errors: ReportedError[]; onDismiss: (id: number) => void }) {
  if (errors.length === 0) {
    return null;
  }

  return (
    <div className="cf-error-stack" data-testid="error-stack">
      {errors.map((item) =>
        // createElement: custom element is not known to JSX types
        React.createElement(
          "alert-box",
          { key: item.id, type: "caution", alert: "Error", role: "alert", "data-testid": `error-${item.id}` },
          <div>{item.message}</div>,
          item.detail ? <div className="cf-error-detail">{item.detail}</div> : null,
          <button
            type="button"
            className="cf-btn cf-btn-secondary cf-btn-sm"
            onClick={() => onDismiss(item.id)}
            data-testid={`button-dismiss-error-${item.id}`}
          >
            Dismiss
          </button>,
        ),
      )}
    </div>
  );
}

/**
 * Last line of defence: an exception thrown during render unmounts the whole React tree, which without
 * a boundary leaves an empty white page. Here the user gets the message and a "Reload" button instead.
 */
export class AntigravityErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("Antigravity tracker crashed:", error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="cf-app-container" data-testid="crash-screen">
          <div className="cf-crash-screen">
            <h1>Something went wrong</h1>
            <p>{this.state.error.message}</p>
            <button
              type="button"
              className="cf-btn cf-btn-primary"
              onClick={() => window.location.reload()}
              data-testid="button-reload-after-crash"
            >
              Reload
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

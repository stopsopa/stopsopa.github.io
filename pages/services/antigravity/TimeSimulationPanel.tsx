/**
 * Antigravity tracker - clock of the page and its simulation ("what will be renewed in 10 hours?").
 *
 * - useSimulatedTime(): current time (ticking) and effectiveNow, the only "now" used for displaying quotas
 * - <TimeSimulationPanel>: only the checkbox when off, sticky with slider and clocks when on
 */
import React, { useEffect, useState } from "react";
import { HOUR_MS } from "./antigravity.lib.ts";
import useLocalStorageState from "./useLocalStorageState.ts";
import "./TimeSimulationPanel.css";

export function useSimulatedTime(renewalHours: number) {
  const [currentTime, setCurrentTime] = useState<number>(Date.now());
  const [fakeTimeOffsetHours, setOffsetHours] = useState<number>(0);

  // Off = the panel is collapsed to a single checkbox
  const [isEnabled, setEnabled] = useLocalStorageState("antigravity_fake_time_enabled", false, Boolean);

  // Periodic ticker to recalculate dynamic remaining countdown every 30 seconds
  // and right after returning to the tab - browsers slow timers down in background tabs
  useEffect(() => {
    function tick() {
      setCurrentTime(Date.now());
    }

    function handleVisibilityChange() {
      if (!document.hidden) {
        tick();
      }
    }

    const timer = setInterval(tick, 30000);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  // Offset is limited here, not in the state: max gets smaller when renewal hours are changed in settings
  const maxOffsetHours = renewalHours * 2;
  const offsetHours = Math.min(fakeTimeOffsetHours, maxOffsetHours);

  // The only "now" used for displaying. Writes use Date.now(), that's why quota can't be edited during simulation
  const effectiveNow = isEnabled ? currentTime + offsetHours * HOUR_MS : currentTime;

  return { isEnabled, setEnabled, offsetHours, setOffsetHours, maxOffsetHours, currentTime, effectiveNow };
}

// e.g. "Friday (+1d 3h)"
function describeOffset(now: number, currentTime: number): string {
  const totalHours = Math.floor((now - currentTime) / HOUR_MS);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  const weekday = new Date(now).toLocaleDateString(undefined, { weekday: "long" });
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0 || days === 0) parts.push(`${hours}h`);
  return `${weekday} (+${parts.join(" ")})`;
}

export default function TimeSimulationPanel({ time }: { time: ReturnType<typeof useSimulatedTime> }) {
  const { isEnabled, setEnabled, offsetHours, setOffsetHours, maxOffsetHours, currentTime, effectiveNow } = time;

  return (
    <div className="cf-sim-panel" data-active={isEnabled} data-testid="time-simulation-panel">
      <div className="cf-sim-row">
        <div className="gcp-css checkbox-wrapper cf-sim-toggle">
          <input
            id="fakeTimeEnabledInput"
            type="checkbox"
            checked={isEnabled}
            onChange={(e) => setEnabled(e.target.checked)}
            data-testid="checkbox-fake-time-enabled"
          />
          <label htmlFor="fakeTimeEnabledInput">Simulate Future Time</label>
        </div>

        {isEnabled ? (
          <div className="cf-sim-slider">
            <input
              type="range"
              min="0"
              max={maxOffsetHours}
              step="0.1"
              value={offsetHours}
              onChange={(e) => setOffsetHours(parseFloat(e.target.value))}
              className="cf-sim-range"
              data-testid="range-fake-time-offset"
            />
            <span className="cf-sim-offset" data-testid="text-offset-display">
              +{offsetHours.toFixed(1)}h
            </span>
            <span className="cf-sim-max">(max +{maxOffsetHours}h)</span>
          </div>
        ) : null}
      </div>

      {isEnabled ? (
        <>
          <div className="cf-sim-clocks">
            <span>
              Active Simulated Clock:{" "}
              <strong className="cf-sim-now">
                {/* no seconds: the clock ticks every 30s, with seconds it looks frozen */}
                {new Date(effectiveNow).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}
              </strong>
              {" (Fast-forwarded) — "}
              {describeOffset(effectiveNow, currentTime)}
            </span>
            <span>Real Time: {new Date(currentTime).toLocaleTimeString(undefined, { timeStyle: "short" })}</span>
          </div>
          <div className="cf-simulation-notice" data-testid="notice-simulation-editing-disabled">
            Simulation is on - editing of quota is disabled. Untick "Simulate Future Time" to edit.
          </div>
        </>
      ) : null}
    </div>
  );
}

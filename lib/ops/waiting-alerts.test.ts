import { describe, expect, it } from "vitest";
import {
  formatWaitingDuration,
  getWaitingAlert,
  WAITING_URGENT_MS,
  WAITING_WARN_MS,
  waitingSinceIso,
} from "./waiting-alerts";

const NOW = new Date("2026-12-25T12:00:00.000Z");

function isoMinutesAgo(minutes: number): string {
  return new Date(NOW.getTime() - minutes * 60_000).toISOString();
}

describe("ops waiting-time alerts", () => {
  it("returns no alert below the warn threshold", () => {
    const item = { state: "HANDOFF", last_message_at: isoMinutesAgo(10) };
    expect(getWaitingAlert(item, NOW)).toBeNull();
  });

  it("returns warn at 30 minutes and urgent at 2 hours", () => {
    const warn = getWaitingAlert({ state: "HANDOFF", last_message_at: isoMinutesAgo(30) }, NOW);
    expect(warn?.level).toBe("warn");
    expect(warn?.waitingMs).toBe(WAITING_WARN_MS);

    const urgent = getWaitingAlert({ state: "HANDOFF", last_message_at: isoMinutesAgo(120) }, NOW);
    expect(urgent?.level).toBe("urgent");
    expect(urgent?.waitingMs).toBe(WAITING_URGENT_MS);
  });

  it("ignores cases that are not needs-human", () => {
    expect(getWaitingAlert({ state: "DONE", last_message_at: isoMinutesAgo(300) }, NOW)).toBeNull();
    expect(getWaitingAlert({ state: "OPTED_OUT", last_message_at: isoMinutesAgo(300) }, NOW)).toBeNull();
    expect(getWaitingAlert({ state: "CLOSED", last_message_at: isoMinutesAgo(300) }, NOW)).toBeNull();
    expect(getWaitingAlert({ state: "AWAIT_INTENT", last_message_at: isoMinutesAgo(300) }, NOW)).toBeNull();
  });

  it("treats needs_human flag as needs-human and uses fallbacks in order", () => {
    const item = {
      needs_human: true,
      last_message_at: null,
      updated_at: null,
      contacted_at: isoMinutesAgo(45),
    };
    const alert = getWaitingAlert(item, NOW);
    expect(alert?.level).toBe("warn");
    expect(alert?.sinceIso).toBe(item.contacted_at);
    expect(waitingSinceIso(item)).toBe(item.contacted_at);
  });

  it("returns null when no timestamp is usable", () => {
    expect(getWaitingAlert({ state: "HANDOFF" }, NOW)).toBeNull();
    expect(getWaitingAlert({ state: "HANDOFF", last_message_at: "not-a-date" }, NOW)).toBeNull();
  });

  it("clamps future timestamps to zero wait", () => {
    const future = new Date(NOW.getTime() + 10 * 60_000).toISOString();
    expect(getWaitingAlert({ state: "HANDOFF", last_message_at: future }, NOW)).toBeNull();
  });

  it("formats waiting durations", () => {
    expect(formatWaitingDuration(45_000)).toBe("0m");
    expect(formatWaitingDuration(45 * 60_000)).toBe("45m");
    expect(formatWaitingDuration(2 * 60 * 60_000)).toBe("2h");
    expect(formatWaitingDuration(125 * 60_000)).toBe("2h 5m");
    expect(formatWaitingDuration(26 * 60 * 60_000)).toBe("1d 2h");
  });
});

import { describe, expect, it } from "vitest";

import type { HistoryEntrySummary } from "@/lib/ipc/schemas/history";

import {
  dayLabel,
  displayUrl,
  filterEntries,
  groupByDay,
  timeLabel,
  titleFromUrl,
} from "./history-view";

function entry(id: string, createdAt: Date, overrides: Partial<HistoryEntrySummary> = {}) {
  return {
    id,
    method: "GET",
    url: "https://api.example.com/users",
    statusCode: 200,
    durationMs: 12,
    errorCode: null,
    createdAt: createdAt.toISOString(),
    ...overrides,
  } satisfies HistoryEntrySummary;
}

// Local times, so the tests do not depend on the machine's time zone.
const now = new Date(2026, 11, 5, 9, 30);
const todayLate = new Date(2026, 11, 5, 9, 0);
const todayEarly = new Date(2026, 11, 5, 0, 5);
const yesterday = new Date(2026, 11, 4, 23, 59);
const older = new Date(2026, 11, 3, 14, 5);

describe("dayLabel / groupByDay", () => {
  it("labels today, yesterday, and older days", () => {
    expect(dayLabel(todayEarly, now)).toBe("Today");
    expect(dayLabel(yesterday, now)).toBe("Yesterday");
    expect(dayLabel(older, now)).toBe("Dec 3, 2026");
    expect(dayLabel(new Date(2026, 0, 1), new Date(2026, 0, 2))).toBe("Yesterday");
    expect(dayLabel(new Date(2025, 11, 31), new Date(2026, 0, 1))).toBe("Yesterday");
  });

  it("groups newest-first entries by local day", () => {
    const days = groupByDay(
      [entry("a", todayLate), entry("b", todayEarly), entry("c", yesterday), entry("d", older)],
      now,
    );
    expect(days.map((day) => [day.label, day.entries.map((item) => item.id)])).toEqual([
      ["Today", ["a", "b"]],
      ["Yesterday", ["c"]],
      ["Dec 3, 2026", ["d"]],
    ]);
  });
});

describe("filterEntries", () => {
  const entries = [
    entry("a", now, { url: "https://api.example.com/users" }),
    entry("b", now, { method: "POST", url: "https://other.test/login" }),
  ];

  it("matches the URL or the method, case-insensitively", () => {
    expect(filterEntries(entries, "USERS").map((item) => item.id)).toEqual(["a"]);
    expect(filterEntries(entries, " post ").map((item) => item.id)).toEqual(["b"]);
    expect(filterEntries(entries, "").map((item) => item.id)).toEqual(["a", "b"]);
    expect(filterEntries(entries, "zzz")).toEqual([]);
  });
});

describe("labels", () => {
  it("formats the local time", () => {
    expect(timeLabel(older.toISOString())).toBe("14:05");
  });

  it("builds tab titles from URLs", () => {
    expect(titleFromUrl("https://api.example.com/users?page=2#x", "Untitled")).toBe(
      "api.example.com/users",
    );
    expect(titleFromUrl("{{baseUrl}}/anything/", "Untitled")).toBe("{{baseUrl}}/anything");
    expect(titleFromUrl("http://localhost:3000/", "Untitled")).toBe("localhost:3000");
    expect(titleFromUrl("  ", "Untitled")).toBe("Untitled");
  });

  it("drops the http(s) scheme for the list", () => {
    expect(displayUrl("https://api.example.com/users?page=2")).toBe("api.example.com/users?page=2");
    expect(displayUrl("HTTP://localhost:3000")).toBe("localhost:3000");
    expect(displayUrl("{{baseUrl}}/users")).toBe("{{baseUrl}}/users");
  });
});

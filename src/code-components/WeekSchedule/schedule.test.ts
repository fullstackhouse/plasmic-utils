import { describe, expect, it } from "vitest";
import {
  dayNumber,
  getDailyTotals,
  hasScheduleOverlap,
  makeSegments,
  moveBlock,
  ScheduleBlock,
  validateSchedule,
} from "./schedule";

describe("week schedule calculations", () => {
  it("detects overlaps across midnight while allowing touching endpoints and excluding the source", () => {
    const blocks = [
      {
        id: "overnight",
        date: "2026-12-23",
        startMinutes: 1380,
        endMinutes: 1500,
      },
      { id: "next", date: "2026-12-24", startMinutes: 120, endMinutes: 180 },
    ];
    expect(
      hasScheduleOverlap(
        { date: "2026-12-24", startMinutes: 30, endMinutes: 90 },
        blocks,
      ),
    ).toBe(true);
    expect(
      hasScheduleOverlap(
        { date: "2026-12-24", startMinutes: 60, endMinutes: 120 },
        blocks,
      ),
    ).toBe(false);
    expect(hasScheduleOverlap(blocks[0], blocks, "overnight")).toBe(false);
  });

  it("uses the written date of ISO date-times without timezone conversion", () => {
    for (const date of [
      "2026-01-05T00:00:00",
      "2026-01-05T00:00:00.000Z",
      "2026-01-05T00:00:00+05:30",
      "2026-01-05T23:00:00-08:00",
    ]) {
      expect(dayNumber(date)).toBe(dayNumber("2026-01-05"));
    }
    expect(() => dayNumber("2026-02-30T00:00:00")).toThrow(/date/);
    expect(() => dayNumber("2026-01-05T25:00:00")).toThrow(/date/);
    expect(() => dayNumber("2026-01-05invalid")).toThrow(/date/);
  });

  it("renders an overnight block on both dates, including across a year boundary", () => {
    const blocks = [
      { id: "a", date: "2026-12-31", startMinutes: 1380, endMinutes: 1500 },
    ];
    const segments = makeSegments("2026-12-28", blocks);
    expect(
      segments.map(
        ({ date, startMinutes, endMinutes, offsetMinutes, isLast }) => ({
          date,
          startMinutes,
          endMinutes,
          offsetMinutes,
          isLast,
        }),
      ),
    ).toEqual([
      {
        date: "2026-12-31",
        startMinutes: 1380,
        endMinutes: 1440,
        offsetMinutes: 0,
        isLast: false,
      },
      {
        date: "2027-01-01",
        startMinutes: 0,
        endMinutes: 60,
        offsetMinutes: 60,
        isLast: true,
      },
    ]);
  });

  it("allocates separate lanes to overlaps and reuses them for later blocks", () => {
    const segments = makeSegments("2026-01-05", [
      { id: "a", date: "2026-01-05", startMinutes: 60, endMinutes: 120 },
      { id: "b", date: "2026-01-05", startMinutes: 90, endMinutes: 150 },
      { id: "c", date: "2026-01-05", startMinutes: 150, endMinutes: 180 },
    ]);
    expect(segments.map(({ lane, lanes }) => [lane, lanes])).toEqual([
      [0, 2],
      [1, 2],
      [0, 1],
    ]);
  });

  it("calculates daily totals for overlaps, overnight blocks, exclusions, and week boundaries", () => {
    const segments = makeSegments("2026-01-05", [
      {
        id: "before",
        date: "2026-01-04",
        startMinutes: 1380,
        endMinutes: 1500,
      },
      { id: "overlap", date: "2026-01-05", startMinutes: 30, endMinutes: 90 },
      {
        id: "overnight",
        date: "2026-01-05",
        startMinutes: 1410,
        endMinutes: 1470,
      },
      {
        id: "excluded",
        date: "2026-01-05",
        startMinutes: 120,
        endMinutes: 180,
        countsTowardTotal: false,
      },
      { id: "after", date: "2026-01-11", startMinutes: 1410, endMinutes: 1530 },
    ]);
    expect(getDailyTotals(segments)).toEqual([150, 30, 0, 0, 0, 0, 30]);
  });

  it("moves an overnight segment while preserving the original duration", () => {
    const block = {
      id: "a",
      date: "2026-12-31",
      startMinutes: 1380,
      endMinutes: 1500,
    };
    expect(moveBlock(block, dayNumber("2027-01-02"), 30, 60, 30)).toEqual({
      id: "a",
      date: "2027-01-01",
      startMinutes: 1410,
      endMinutes: 1530,
    });
  });

  it("snaps a moved overnight block even when its original start was off-step", () => {
    const block = {
      id: "a",
      date: "2026-01-05",
      startMinutes: 1385,
      endMinutes: 1505,
    };
    expect(moveBlock(block, dayNumber("2026-01-07"), 30, 55, 30)).toEqual({
      id: "a",
      date: "2026-01-06",
      startMinutes: 1410,
      endMinutes: 1530,
    });
  });

  it("accepts null optional API fields and counts their duration by default", () => {
    const block: ScheduleBlock = {
      id: "api",
      date: "2026-01-05",
      startMinutes: 60,
      endMinutes: 120,
      label: null,
      editable: null,
      countsTowardTotal: null,
    };
    expect(() => validateSchedule("2026-01-05", [block], 15)).not.toThrow();
    expect(getDailyTotals(makeSegments("2026-01-05", [block]))).toEqual([
      60, 0, 0, 0, 0, 0, 0,
    ]);
  });

  it("rejects invalid dates, steps, duplicate ids, and optional field types", () => {
    expect(() => validateSchedule("2026-02-30", [], 30)).toThrow(/date/);
    expect(() => validateSchedule("2026-01-05", [], 17)).toThrow(/stepMinutes/);
    const block = {
      id: "a",
      date: "2026-01-05",
      startMinutes: 0,
      endMinutes: 60,
    };
    expect(() => validateSchedule("2026-01-05", [block, block], 30)).toThrow(
      /unique/,
    );
    for (const [field, value] of [
      ["label", 42],
      ["editable", "false"],
      ["countsTowardTotal", "false"],
    ] as const) {
      const invalidBlock: ScheduleBlock = JSON.parse(
        JSON.stringify({ ...block, [field]: value }),
      );
      expect(() => validateSchedule("2026-01-05", [invalidBlock], 30)).toThrow(
        field,
      );
    }
  });
});

import type { PlasmicLoader } from "../../plasmic";
import { WeekScheduleGrid } from "./WeekScheduleGrid";

export function registerWeekScheduleGrid(
  plasmic: PlasmicLoader,
  modulePath = "@myevaluations/myevals-plasmic-utils/dist",
) {
  plasmic.registerComponent(WeekScheduleGrid, {
    name: "WeekScheduleGrid",
    description:
      "Controlled seven-day schedule. Edit the blocks and headers in slots; handle drop and change events to save changes.",
    importPath: modulePath + "/code-components/WeekSchedule/WeekScheduleGrid",
    props: {
      startDate: {
        type: "string",
        defaultValue: "2026-01-05",
        description:
          "First visible date, YYYY-MM-DD or an ISO date-time. Uses the written date without timezone conversion. The calendar remains empty until a valid date is supplied.",
      },
      blocks: {
        type: "array",
        description:
          "Blocks with id, date (YYYY-MM-DD or ISO date-time), startMinutes and endMinutes. Optional label supplies the human-readable activity name used by accessibility labels. Null label, editable, and countsTowardTotal values are treated as missing. Invalid blocks are skipped. Set editable to false to prevent moving and resizing, or countsTowardTotal to false to exclude from totals. endMinutes may exceed 1440 for overnight blocks.",
      },
      dropDurationMinutes: {
        type: "number",
        defaultValue: 120,
        description:
          "Default duration in minutes when an activity is dropped onto the calendar.",
      },
      stepMinutes: {
        type: "number",
        defaultValue: 15,
        description: "A positive whole-number divisor of 1440.",
      },
      slotHeight: {
        type: "number",
        defaultValue: 24,
        description: "Height in pixels of one time step.",
      },
      timeLabelIntervalMinutes: {
        type: "number",
        defaultValue: 60,
        description:
          "Minutes between time labels, independent of drag snapping. Set to 120 for two-hour labels.",
      },
      timeFormat: {
        type: "choice",
        options: ["12h", "24h"],
        defaultValue: "24h",
      },
      disabled: { type: "boolean", defaultValue: false },
      preventOverlaps: {
        type: "boolean",
        defaultValue: false,
        description:
          "Reject drops, moves and resizes that overlap another block, including across midnight.",
      },
      contextName: {
        type: "string",
        defaultValue: "weekSchedule",
        advanced: true,
        description:
          "Provided data includes startDate, dates, blocks, dailyTotals, weekTotalMinutes and disabled; individual slots add day or block data.",
      },
      activitiesPosition: {
        type: "choice",
        options: ["top", "right"],
        defaultValue: "top",
        description:
          "Position of the Hours and Activities slots relative to the calendar.",
      },
      hours: {
        type: "slot",
        description:
          "Design the Hours, Save, and Violations section here. Bind actions to your APIs; weekSchedule.weekTotalMinutes is available.",
      },
      activities: {
        type: "slot",
        description:
          "Design the Activities section and legend here. Place DraggableActivity components inside this slot.",
      },
      dayHeader: {
        type: "slot",
        description: "Repeated per day; data includes date and dayIndex.",
      },
      rotationLabel: {
        type: "slot",
        description: "Optional label for the Rotation row.",
      },
      rotationHeader: {
        type: "slot",
        description: "Repeated per day; data includes date and dayIndex.",
      },
      statusLabel: {
        type: "slot",
        description: "Optional label for the Status row.",
      },
      statusHeader: {
        type: "slot",
        description: "Repeated per day; data includes date and dayIndex.",
      },
      timeLabel: {
        type: "slot",
        description:
          "Optional design repeated for each time label; data includes timeMinutes and formattedTime.",
      },
      block: {
        type: "slot",
        description:
          "Repeated per visible block segment; data includes block, segment and isDragging.",
      },
      dailyTotal: {
        type: "slot",
        description:
          "Optional design repeated once per day; data includes date, dayIndex and totalMinutes.",
      },
      totalLabel: {
        type: "slot",
        description: "Optional label for the daily totals row.",
      },
      total: { type: "slot", description: "Content below the calendar." },
      onDropActivity: {
        type: "eventHandler",
        argTypes: [{ name: "change", type: "object" }],
        description:
          "Called with activityTypeId, date, startMinutes and endMinutes (dropDurationMinutes after start); update data after saving.",
      },
      onChangeBlock: {
        type: "eventHandler",
        argTypes: [{ name: "change", type: "object" }],
        description:
          "Called with id, date, startMinutes and endMinutes after a move or resize.",
      },
      onBlockClick: {
        type: "eventHandler",
        argTypes: [{ name: "block", type: "object" }],
        description:
          "Click an editable block or press Enter to receive the full current block, including any custom data.",
      },
      onCalendarClick: {
        type: "eventHandler",
        argTypes: [],
        description:
          "Called when clicking the calendar outside activity blocks. Use to clear the selected block.",
      },
      className: { type: "class" },
      style: { type: "object", advanced: true },
    },
    providesData: true,
  });
}

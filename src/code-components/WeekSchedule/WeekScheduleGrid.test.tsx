import { useDataEnv } from "@plasmicapp/react-web/lib/host";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DraggableActivity } from "./DraggableActivity";
import { ScheduleBlock } from "./schedule";
import { WeekScheduleGrid } from "./WeekScheduleGrid";

const canvas = vi.hoisted(() => ({ active: false }));
vi.mock("@plasmicapp/react-web/lib/host", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@plasmicapp/react-web/lib/host")>()),
  usePlasmicCanvasContext: () => canvas.active,
}));

const originalRect = HTMLElement.prototype.getBoundingClientRect;

function rectangle(
  left: number,
  top: number,
  width: number,
  height: number,
): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  };
}

beforeEach(() => {
  HTMLElement.prototype.getBoundingClientRect = function () {
    if (this.hasAttribute("data-schedule-grid"))
      return rectangle(100, 100, 700, 1152);
    if (this.querySelector('[aria-label^="Move block "]')) {
      return rectangle(
        100 + (parseFloat(this.style.left) / 100) * 700,
        100 + (parseFloat(this.style.top) / 100) * 1152,
        (parseFloat(this.style.width) / 100) * 700,
        (parseFloat(this.style.height) / 100) * 1152,
      );
    }
    return rectangle(0, 0, 80, 24);
  };
});

afterEach(() => {
  cleanup();
  HTMLElement.prototype.getBoundingClientRect = originalRect;
  vi.unstubAllGlobals();
  canvas.active = false;
});

function BlockContent() {
  const data = useDataEnv()?.weekSchedule;
  return (
    <span>
      {data.block.id}:{data.segment.date}
    </span>
  );
}

function DailyTotalContent() {
  const data = useDataEnv()?.weekSchedule;
  return (
    <span>
      {data.date}: {data.totalMinutes} minutes
    </span>
  );
}

function SummaryContent({ name, label }: { name: string; label: string }) {
  const data = useDataEnv()?.[name];
  return (
    <span>
      {label}: {data.weekTotalMinutes} minutes, {data.blocks.length} blocks
    </span>
  );
}

function HeaderContent() {
  const data = useDataEnv()?.scheduleData;
  return (
    <span>
      {data.date}: {data.weekTotalMinutes} minutes in week
    </span>
  );
}

function TimeLabelContent() {
  const data = useDataEnv()?.scheduleData;
  return (
    <span>
      {data.formattedTime} ({data.timeMinutes}), {data.weekTotalMinutes} minutes
      in week
    </span>
  );
}

describe("WeekScheduleGrid", () => {
  it("renders an empty calendar while startDate is unavailable and recovers when it loads", () => {
    const { container, rerender } = render(<WeekScheduleGrid />);
    expect(container.querySelector("[data-activities-position]")).toBeTruthy();
    expect(screen.queryByText(/Set a valid start date/)).toBeNull();

    rerender(<WeekScheduleGrid startDate={null} />);
    expect(screen.queryByText(/Set a valid start date/)).toBeNull();

    rerender(<WeekScheduleGrid startDate="" />);
    expect(screen.queryByText(/Set a valid start date/)).toBeNull();

    rerender(<WeekScheduleGrid startDate="2026-01-05" />);
    expect(screen.getByText("2026-01-05")).toBeTruthy();

    rerender(<WeekScheduleGrid />);
    expect(screen.queryByText(/Set a valid start date/)).toBeNull();
  });

  it("skips invalid blocks without crashing the calendar", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    render(
      <WeekScheduleGrid
        startDate="2026-01-05"
        blocks={[
          {
            id: "valid",
            date: "2026-01-05T00:00:00",
            startMinutes: 60,
            endMinutes: 120,
            label: "Clinic",
          },
          {
            id: "invalid-date",
            date: "not-a-date",
            startMinutes: 60,
            endMinutes: 120,
          },
          {
            id: "invalid-time",
            date: "2026-01-05",
            startMinutes: 120,
            endMinutes: 60,
          },
        ]}
        block={<BlockContent />}
      />,
    );

    expect(screen.getByText("valid:2026-01-05")).toBeTruthy();
    expect(screen.queryByText(/invalid-date/)).toBeNull();
    expect(screen.queryByText(/invalid-time/)).toBeNull();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("uses a block label for move and resize accessibility labels", () => {
    render(
      <WeekScheduleGrid
        startDate="2026-01-05"
        blocks={[
          {
            id: "internal-123",
            label: "Clinical Conference",
            date: "2026-01-05",
            startMinutes: 60,
            endMinutes: 120,
          },
        ]}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Move block Clinical Conference" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("spinbutton", {
        name: "Resize start of block Clinical Conference",
      }),
    ).toBeTruthy();
  });

  it("uses the configured duration when an activity is dropped", async () => {
    const user = userEvent.setup();
    const onDropActivity = vi.fn();
    render(
      <WeekScheduleGrid
        startDate="2026-01-05"
        dropDurationMinutes={45}
        activities={
          <DraggableActivity activityTypeId="conference">
            Conference
          </DraggableActivity>
        }
        onDropActivity={onDropActivity}
      />,
    );

    screen.getByRole("button", { name: "Conference" }).focus();
    await user.keyboard("[Space][ArrowDown][Space]");
    expect(onDropActivity).toHaveBeenCalledWith({
      activityTypeId: "conference",
      date: "2026-01-05",
      startMinutes: 15,
      endMinutes: 60,
    });
  });

  it("renders API timestamp dates and emits calendar dates after resizing", async () => {
    const user = userEvent.setup();
    const onChangeBlock = vi.fn();
    const blocks = [
      {
        id: "api-block",
        date: "2026-01-05T00:00:00+05:30",
        startMinutes: 1380,
        endMinutes: 1500,
      },
    ];
    render(
      <WeekScheduleGrid
        startDate="2026-01-05T00:00:00"
        blocks={blocks}
        block={<BlockContent />}
        onChangeBlock={onChangeBlock}
      />,
    );
    expect(screen.getByText("api-block:2026-01-05")).toBeTruthy();
    expect(screen.getByText("api-block:2026-01-06")).toBeTruthy();
    expect(
      screen.getByRole("group", { name: "2026-01-05 total" }).textContent,
    ).toBe("1 h");
    screen
      .getByRole("spinbutton", { name: "Resize end of block api-block" })
      .focus();
    await user.keyboard("[ArrowDown]");
    expect(onChangeBlock).toHaveBeenCalledWith({
      id: "api-block",
      date: "2026-01-05",
      startMinutes: 1380,
      endMinutes: 1515,
    });
    expect(blocks[0].date).toBe("2026-01-05T00:00:00+05:30");
  });

  it("allows Studio styles to override the root layout", () => {
    const { container } = render(
      <WeekScheduleGrid
        startDate="2026-01-05"
        className="custom-schedule"
        style={{ gap: 20 }}
      />,
    );
    const root = container.querySelector<HTMLElement>(".custom-schedule");
    expect(root?.style.gap).toBe("20px");
  });

  it("updates totals when dropped activities are fed back as blocks", async () => {
    function ControlledSchedule() {
      const [blocks, setBlocks] = useState<ScheduleBlock[]>([]);
      return (
        <WeekScheduleGrid
          startDate="2026-01-05"
          blocks={blocks}
          activities={
            <>
              <DraggableActivity activityTypeId="conference">
                Conference
              </DraggableActivity>
              <DraggableActivity activityTypeId="day-off">
                Day off
              </DraggableActivity>
            </>
          }
          hours={<SummaryContent name="weekSchedule" label="Hours" />}
          onDropActivity={(change) =>
            setBlocks((current) => [
              ...current,
              {
                ...change,
                id: change.activityTypeId,
                countsTowardTotal: change.activityTypeId !== "day-off",
              },
            ])
          }
        />
      );
    }

    const user = userEvent.setup();
    render(<ControlledSchedule />);
    expect(screen.getByText("Hours: 0 minutes, 0 blocks")).toBeTruthy();

    screen.getByRole("button", { name: "Conference" }).focus();
    await user.keyboard("[Space][ArrowDown][Space]");
    expect(screen.getByText("Hours: 120 minutes, 1 blocks")).toBeTruthy();
    expect(
      screen.getByRole("group", { name: "2026-01-05 total" }).textContent,
    ).toBe("2 h");
    expect(screen.getByRole("button", { name: "Conference" })).toBeTruthy();

    screen.getByRole("button", { name: "Day off" }).focus();
    await user.keyboard("[Space][ArrowDown][Space]");
    expect(screen.getByText("Hours: 120 minutes, 2 blocks")).toBeTruthy();
    expect(
      screen.getByRole("group", { name: "2026-01-05 total" }).textContent,
    ).toBe("2 h");
  });

  it("uses a configurable time-label interval independently of drag snapping", () => {
    const { rerender } = render(
      <WeekScheduleGrid
        startDate="2026-01-05"
        timeLabelIntervalMinutes={120}
        timeFormat="12h"
      />,
    );
    expect(screen.queryByText("12:00 am")).toBeNull();
    expect(screen.getByText("2:00 am")).toBeTruthy();
    expect(screen.queryByText("1:00 am")).toBeNull();
    expect(screen.getByText("10:00 pm")).toBeTruthy();
    rerender(
      <WeekScheduleGrid
        startDate="2026-01-05"
        timeLabelIntervalMinutes={90}
        timeFormat="12h"
      />,
    );
    expect(screen.getByText("1:30 am")).toBeTruthy();
    expect(screen.queryByText("2:00 am")).toBeNull();
  });

  it("provides formatted time and weekly data to custom labels", () => {
    const { rerender } = render(
      <WeekScheduleGrid
        startDate="2026-01-05"
        contextName="scheduleData"
        timeLabelIntervalMinutes={120}
        timeFormat="12h"
        timeLabel={<TimeLabelContent />}
        totalLabel={<span>Daily hours</span>}
      />,
    );
    expect(screen.queryByText("12:00 am (0), 0 minutes in week")).toBeNull();
    expect(screen.getByText("2:00 am (120), 0 minutes in week")).toBeTruthy();
    expect(screen.getByText("Daily hours")).toBeTruthy();
    expect(screen.queryByText("Total")).toBeNull();

    rerender(
      <WeekScheduleGrid
        startDate="2026-01-05"
        contextName="scheduleData"
        timeLabelIntervalMinutes={90}
        timeFormat="24h"
        blocks={[
          { id: "a", date: "2026-01-05", startMinutes: 0, endMinutes: 60 },
        ]}
        timeLabel={<TimeLabelContent />}
      />,
    );
    expect(screen.queryByText("00:00 (0), 60 minutes in week")).toBeNull();
    expect(screen.getByText("01:30 (90), 60 minutes in week")).toBeTruthy();
    expect(screen.queryByText("2:00 am (120), 0 minutes in week")).toBeNull();
    expect(screen.getByText("Total")).toBeTruthy();
  });

  it("exposes daily totals to custom slots and updates them when blocks change", () => {
    const { rerender } = render(
      <WeekScheduleGrid
        startDate="2026-01-05"
        blocks={[
          { id: "a", date: "2026-01-05", startMinutes: 1380, endMinutes: 1500 },
        ]}
        dailyTotal={<DailyTotalContent />}
      />,
    );
    expect(screen.getByText("2026-01-05: 60 minutes")).toBeTruthy();
    expect(screen.getByText("2026-01-06: 60 minutes")).toBeTruthy();
    rerender(
      <WeekScheduleGrid
        startDate="2026-01-05"
        blocks={[
          { id: "a", date: "2026-01-06", startMinutes: 0, endMinutes: 90 },
        ]}
        dailyTotal={<DailyTotalContent />}
      />,
    );
    expect(screen.getByText("2026-01-05: 0 minutes")).toBeTruthy();
    expect(screen.getByText("2026-01-06: 90 minutes")).toBeTruthy();
  });

  it("provides weekly data to both sidebar sections and nested slots", () => {
    const renderGrid = (endMinutes: number) => (
      <WeekScheduleGrid
        startDate="2026-01-05"
        contextName="scheduleData"
        blocks={[
          { id: "a", date: "2026-01-05", startMinutes: 1380, endMinutes },
        ]}
        hours={<SummaryContent name="scheduleData" label="Hours" />}
        activities={<SummaryContent name="scheduleData" label="Activities" />}
        dayHeader={<HeaderContent />}
        block={<SummaryContent name="scheduleData" label="Block" />}
        dailyTotal={<SummaryContent name="scheduleData" label="Day total" />}
        total={<SummaryContent name="scheduleData" label="Footer" />}
      />
    );
    const { rerender } = render(renderGrid(1500));
    expect(screen.getByText("Hours: 120 minutes, 1 blocks")).toBeTruthy();
    expect(screen.getByText("Activities: 120 minutes, 1 blocks")).toBeTruthy();
    expect(screen.getByText("Footer: 120 minutes, 1 blocks")).toBeTruthy();
    expect(screen.getAllByText("Block: 120 minutes, 1 blocks")).toHaveLength(2);
    expect(
      screen.getAllByText("Day total: 120 minutes, 1 blocks"),
    ).toHaveLength(7);
    expect(screen.getByText("2026-01-06: 120 minutes in week")).toBeTruthy();
    rerender(renderGrid(1530));
    expect(screen.getByText("Hours: 150 minutes, 1 blocks")).toBeTruthy();
    expect(screen.getByText("Activities: 150 minutes, 1 blocks")).toBeTruthy();
    expect(screen.getAllByText("Block: 150 minutes, 1 blocks")).toHaveLength(2);
    expect(screen.getByText("2026-01-06: 150 minutes in week")).toBeTruthy();
  });

  it("renders editable rotation and status row labels outside their repeated cells", () => {
    render(
      <WeekScheduleGrid
        startDate="2026-01-05"
        rotationLabel={<span>Service</span>}
        rotationHeader={<span>Rotation cell</span>}
        statusHeader={<span>Status cell</span>}
      />,
    );
    expect(screen.getByText("Service")).toBeTruthy();
    expect(screen.getByText("Status")).toBeTruthy();
    expect(screen.getAllByText("Rotation cell")).toHaveLength(7);
    expect(screen.getAllByText("Status cell")).toHaveLength(7);
  });

  it("renders both parts of an overnight block with slot data", () => {
    render(
      <WeekScheduleGrid
        startDate="2026-01-05"
        blocks={[
          {
            id: "night",
            date: "2026-01-05",
            startMinutes: 1380,
            endMinutes: 1500,
          },
        ]}
        block={<BlockContent />}
      />,
    );
    expect(screen.getByText("night:2026-01-05")).toBeTruthy();
    expect(screen.getByText("night:2026-01-06")).toBeTruthy();
    expect(screen.getAllByRole("spinbutton")).toHaveLength(2);
  });

  it("sends a resize change on keyboard input, clamped to at least one step", async () => {
    const user = userEvent.setup();
    const onChangeBlock = vi.fn();
    render(
      <WeekScheduleGrid
        startDate="2026-01-05"
        stepMinutes={30}
        blocks={[
          { id: "a", date: "2026-01-05", startMinutes: 60, endMinutes: 90 },
        ]}
        onChangeBlock={onChangeBlock}
      />,
    );
    screen.getByRole("spinbutton", { name: "Resize end of block a" }).focus();
    await user.keyboard("[ArrowUp]");
    expect(onChangeBlock).not.toHaveBeenCalled();
    await user.keyboard("[ArrowDown]");
    expect(onChangeBlock).toHaveBeenCalledWith({
      id: "a",
      date: "2026-01-05",
      startMinutes: 60,
      endMinutes: 120,
    });
  });

  it("resizes the start across midnight without changing the absolute end time", async () => {
    const user = userEvent.setup();
    const onChangeBlock = vi.fn();
    render(
      <WeekScheduleGrid
        startDate="2026-01-05"
        blocks={[
          { id: "a", date: "2026-01-06", startMinutes: 0, endMinutes: 60 },
        ]}
        onChangeBlock={onChangeBlock}
      />,
    );
    screen.getByRole("spinbutton", { name: "Resize start of block a" }).focus();
    await user.keyboard("[ArrowUp]");
    expect(onChangeBlock).toHaveBeenCalledWith({
      id: "a",
      date: "2026-01-05",
      startMinutes: 1425,
      endMinutes: 1500,
    });
  });

  it("does not resize the start past the minimum duration", async () => {
    const user = userEvent.setup();
    const onChangeBlock = vi.fn();
    render(
      <WeekScheduleGrid
        startDate="2026-01-05"
        blocks={[
          { id: "a", date: "2026-01-05", startMinutes: 60, endMinutes: 75 },
        ]}
        onChangeBlock={onChangeBlock}
      />,
    );
    screen.getByRole("spinbutton", { name: "Resize start of block a" }).focus();
    await user.keyboard("[ArrowDown]");
    expect(onChangeBlock).not.toHaveBeenCalled();
  });

  it("resizes the start by a snapped pointer step", () => {
    class TestPointerEvent extends MouseEvent {
      pointerId: number;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerId = init.pointerId ?? 1;
      }
    }
    vi.stubGlobal("PointerEvent", TestPointerEvent);
    const onChangeBlock = vi.fn();
    render(
      <WeekScheduleGrid
        startDate="2026-01-05"
        blocks={[
          { id: "a", date: "2026-01-05", startMinutes: 60, endMinutes: 120 },
        ]}
        onChangeBlock={onChangeBlock}
      />,
    );
    const handle = screen.getByRole("spinbutton", {
      name: "Resize start of block a",
    });
    Object.defineProperty(handle, "setPointerCapture", { value: vi.fn() });
    fireEvent.pointerDown(handle, { pointerId: 1, button: 0, clientY: 100 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientY: 124 });
    expect(onChangeBlock).not.toHaveBeenCalled();
    fireEvent.pointerUp(handle, { pointerId: 1, clientY: 124 });
    expect(onChangeBlock).toHaveBeenCalledWith({
      id: "a",
      date: "2026-01-05",
      startMinutes: 75,
      endMinutes: 120,
    });
  });

  it("does not allow a read-only overnight block to move or resize", async () => {
    const user = userEvent.setup();
    const onChangeBlock = vi.fn();
    render(
      <WeekScheduleGrid
        startDate="2026-01-05"
        blocks={[
          {
            id: "locked",
            date: "2026-01-05",
            startMinutes: 1380,
            endMinutes: 1500,
            editable: false,
          },
        ]}
        onChangeBlock={onChangeBlock}
      />,
    );
    const segments = screen.getAllByRole("button", {
      name: "Block locked (non-editable)",
    });
    expect(segments).toHaveLength(2);
    expect(
      segments.every((segment) => segment.hasAttribute("data-read-only")),
    ).toBe(true);
    expect(
      segments.every(
        (segment) => segment.getAttribute("aria-disabled") === "true",
      ),
    ).toBe(true);
    expect(screen.queryByRole("spinbutton")).toBeNull();
    segments[0].focus();
    await user.keyboard("[Space][ArrowDown][Space]");
    expect(onChangeBlock).not.toHaveBeenCalled();
  });

  it("exposes grips while an editable block is being dragged", async () => {
    const user = userEvent.setup();
    render(
      <WeekScheduleGrid
        startDate="2026-01-05"
        blocks={[
          { id: "a", date: "2026-01-05", startMinutes: 60, endMinutes: 120 },
        ]}
      />,
    );
    const block = screen.getByRole("button", { name: "Move block a" });
    const segment = block.parentElement;
    expect(segment?.getAttribute("data-dragging")).toBeNull();
    block.focus();
    await user.keyboard("[Space]");
    expect(segment?.getAttribute("data-dragging")).toBe("true");
    expect(
      screen.getByRole("spinbutton", { name: "Resize start of block a" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("spinbutton", { name: "Resize end of block a" }),
    ).toBeTruthy();
    await user.keyboard("[Escape]");
  });

  it("drops a palette activity with the keyboard without removing the chip", async () => {
    const user = userEvent.setup();
    const onDropActivity = vi.fn();
    render(
      <WeekScheduleGrid
        startDate="2026-01-05"
        slotHeight={12}
        activities={
          <DraggableActivity activityTypeId="conference">
            Conference
          </DraggableActivity>
        }
        onDropActivity={onDropActivity}
      />,
    );
    screen.getByRole("button", { name: "Conference" }).focus();
    await user.keyboard("[Space][ArrowDown][ArrowRight][Space]");
    expect(onDropActivity).toHaveBeenCalledWith({
      activityTypeId: "conference",
      date: "2026-01-06",
      startMinutes: 0,
      endMinutes: 120,
    });
    expect(screen.getByText("Conference")).toBeTruthy();
  });

  it("moves a block one time step with the keyboard without shifting by its height", async () => {
    const user = userEvent.setup();
    const onChangeBlock = vi.fn();
    render(
      <WeekScheduleGrid
        startDate="2026-01-05"
        stepMinutes={30}
        blocks={[
          { id: "a", date: "2026-01-05", startMinutes: 60, endMinutes: 180 },
        ]}
        onChangeBlock={onChangeBlock}
      />,
    );
    screen.getByRole("button", { name: "Move block a" }).focus();
    await user.keyboard("[Space][ArrowDown][Space]");
    expect(onChangeBlock).toHaveBeenCalledWith({
      id: "a",
      date: "2026-01-05",
      startMinutes: 90,
      endMinutes: 210,
    });
  });

  it("does not allow keyboard dragging or resizing when disabled", async () => {
    const user = userEvent.setup();
    const onDropActivity = vi.fn();
    render(
      <WeekScheduleGrid
        disabled
        startDate="2026-01-05"
        activities={
          <DraggableActivity activityTypeId="a">Activity</DraggableActivity>
        }
        blocks={[
          { id: "a", date: "2026-01-05", startMinutes: 0, endMinutes: 30 },
        ]}
        onDropActivity={onDropActivity}
      />,
    );
    screen.getByRole("button", { name: "Activity" }).focus();
    await user.keyboard("[Space][ArrowDown][Space]");
    expect(onDropActivity).not.toHaveBeenCalled();
    expect(screen.queryByRole("spinbutton")).toBeNull();
  });

  it("disables dragging and resizing in the Studio canvas", async () => {
    canvas.active = true;
    const user = userEvent.setup();
    const onDropActivity = vi.fn();
    render(
      <WeekScheduleGrid
        startDate="2026-01-05"
        activities={
          <DraggableActivity activityTypeId="a">Activity</DraggableActivity>
        }
        blocks={[
          { id: "a", date: "2026-01-05", startMinutes: 0, endMinutes: 30 },
        ]}
        onDropActivity={onDropActivity}
      />,
    );
    const chip = screen.getByRole("button", { name: "Activity" });
    expect(
      screen
        .getByRole("button", { name: "Block a (non-editable)" })
        .hasAttribute("data-read-only"),
    ).toBe(false);
    expect(chip.getAttribute("aria-disabled")).toBe("true");
    chip.focus();
    await user.keyboard("[Space][ArrowDown][Space]");
    expect(onDropActivity).not.toHaveBeenCalled();
    expect(screen.queryByRole("spinbutton")).toBeNull();
  });

  it("does not emit a drop when the keyboard drag is cancelled", async () => {
    const user = userEvent.setup();
    const onDropActivity = vi.fn();
    render(
      <WeekScheduleGrid
        startDate="2026-01-05"
        activities={
          <DraggableActivity activityTypeId="a">Activity</DraggableActivity>
        }
        onDropActivity={onDropActivity}
      />,
    );
    screen.getByRole("button", { name: "Activity" }).focus();
    await user.keyboard("[Space][ArrowDown]");
    expect(document.querySelector("[data-schedule-preview]")).toBeTruthy();
    await user.keyboard("[Escape]");
    expect(document.querySelector("[data-schedule-preview]")).toBeNull();
    expect(onDropActivity).not.toHaveBeenCalled();
  });

  it("emits a snapped resize only when the pointer is released", () => {
    class TestPointerEvent extends MouseEvent {
      pointerId: number;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerId = init.pointerId ?? 1;
      }
    }
    vi.stubGlobal("PointerEvent", TestPointerEvent);
    const onChangeBlock = vi.fn();
    render(
      <WeekScheduleGrid
        startDate="2026-01-05"
        stepMinutes={30}
        blocks={[
          { id: "a", date: "2026-01-05", startMinutes: 1380, endMinutes: 1440 },
        ]}
        onChangeBlock={onChangeBlock}
      />,
    );
    const handle = screen.getByRole("spinbutton", {
      name: "Resize end of block a",
    });
    Object.defineProperty(handle, "setPointerCapture", { value: vi.fn() });
    fireEvent.pointerDown(handle, { pointerId: 1, button: 0, clientY: 100 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientY: 125 });
    expect(onChangeBlock).not.toHaveBeenCalled();
    fireEvent.pointerUp(handle, { pointerId: 1, clientY: 125 });
    expect(onChangeBlock).toHaveBeenCalledWith({
      id: "a",
      date: "2026-01-05",
      startMinutes: 1380,
      endMinutes: 1470,
    });
  });

  it("previews the snapped pointer position and emits it only on drop", async () => {
    class TestPointerEvent extends MouseEvent {
      pointerId: number;
      isPrimary = true;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerId = init.pointerId ?? 1;
      }
    }
    vi.stubGlobal("PointerEvent", TestPointerEvent);
    const onDropActivity = vi.fn();
    render(
      <WeekScheduleGrid
        startDate="2026-01-05"
        stepMinutes={30}
        activities={
          <DraggableActivity activityTypeId="a">Activity</DraggableActivity>
        }
        onDropActivity={onDropActivity}
      />,
    );
    fireEvent.pointerDown(screen.getByRole("button", { name: "Activity" }), {
      pointerId: 1,
      button: 0,
      clientX: 20,
      clientY: 10,
    });
    fireEvent.pointerMove(document, { pointerId: 1, clientX: 30, clientY: 20 });
    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: "Activity" })
          .getAttribute("aria-pressed"),
      ).toBe("true"),
    );
    fireEvent.pointerMove(document, {
      pointerId: 1,
      clientX: 250,
      clientY: 268,
    });
    await waitFor(() =>
      expect(document.querySelector("[data-schedule-over]")).toBeTruthy(),
    );
    const preview = document.querySelector<HTMLElement>(
      "[data-schedule-preview]",
    );
    expect(preview?.dataset.date).toBe("2026-01-06");
    expect(preview?.dataset.startMinutes).toBe("210");
    expect(preview?.dataset.endMinutes).toBe("330");
    expect(onDropActivity).not.toHaveBeenCalled();
    fireEvent.pointerMove(document, { pointerId: 1, clientX: 50, clientY: 50 });
    await waitFor(() =>
      expect(document.querySelector("[data-schedule-preview]")).toBeNull(),
    );
    fireEvent.pointerMove(document, {
      pointerId: 1,
      clientX: 250,
      clientY: 268,
    });
    await waitFor(() =>
      expect(document.querySelector("[data-schedule-preview]")).toBeTruthy(),
    );
    fireEvent.pointerUp(document, { pointerId: 1, clientX: 250, clientY: 268 });
    await waitFor(() =>
      expect(onDropActivity).toHaveBeenCalledWith({
        activityTypeId: "a",
        date: "2026-01-06",
        startMinutes: 210,
        endMinutes: 330,
      }),
    );
    expect(document.querySelector("[data-schedule-preview]")).toBeNull();
  });

  it("snaps a late drop to 15 minutes and proposes a two-hour overnight block", async () => {
    class TestPointerEvent extends MouseEvent {
      pointerId = 1;
      isPrimary = true;
    }
    vi.stubGlobal("PointerEvent", TestPointerEvent);
    const onDropActivity = vi.fn();
    render(
      <WeekScheduleGrid
        startDate="2026-01-05"
        activities={
          <DraggableActivity activityTypeId="a">Activity</DraggableActivity>
        }
        onDropActivity={onDropActivity}
      />,
    );
    fireEvent.pointerDown(screen.getByRole("button", { name: "Activity" }), {
      pointerId: 1,
      button: 0,
      clientX: 20,
      clientY: 10,
    });
    fireEvent.pointerMove(document, { pointerId: 1, clientX: 30, clientY: 20 });
    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: "Activity" })
          .getAttribute("aria-pressed"),
      ).toBe("true"),
    );
    fireEvent.pointerMove(document, {
      pointerId: 1,
      clientX: 150,
      clientY: 1245,
    });
    await waitFor(() =>
      expect(document.querySelector("[data-schedule-over]")).toBeTruthy(),
    );
    expect(
      Array.from(
        document.querySelectorAll<HTMLElement>("[data-schedule-preview]"),
        (element) => [
          element.dataset.date,
          element.dataset.startMinutes,
          element.dataset.endMinutes,
        ],
      ),
    ).toEqual([
      ["2026-01-05", "1425", "1440"],
      ["2026-01-06", "0", "105"],
    ]);
    fireEvent.pointerUp(document, {
      pointerId: 1,
      clientX: 150,
      clientY: 1245,
    });
    await waitFor(() =>
      expect(onDropActivity).toHaveBeenCalledWith({
        activityTypeId: "a",
        date: "2026-01-05",
        startMinutes: 1425,
        endMinutes: 1545,
      }),
    );
  });

  it("moves an overnight block by dragging its second segment", async () => {
    class TestPointerEvent extends MouseEvent {
      pointerId: number;
      isPrimary = true;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerId = init.pointerId ?? 1;
      }
    }
    vi.stubGlobal("PointerEvent", TestPointerEvent);
    const onChangeBlock = vi.fn();
    render(
      <WeekScheduleGrid
        startDate="2026-01-05"
        stepMinutes={30}
        blocks={[
          {
            id: "night",
            date: "2026-01-05",
            startMinutes: 1380,
            endMinutes: 1500,
          },
        ]}
        onChangeBlock={onChangeBlock}
      />,
    );
    const segments = screen.getAllByRole("button", {
      name: "Move block night",
    });
    fireEvent.pointerDown(segments[1], {
      pointerId: 1,
      button: 0,
      clientX: 250,
      clientY: 110,
    });
    fireEvent.pointerMove(document, {
      pointerId: 1,
      clientX: 260,
      clientY: 120,
    });
    await waitFor(() =>
      expect(segments[1].getAttribute("aria-pressed")).toBe("true"),
    );
    fireEvent.pointerMove(document, {
      pointerId: 1,
      clientX: 350,
      clientY: 134,
    });
    await waitFor(() =>
      expect(document.querySelector("[data-schedule-over]")).toBeTruthy(),
    );
    fireEvent.pointerUp(document, {
      pointerId: 1,
      clientX: 350,
      clientY: 134,
    });
    await waitFor(() =>
      expect(onChangeBlock).toHaveBeenCalledWith({
        id: "night",
        date: "2026-01-06",
        startMinutes: 1410,
        endMinutes: 1530,
      }),
    );
  });
});

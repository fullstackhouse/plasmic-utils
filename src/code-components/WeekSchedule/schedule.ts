export const DAY_MINUTES = 24 * 60;

export interface ScheduleBlock {
  id: string;
  /** Human-readable activity name used by accessibility labels. */
  label?: string | null;
  date: string;
  startMinutes: number;
  /** Minutes from midnight on date; values above 1440 cross midnight. */
  endMinutes: number;
  editable?: boolean | null;
  countsTowardTotal?: boolean | null;
  [key: string]: unknown;
}

export interface ScheduleSegment {
  block: ScheduleBlock;
  date: string;
  dayIndex: number;
  startMinutes: number;
  endMinutes: number;
  offsetMinutes: number;
  lane: number;
  lanes: number;
  isLast: boolean;
}

export function hasScheduleOverlap(
  candidate: Pick<ScheduleBlock, "date" | "startMinutes" | "endMinutes">,
  blocks: ScheduleBlock[],
  excludeId?: string,
): boolean {
  const start =
    dayNumber(candidate.date) * DAY_MINUTES + candidate.startMinutes;
  const end = dayNumber(candidate.date) * DAY_MINUTES + candidate.endMinutes;
  return blocks.some((block) => {
    if (block.id === excludeId) return false;
    const blockStart = dayNumber(block.date) * DAY_MINUTES;
    return (
      start < blockStart + block.endMinutes &&
      blockStart + block.startMinutes < end
    );
  });
}

export function dayNumber(date: string): number {
  if (
    typeof date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(
      date,
    ) ||
    (date.length > 10 && !Number.isFinite(Date.parse(date)))
  ) {
    throw new Error(`Invalid schedule date: ${date}`);
  }
  const calendarDate = date.slice(0, 10);
  const timestamp = Date.parse(`${calendarDate}T00:00:00Z`);
  if (
    !Number.isFinite(timestamp) ||
    new Date(timestamp).toISOString().slice(0, 10) !== calendarDate
  ) {
    throw new Error(`Invalid schedule date: ${date}`);
  }
  return timestamp / 86400000;
}

export function formatDay(day: number): string {
  return new Date(day * 86400000).toISOString().slice(0, 10);
}

export function validateSchedule(
  startDate: string,
  blocks: ScheduleBlock[],
  stepMinutes: number,
) {
  dayNumber(startDate);
  if (
    !Number.isInteger(stepMinutes) ||
    stepMinutes <= 0 ||
    DAY_MINUTES % stepMinutes !== 0
  ) {
    throw new Error(
      "stepMinutes must be a positive whole-number divisor of 1440",
    );
  }
  const ids = new Set<string>();
  for (const block of blocks) {
    if (typeof block.id !== "string" || !block.id || ids.has(block.id)) {
      throw new Error("Schedule blocks must have unique, non-empty string ids");
    }
    ids.add(block.id);
    dayNumber(block.date);
    if (block.label != null && typeof block.label !== "string") {
      throw new Error(`Invalid label value for schedule block ${block.id}`);
    }
    if (block.editable != null && typeof block.editable !== "boolean") {
      throw new Error(`Invalid editable value for schedule block ${block.id}`);
    }
    if (
      block.countsTowardTotal != null &&
      typeof block.countsTowardTotal !== "boolean"
    ) {
      throw new Error(
        `Invalid countsTowardTotal value for schedule block ${block.id}`,
      );
    }
    if (
      !Number.isInteger(block.startMinutes) ||
      block.startMinutes < 0 ||
      block.startMinutes >= DAY_MINUTES ||
      !Number.isInteger(block.endMinutes) ||
      block.endMinutes <= block.startMinutes
    ) {
      throw new Error(`Invalid time range for schedule block ${block.id}`);
    }
  }
}

export function makeSegments(
  startDate: string,
  blocks: ScheduleBlock[],
): ScheduleSegment[] {
  const firstDay = dayNumber(startDate);
  const result: ScheduleSegment[] = [];
  for (const block of blocks) {
    const blockDay = dayNumber(block.date);
    const absoluteStart = blockDay * DAY_MINUTES + block.startMinutes;
    const absoluteEnd = blockDay * DAY_MINUTES + block.endMinutes;
    for (let dayIndex = 0; dayIndex < 7; dayIndex++) {
      const day = firstDay + dayIndex;
      const start = Math.max(absoluteStart, day * DAY_MINUTES);
      const end = Math.min(absoluteEnd, (day + 1) * DAY_MINUTES);
      if (start >= end) continue;
      result.push({
        block,
        date: formatDay(day),
        dayIndex,
        startMinutes: start - day * DAY_MINUTES,
        endMinutes: end - day * DAY_MINUTES,
        offsetMinutes: start - absoluteStart,
        lane: 0,
        lanes: 1,
        isLast: end === absoluteEnd,
      });
    }
  }

  for (let day = 0; day < 7; day++) {
    const segments = result
      .filter((item) => item.dayIndex === day)
      .sort(
        (a, b) =>
          a.startMinutes - b.startMinutes || a.endMinutes - b.endMinutes,
      );
    let group: ScheduleSegment[] = [];
    let laneEnds: number[] = [];
    let groupEnd = -1;
    const finishGroup = () => {
      for (const item of group) item.lanes = laneEnds.length;
    };
    for (const segment of segments) {
      if (segment.startMinutes >= groupEnd) {
        finishGroup();
        group = [];
        laneEnds = [];
      }
      let lane = laneEnds.findIndex((end) => end <= segment.startMinutes);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = segment.endMinutes;
      segment.lane = lane;
      group.push(segment);
      groupEnd = Math.max(groupEnd, segment.endMinutes);
    }
    finishGroup();
  }
  return result;
}

export function getDailyTotals(segments: ScheduleSegment[]): number[] {
  const totals = Array<number>(7).fill(0);
  for (const segment of segments) {
    if (segment.block.countsTowardTotal !== false) {
      totals[segment.dayIndex] += segment.endMinutes - segment.startMinutes;
    }
  }
  return totals;
}

export function resizeBlock(
  block: ScheduleBlock,
  edge: "start" | "end",
  minutes: number,
  stepMinutes: number,
) {
  const snapped = Math.round(minutes / stepMinutes) * stepMinutes;
  if (edge === "end") {
    const minEnd =
      Math.ceil((block.startMinutes + stepMinutes) / stepMinutes) * stepMinutes;
    return {
      id: block.id,
      date: block.date,
      startMinutes: block.startMinutes,
      endMinutes: Math.max(minEnd, snapped),
    };
  }
  const maxStart =
    Math.floor((block.endMinutes - stepMinutes) / stepMinutes) * stepMinutes;
  const start = Math.min(maxStart, snapped);
  const dayOffset = Math.floor(start / DAY_MINUTES);
  return {
    id: block.id,
    date: formatDay(dayNumber(block.date) + dayOffset),
    startMinutes: ((start % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES,
    endMinutes: block.endMinutes - dayOffset * DAY_MINUTES,
  };
}

export function moveBlock(
  block: ScheduleBlock,
  targetDay: number,
  targetMinutes: number,
  offsetMinutes: number,
  stepMinutes: number,
) {
  const start =
    Math.round(
      (targetDay * DAY_MINUTES + targetMinutes - offsetMinutes) / stepMinutes,
    ) * stepMinutes;
  const date = formatDay(Math.floor(start / DAY_MINUTES));
  const startMinutes = ((start % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  return {
    id: block.id,
    date,
    startMinutes,
    endMinutes: startMinutes + block.endMinutes - block.startMinutes,
  };
}

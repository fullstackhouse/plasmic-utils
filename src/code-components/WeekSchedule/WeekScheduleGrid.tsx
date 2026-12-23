import {
  closestCenter,
  CollisionDetection,
  DndContext,
  DragEndEvent,
  DragMoveEvent,
  KeyboardCoordinateGetter,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { usePlasmicCanvasContext } from "@plasmicapp/react-web/lib/host";
import {
  CSSProperties,
  KeyboardEvent,
  PointerEvent,
  ReactNode,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { MemoDataProvider } from "../MemoDataProvider/MemoDataProvider";
import { WeekScheduleDragContext } from "./DraggableActivity";
import {
  DAY_MINUTES,
  dayNumber,
  formatDay,
  getDailyTotals,
  hasScheduleOverlap,
  makeSegments,
  moveBlock,
  resizeBlock,
  ScheduleBlock,
  ScheduleSegment,
  validateSchedule,
} from "./schedule";
import styles from "./WeekScheduleGrid.module.css";

export interface ScheduleChange {
  id: string;
  date: string;
  startMinutes: number;
  endMinutes: number;
}

export interface WeekScheduleData {
  startDate: string;
  dates: string[];
  blocks: ScheduleBlock[];
  dailyTotals: number[];
  weekTotalMinutes: number;
  disabled: boolean;
}

export interface WeekScheduleGridProps {
  startDate?: string | null;
  blocks?: ScheduleBlock[];
  dropDurationMinutes?: number;
  stepMinutes?: number;
  slotHeight?: number;
  timeLabelIntervalMinutes?: number;
  timeFormat?: "12h" | "24h";
  disabled?: boolean;
  preventOverlaps?: boolean;
  contextName?: string;
  activitiesPosition?: "top" | "right";
  hours?: ReactNode;
  activities?: ReactNode;
  dayHeader?: ReactNode;
  rotationLabel?: ReactNode;
  rotationHeader?: ReactNode;
  statusLabel?: ReactNode;
  statusHeader?: ReactNode;
  timeLabel?: ReactNode;
  block?: ReactNode;
  dailyTotal?: ReactNode;
  totalLabel?: ReactNode;
  total?: ReactNode;
  onDropActivity?: (change: {
    activityTypeId: string;
    date: string;
    startMinutes: number;
    endMinutes: number;
  }) => void;
  onChangeBlock?: (change: ScheduleChange) => void;
  onBlockClick?: (block: ScheduleBlock) => void;
  onCalendarClick?: () => void;
  className?: string;
  style?: CSSProperties;
}

const emptyBlocks: ScheduleBlock[] = [];

function formatTimeLabel(minutes: number, format: "12h" | "24h") {
  const hour = Math.floor(minutes / 60);
  const minute = String(minutes % 60).padStart(2, "0");
  return format === "12h"
    ? `${hour % 12 || 12}:${minute} ${hour < 12 ? "am" : "pm"}`
    : `${String(hour).padStart(2, "0")}:${minute}`;
}

function formatDuration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const remaining = minutes % 60;
  if (!hours) return `${remaining} min`;
  return remaining ? `${hours} h ${remaining} min` : `${hours} h`;
}

function isPointerEvent(event: Event): event is globalThis.PointerEvent {
  return "clientX" in event && "clientY" in event;
}

function segmentHorizontalStyle(segment: ScheduleSegment): CSSProperties {
  const left = (segment.dayIndex / 7) * 100;
  const width = 100 / 7;
  if (!segment.lane) return { left: `${left}%`, width: `${width}%` };
  const offset = `min(calc(var(--week-schedule-overlap-offset, 16px) * ${segment.lane}), ${(40 / 7) * (segment.lane / Math.max(1, segment.lanes - 1))}%)`;
  return {
    left: `calc(${left}% + ${offset})`,
    width: `calc(${width}% - ${offset})`,
  };
}

function segmentVerticalStyle(
  startMinutes: number,
  endMinutes: number,
): CSSProperties {
  const top = (Math.min(DAY_MINUTES, startMinutes) / DAY_MINUTES) * 100;
  return {
    top: `${top}%`,
    height: `${(Math.max(0, endMinutes - startMinutes) / DAY_MINUTES) * 100}%`,
    minHeight: `min(var(--week-schedule-min-block-height, 0px), ${100 - top}%)`,
  };
}

function Timeline({
  gridId,
  gridRef,
  height,
  hourHeight,
  children,
}: {
  gridId: string;
  gridRef: React.MutableRefObject<HTMLDivElement | null>;
  height: number;
  hourHeight: number;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: gridId });
  return (
    <div
      ref={(node) => {
        gridRef.current = node;
        setNodeRef(node);
      }}
      data-schedule-grid=""
      data-schedule-over={isOver || undefined}
      className={styles.timeline}
      style={{
        height,
        backgroundImage: `var(--week-schedule-grid-background-image, repeating-linear-gradient(to bottom, transparent 0, transparent ${Math.max(0, hourHeight - 1)}px, var(--week-schedule-grid-line, #004d9b) ${Math.max(0, hourHeight - 1)}px, var(--week-schedule-grid-line, #004d9b) ${hourHeight}px))`,
      }}
    >
      {children}
    </div>
  );
}

function BlockSegment({
  segment,
  height,
  stepMinutes,
  disabled,
  contextName,
  scheduleData,
  blockSlot,
  onChangeBlock,
  onBlockClick,
  hasDropPreview,
  gridRef,
  preventOverlaps,
  resizePreview,
  onResizePreview,
}: {
  segment: ScheduleSegment;
  height: number;
  stepMinutes: number;
  disabled: boolean;
  contextName: string;
  scheduleData: WeekScheduleData;
  blockSlot: ReactNode;
  onChangeBlock?: (change: ScheduleChange) => void;
  onBlockClick?: (block: ScheduleBlock) => void;
  hasDropPreview: boolean;
  gridRef: React.RefObject<HTMLDivElement>;
  preventOverlaps: boolean;
  resizePreview: boolean;
  onResizePreview: (change: ScheduleChange | null) => void;
}) {
  const { block } = segment;
  const blockLabel = block.label?.trim() || block.id;
  const [preview, setPreview] = useState<{
    edge: "start" | "end";
    change: ScheduleChange;
  } | null>(null);
  const isDisabled = disabled || block.editable === false;
  const resize = useRef<{
    pointerId: number;
    y: number;
    day: number | null;
    edge: "start" | "end";
    original: number;
    latest: ScheduleChange;
  } | null>(null);
  const { attributes, listeners, setNodeRef, transform, isDragging } =
    useDraggable({
      id: `block:${block.id}:${segment.date}`,
      data: {
        kind: "block",
        id: block.id,
        offsetMinutes: segment.offsetMinutes,
      },
      disabled: isDisabled,
    });
  const shownStart =
    preview?.edge === "start"
      ? Math.max(
          0,
          segment.startMinutes +
            (dayNumber(preview.change.date) - dayNumber(block.date)) *
              DAY_MINUTES +
            preview.change.startMinutes -
            block.startMinutes,
        )
      : segment.startMinutes;
  const shownEnd =
    preview?.edge === "end"
      ? Math.min(
          DAY_MINUTES,
          segment.endMinutes + preview.change.endMinutes - block.endMinutes,
        )
      : segment.endMinutes;
  const minEnd =
    Math.ceil((block.startMinutes + stepMinutes) / stepMinutes) * stepMinutes;
  const maxStart =
    Math.floor((block.endMinutes - stepMinutes) / stepMinutes) * stepMinutes;

  function emit(change: ScheduleChange) {
    if (
      (change.date !== block.date ||
        change.startMinutes !== block.startMinutes ||
        change.endMinutes !== block.endMinutes) &&
      (!preventOverlaps ||
        !hasScheduleOverlap(change, scheduleData.blocks, block.id))
    ) {
      onChangeBlock?.(change);
    }
  }

  function onResizeKey(
    event: KeyboardEvent<HTMLDivElement>,
    edge: "start" | "end",
  ) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    event.stopPropagation();
    const change = event.key === "ArrowDown" ? stepMinutes : -stepMinutes;
    const value = edge === "start" ? block.startMinutes : block.endMinutes;
    emit(
      resizeBlock(
        block,
        edge,
        Math.round(value / stepMinutes) * stepMinutes + change,
        stepMinutes,
      ),
    );
  }

  function onResizeStart(
    event: PointerEvent<HTMLDivElement>,
    edge: "start" | "end",
  ) {
    if (isDisabled || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const rect = gridRef.current?.getBoundingClientRect();
    resize.current = {
      pointerId: event.pointerId,
      y: event.clientY,
      day:
        rect &&
        rect.width > 0 &&
        event.clientX >= rect.left &&
        event.clientX < rect.right
          ? Math.floor(((event.clientX - rect.left) / rect.width) * 7)
          : null,
      edge,
      original: edge === "start" ? block.startMinutes : block.endMinutes,
      latest: {
        id: block.id,
        date: block.date,
        startMinutes: block.startMinutes,
        endMinutes: block.endMinutes,
      },
    };
    setPreview({ edge, change: resize.current.latest });
  }

  function onResizeMove(event: PointerEvent<HTMLDivElement>) {
    const current = resize.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const rect = gridRef.current?.getBoundingClientRect();
    const day =
      current.day !== null &&
      rect &&
      rect.width > 0 &&
      event.clientX >= rect.left &&
      event.clientX < rect.right
        ? Math.floor(((event.clientX - rect.left) / rect.width) * 7)
        : current.day;
    const dayOffset =
      day !== null && current.day !== null ? day - current.day : 0;
    const steps = Math.round(
      (((event.clientY - current.y) / height) * DAY_MINUTES +
        dayOffset * DAY_MINUTES) /
        stepMinutes,
    );
    current.latest =
      steps === 0
        ? {
            id: block.id,
            date: block.date,
            startMinutes: block.startMinutes,
            endMinutes: block.endMinutes,
          }
        : resizeBlock(
            block,
            current.edge,
            Math.round(current.original / stepMinutes) * stepMinutes +
              steps * stepMinutes,
            stepMinutes,
          );
    const valid =
      !preventOverlaps ||
      !hasScheduleOverlap(current.latest, scheduleData.blocks, block.id);
    setPreview(valid ? { edge: current.edge, change: current.latest } : null);
    onResizePreview(valid ? current.latest : null);
  }

  function onResizeEnd(event: PointerEvent<HTMLDivElement>, cancel: boolean) {
    const current = resize.current;
    if (!current || current.pointerId !== event.pointerId) return;
    resize.current = null;
    setPreview(null);
    onResizePreview(null);
    if (!cancel) emit(current.latest);
  }

  const data = { ...scheduleData, block, segment, isDragging };
  const previewStart =
    preview?.edge === "start"
      ? (dayNumber(preview.change.date) - dayNumber(block.date)) * DAY_MINUTES +
        preview.change.startMinutes
      : block.startMinutes;
  const previewEnd =
    preview?.edge === "end" ? preview.change.endMinutes : block.endMinutes;
  const renderHandle = (edge: "start" | "end") => (
    <div
      role="spinbutton"
      tabIndex={0}
      aria-label={`Resize ${edge} of block ${block.label?.trim() || block.id}`}
      aria-valuemin={edge === "end" ? minEnd : undefined}
      aria-valuemax={edge === "start" ? maxStart : undefined}
      aria-valuenow={edge === "start" ? previewStart : previewEnd}
      aria-valuetext={`${edge === "start" ? previewStart : previewEnd} minutes from ${block.date}'s midnight`}
      className={`${styles.handle} ${edge === "start" ? styles.startHandle : styles.endHandle}`}
      onKeyDown={(event) => onResizeKey(event, edge)}
      onPointerDown={(event) => onResizeStart(event, edge)}
      onPointerMove={onResizeMove}
      onPointerUp={(event) => onResizeEnd(event, false)}
      onPointerCancel={(event) => onResizeEnd(event, true)}
      onLostPointerCapture={(event) => onResizeEnd(event, true)}
    />
  );
  return (
    <div
      ref={setNodeRef}
      className={styles.segment}
      data-schedule-segment=""
      data-dragging={isDragging || undefined}
      data-resizing={preview != null || undefined}
      data-preview-hidden={hasDropPreview || undefined}
      data-resize-preview={resizePreview || undefined}
      style={{
        ...segmentVerticalStyle(shownStart, shownEnd),
        ...segmentHorizontalStyle(segment),
        zIndex: isDragging || preview ? segment.lanes + 1 : segment.lane + 1,
        transform: CSS.Translate.toString(transform),
      }}
    >
      <MemoDataProvider
        name={contextName}
        data={data}
        deps={[scheduleData, block, segment, isDragging]}
      >
        <div
          {...attributes}
          {...listeners}
          onClick={
            onBlockClick && !isDisabled && !isDragging
              ? () => onBlockClick(block)
              : undefined
          }
          onKeyDownCapture={(event) => {
            if (
              onBlockClick &&
              !isDisabled &&
              !isDragging &&
              event.target === event.currentTarget &&
              event.key === "Enter"
            ) {
              event.preventDefault();
              event.stopPropagation();
              if (!event.repeat) onBlockClick(block);
            }
          }}
          aria-label={
            isDisabled
              ? `Block ${blockLabel} (non-editable)`
              : `Move block ${blockLabel}`
          }
          className={styles.block}
          data-disabled={isDisabled || undefined}
          data-read-only={block.editable === false || undefined}
        >
          {blockSlot ?? block.id}
          {block.editable === false && (
            <span className={styles.readOnlyCorners} aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
            </span>
          )}
        </div>
        {segment.offsetMinutes === 0 && !isDisabled && renderHandle("start")}
        {segment.isLast && !isDisabled && renderHandle("end")}
      </MemoDataProvider>
    </div>
  );
}

export function WeekScheduleGrid(props: WeekScheduleGridProps) {
  const normalizedStartDate = normalizeDate(props.startDate);
  return (
    <WeekScheduleGridContent
      {...props}
      startDate={normalizedStartDate ?? undefined}
    />
  );
}

function normalizeDate(value?: string | Date | null): string | null {
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) return null;
    return [
      value.getFullYear(),
      String(value.getMonth() + 1).padStart(2, "0"),
      String(value.getDate()).padStart(2, "0"),
    ].join("-");
  }

  if (typeof value !== "string" || !value) return null;
  try {
    dayNumber(value);
    return value.slice(0, 10);
  } catch {
    return null;
  }
}

function isValidScheduleBlock(value: unknown): value is ScheduleBlock {
  if (!value || typeof value !== "object") return false;
  const block = value as Partial<ScheduleBlock>;
  return (
    typeof block.id === "string" &&
    block.id.trim().length > 0 &&
    (block.label == null || typeof block.label === "string") &&
    normalizeDate(block.date) !== null &&
    Number.isInteger(block.startMinutes) &&
    (block.startMinutes as number) >= 0 &&
    (block.startMinutes as number) < DAY_MINUTES &&
    Number.isInteger(block.endMinutes) &&
    (block.endMinutes as number) > (block.startMinutes as number) &&
    (block.editable == null || typeof block.editable === "boolean") &&
    (block.countsTowardTotal == null ||
      typeof block.countsTowardTotal === "boolean")
  );
}

function WeekScheduleGridContent({
  startDate: inputStartDate,
  blocks: inputBlocks = emptyBlocks,
  dropDurationMinutes = 120,
  stepMinutes = 15,
  slotHeight = 24,
  timeLabelIntervalMinutes = 60,
  timeFormat = "24h",
  disabled = false,
  preventOverlaps = false,
  contextName = "weekSchedule",
  activitiesPosition = "top",
  hours,
  activities,
  dayHeader,
  rotationLabel,
  rotationHeader,
  statusLabel,
  statusHeader,
  timeLabel,
  block,
  dailyTotal,
  totalLabel,
  total,
  onDropActivity,
  onChangeBlock,
  onBlockClick,
  onCalendarClick,
  className,
  style,
}: Omit<WeekScheduleGridProps, "startDate"> & { startDate?: string }) {
  const hasStartDate = !!inputStartDate;
  // A private fallback date keeps the calendar layout renderable while Plasmic
  // data is loading. It is never exposed as the schedule's actual start date.
  const calculationStartDate = inputStartDate ?? "1970-01-05";
  const startDate = inputStartDate ?? "";
  const blocks = useMemo(() => {
    const source = Array.isArray(inputBlocks) ? inputBlocks : emptyBlocks;
    const seenIds = new Set<string>();
    return source.flatMap((item) => {
      if (!isValidScheduleBlock(item)) {
        console.warn(
          "[WeekScheduleGrid] Skipping invalid schedule block",
          item,
        );
        return [];
      }
      if (seenIds.has(item.id)) {
        console.warn(
          `[WeekScheduleGrid] Skipping duplicate schedule block id: ${item.id}`,
        );
        return [];
      }
      seenIds.add(item.id);
      return [
        {
          ...item,
          date: normalizeDate(item.date)!,
          label: item.label ?? undefined,
          editable: item.editable ?? undefined,
          countsTowardTotal: item.countsTowardTotal ?? undefined,
        },
      ];
    });
  }, [inputBlocks]);
  validateSchedule(calculationStartDate, blocks, stepMinutes);
  if (!Number.isInteger(dropDurationMinutes) || dropDurationMinutes <= 0) {
    throw new Error("dropDurationMinutes must be a positive whole number");
  }
  if (!Number.isFinite(slotHeight) || slotHeight <= 0)
    throw new Error("slotHeight must be positive");
  if (
    !Number.isInteger(timeLabelIntervalMinutes) ||
    timeLabelIntervalMinutes <= 0 ||
    timeLabelIntervalMinutes > DAY_MINUTES
  ) {
    throw new Error(
      "timeLabelIntervalMinutes must be a whole number between 1 and 1440",
    );
  }
  if (timeFormat !== "12h" && timeFormat !== "24h")
    throw new Error('timeFormat must be "12h" or "24h"');
  const canvas = !!usePlasmicCanvasContext();
  const isDisabled = disabled || canvas;
  const firstDay = dayNumber(calculationStartDate);
  const segments = useMemo(
    () => (hasStartDate ? makeSegments(calculationStartDate, blocks) : []),
    [hasStartDate, calculationStartDate, blocks],
  );
  const dailyTotals = useMemo(() => getDailyTotals(segments), [segments]);
  const dates = useMemo(
    () =>
      hasStartDate
        ? Array.from({ length: 7 }, (_, index) => formatDay(firstDay + index))
        : Array<string>(7).fill(""),
    [hasStartDate, firstDay],
  );
  const scheduleData = useMemo<WeekScheduleData>(
    () => ({
      startDate,
      dates,
      blocks,
      dailyTotals,
      weekTotalMinutes: dailyTotals.reduce((sum, minutes) => sum + minutes, 0),
      disabled: isDisabled,
    }),
    [startDate, dates, blocks, dailyTotals, isDisabled],
  );
  const gridRef = useRef<HTMLDivElement | null>(null);
  const pointerCoordinatesRef = useRef<{
    x: number;
    y: number;
    grabY: number;
  } | null>(null);
  const collisionDetection: CollisionDetection = (args) => {
    pointerCoordinatesRef.current = args.pointerCoordinates
      ? {
          ...args.pointerCoordinates,
          // Remeasuring the active rectangle must not change the original grab offset.
          grabY:
            pointerCoordinatesRef.current?.grabY ??
            args.pointerCoordinates.y - args.collisionRect.top,
        }
      : null;
    return args.pointerCoordinates ? pointerWithin(args) : closestCenter(args);
  };
  const gridId = useId();
  const height = (DAY_MINUTES / stepMinutes) * slotHeight;
  const [dropPreview, setDropPreview] = useState<{
    block: ScheduleBlock;
    replacingId: string;
  } | null>(null);
  const [resizePreview, setResizePreview] = useState<ScheduleChange | null>(
    null,
  );
  const resizePreviewSegments = useMemo(() => {
    if (!hasStartDate || !resizePreview) return [];
    const current = blocks.find((item) => item.id === resizePreview.id);
    if (!current) return [];
    const changed = { ...current, ...resizePreview };
    return makeSegments(
      startDate,
      blocks.map((item) => (item.id === changed.id ? changed : item)),
    ).filter((segment) => segment.block === changed);
  }, [hasStartDate, resizePreview, blocks, startDate]);
  const previewSegments = useMemo(() => {
    if (!hasStartDate || !dropPreview) return [];

    const previewBlocks = blocks.map((item) =>
      item.id === dropPreview.replacingId ? dropPreview.block : item,
    );

    return makeSegments(startDate, previewBlocks).filter(
      (item) => item.block === dropPreview.block,
    );
  }, [hasStartDate, blocks, dropPreview, startDate]);
  const hasDropPreview = previewSegments.length > 0;
  const settings = useMemo(() => ({ disabled: isDisabled }), [isDisabled]);

  const keyboardCoordinates: KeyboardCoordinateGetter = (
    event,
    { currentCoordinates, context },
  ) => {
    const rect = gridRef.current?.getBoundingClientRect();
    const activeRect = context.active?.rect.current.initial;
    if (
      !rect ||
      !activeRect ||
      !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.code)
    )
      return;
    event.preventDefault();
    let x = currentCoordinates.x + activeRect.width / 2;
    let y = currentCoordinates.y + activeRect.height / 2;
    if (x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom) {
      x = rect.left + rect.width / 14;
      y = rect.top + slotHeight / 2;
    } else {
      if (event.code === "ArrowLeft") x -= rect.width / 7;
      if (event.code === "ArrowRight") x += rect.width / 7;
      if (event.code === "ArrowUp") y -= slotHeight;
      if (event.code === "ArrowDown") y += slotHeight;
      x = Math.max(rect.left + 1, Math.min(rect.right - 1, x));
      y = Math.max(rect.top + 1, Math.min(rect.bottom - 1, y));
    }
    return { x: x - activeRect.width / 2, y: y - activeRect.height / 2 };
  };
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: keyboardCoordinates }),
  );

  function getDragPlacement(event: DragMoveEvent) {
    if (!hasStartDate) return;
    const rect = gridRef.current?.getBoundingClientRect();
    const initial = event.active.rect.current.initial;
    if (!event.over || !rect || !initial || rect.width <= 0 || rect.height <= 0)
      return;
    const isPointerDrag = isPointerEvent(event.activatorEvent);
    const pointer = isPointerDrag ? pointerCoordinatesRef.current : null;
    const translated = event.active.rect.current.translated;
    // Delta includes scrolling; placement and the grid rect must both use viewport coordinates.
    const coordinates = isPointerDrag
      ? pointer
      : translated && {
          x: translated.left + translated.width / 2,
          y: translated.top + translated.height / 2,
        };
    if (!coordinates) return;
    const { x, y } = coordinates;
    const grabY = pointer ? pointer.grabY : initial.height / 2;
    if (x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom)
      return;
    const day = firstDay + Math.floor(((x - rect.left) / rect.width) * 7);
    const payload = event.active.data.current;
    const targetY =
      payload?.kind === "activity" && pointer
        ? Math.max(rect.top, y - grabY)
        : y;
    const minute =
      Math.floor(
        (((targetY - rect.top) / rect.height) * DAY_MINUTES) / stepMinutes +
          1e-7,
      ) * stepMinutes;
    if (
      payload?.kind === "activity" &&
      typeof payload.activityTypeId === "string"
    ) {
      return {
        kind: "activity" as const,
        change: {
          activityTypeId: payload.activityTypeId,
          date: formatDay(day),
          startMinutes: minute,
          endMinutes: minute + dropDurationMinutes,
        },
      };
    } else if (
      payload?.kind === "block" &&
      typeof payload.id === "string" &&
      typeof payload.offsetMinutes === "number"
    ) {
      const current = blocks.find((item) => item.id === payload.id);
      if (!current || current.editable === false) return;
      const pointerOffset = Math.max(
        0,
        Math.floor(((grabY / rect.height) * DAY_MINUTES) / stepMinutes + 1e-7) *
          stepMinutes,
      );
      const change = moveBlock(
        current,
        day,
        minute,
        payload.offsetMinutes + pointerOffset,
        stepMinutes,
      );
      return { kind: "block" as const, change, block: current };
    }
  }

  function handleDragMove(event: DragMoveEvent) {
    const placement = getDragPlacement(event);
    if (
      placement?.kind !== "block" ||
      (preventOverlaps &&
        hasScheduleOverlap(placement.change, blocks, placement.change.id))
    ) {
      setDropPreview(null);
    } else {
      setDropPreview({
        block: { ...placement.block, ...placement.change },
        replacingId: placement.change.id,
      });
    }
  }

  function handleDragEnd(event: DragEndEvent) {
    const placement = getDragPlacement(event);
    pointerCoordinatesRef.current = null;
    setDropPreview(null);
    if (
      placement?.kind === "activity" &&
      (!preventOverlaps || !hasScheduleOverlap(placement.change, blocks))
    ) {
      onDropActivity?.(placement.change);
    } else if (
      placement?.kind === "block" &&
      (!preventOverlaps ||
        !hasScheduleOverlap(placement.change, blocks, placement.change.id))
    ) {
      const current = blocks.find((item) => item.id === placement.change.id);
      if (
        current &&
        (placement.change.date !== current.date ||
          placement.change.startMinutes !== current.startMinutes)
      ) {
        onChangeBlock?.(placement.change);
      }
    }
  }

  const headerRow = (
    slot: ReactNode,
    fallback: (date: string) => ReactNode,
    label?: ReactNode,
  ) => (
    <div className={styles.headerRow}>
      <div className={styles.headerLabel}>{label}</div>
      {dates.map((date, index) => {
        return (
          <MemoDataProvider
            key={`${date || "empty"}-${index}`}
            name={contextName}
            data={{ ...scheduleData, date, dayIndex: index }}
            deps={[scheduleData, date, index]}
          >
            <div className={styles.headerCell}>{slot ?? fallback(date)}</div>
          </MemoDataProvider>
        );
      })}
    </div>
  );

  return (
    <DndContext
      id={gridId}
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragMove={handleDragMove}
      onDragOver={handleDragMove}
      onDragCancel={() => {
        pointerCoordinatesRef.current = null;
        setDropPreview(null);
      }}
      onDragEnd={handleDragEnd}
    >
      <WeekScheduleDragContext.Provider value={settings}>
        <MemoDataProvider
          name={contextName}
          data={scheduleData}
          deps={[scheduleData]}
        >
          <div
            className={[styles.root, className].join(" ")}
            data-activities-position={activitiesPosition}
            style={style}
          >
            <div className={styles.sidebar}>
              {hours}
              {activities}
            </div>
            <div
              className={styles.calendar}
              onClick={(event) => {
                if (
                  !disabled &&
                  event.target instanceof Element &&
                  !event.target.closest("[data-schedule-segment]")
                ) {
                  onCalendarClick?.();
                }
              }}
            >
              <div className={styles.headers}>
                {headerRow(dayHeader, (date) => date)}
                {rotationHeader != null &&
                  headerRow(
                    rotationHeader,
                    () => null,
                    rotationLabel ?? "Rotation",
                  )}
                {statusHeader != null &&
                  headerRow(statusHeader, () => null, statusLabel ?? "Status")}
              </div>
              <div className={styles.body}>
                <div className={styles.timeColumn} style={{ height }}>
                  {Array.from(
                    {
                      length:
                        Math.ceil(DAY_MINUTES / timeLabelIntervalMinutes) - 1,
                    },
                    (_, index) => {
                      const minutes = (index + 1) * timeLabelIntervalMinutes;
                      const formattedTime = formatTimeLabel(
                        minutes,
                        timeFormat,
                      );
                      const label = (
                        <div
                          key={minutes}
                          className={styles.timeLabel}
                          style={{
                            top: `${(minutes / DAY_MINUTES) * 100}%`,
                          }}
                        >
                          {timeLabel ?? formattedTime}
                        </div>
                      );
                      return timeLabel == null ? (
                        label
                      ) : (
                        <MemoDataProvider
                          key={minutes}
                          name={contextName}
                          data={{
                            ...scheduleData,
                            timeMinutes: minutes,
                            formattedTime,
                          }}
                          deps={[scheduleData, minutes, formattedTime]}
                        >
                          {label}
                        </MemoDataProvider>
                      );
                    },
                  )}
                </div>
                <div className={styles.timelineContainer}>
                  <Timeline
                    gridId={`grid:${gridId}`}
                    gridRef={gridRef}
                    height={height}
                    hourHeight={(slotHeight * 60) / stepMinutes}
                  >
                    {Array.from({ length: 7 }, (_, day) => (
                      <div
                        key={day}
                        className={styles.dayColumn}
                        style={{
                          left: `${(day / 7) * 100}%`,
                        }}
                      />
                    ))}
                    {segments.map((segment) => (
                      <BlockSegment
                        key={`${segment.block.id}:${segment.date}`}
                        segment={segment}
                        height={height}
                        stepMinutes={stepMinutes}
                        disabled={isDisabled}
                        contextName={contextName}
                        scheduleData={scheduleData}
                        blockSlot={block}
                        onChangeBlock={onChangeBlock}
                        onBlockClick={onBlockClick}
                        gridRef={gridRef}
                        preventOverlaps={preventOverlaps}
                        resizePreview={resizePreview?.id === segment.block.id}
                        onResizePreview={setResizePreview}
                        hasDropPreview={
                          hasDropPreview &&
                          dropPreview?.replacingId === segment.block.id
                        }
                      />
                    ))}
                    {[...previewSegments, ...resizePreviewSegments].map(
                      (segment) => (
                        <div
                          key={segment.date}
                          className={styles.dropPreview}
                          data-schedule-preview=""
                          data-date={segment.date}
                          data-start-minutes={segment.startMinutes}
                          data-end-minutes={segment.endMinutes}
                          aria-hidden="true"
                          style={{
                            ...segmentHorizontalStyle(segment),
                            ...segmentVerticalStyle(
                              segment.startMinutes,
                              segment.endMinutes,
                            ),
                            zIndex: segments.length + 2,
                          }}
                        >
                          <MemoDataProvider
                            name={contextName}
                            data={{
                              ...scheduleData,
                              block: segment.block,
                              segment,
                              isDragging: !resizePreview,
                            }}
                            deps={[scheduleData, segment]}
                          >
                            <div className={styles.block}>
                              {block ?? segment.block.id}
                            </div>
                          </MemoDataProvider>
                        </div>
                      ),
                    )}
                  </Timeline>
                </div>
              </div>
              <div
                aria-label="Daily totals"
                role="group"
                className={styles.totalRow}
              >
                <div className={styles.totalLabel}>{totalLabel ?? "Total"}</div>
                {dailyTotals.map((minutes, index) => {
                  const date = dates[index];
                  return (
                    <MemoDataProvider
                      key={`${date || "empty"}-${index}`}
                      name={contextName}
                      data={{
                        ...scheduleData,
                        date,
                        dayIndex: index,
                        totalMinutes: minutes,
                      }}
                      deps={[scheduleData, date, index, minutes]}
                    >
                      <div
                        className={styles.totalCell}
                        role="group"
                        aria-label={
                          date
                            ? `${date} total`
                            : `Day ${index + 1} total (date unavailable)`
                        }
                      >
                        {dailyTotal ?? formatDuration(minutes)}
                      </div>
                    </MemoDataProvider>
                  );
                })}
              </div>
              {total}
            </div>
          </div>
        </MemoDataProvider>
      </WeekScheduleDragContext.Provider>
    </DndContext>
  );
}

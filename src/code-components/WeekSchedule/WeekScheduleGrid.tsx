import {
  closestCenter,
  CollisionDetection,
  DndContext,
  DragEndEvent,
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
  startDate: string;
  blocks?: ScheduleBlock[];
  stepMinutes?: number;
  slotHeight?: number;
  timeLabelIntervalMinutes?: number;
  timeFormat?: "12h" | "24h";
  disabled?: boolean;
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

const collisionDetection: CollisionDetection = (args) =>
  args.pointerCoordinates ? pointerWithin(args) : closestCenter(args);

function isPointerEvent(event: Event): event is globalThis.PointerEvent {
  return "clientX" in event && "clientY" in event;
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
}: {
  segment: ScheduleSegment;
  height: number;
  stepMinutes: number;
  disabled: boolean;
  contextName: string;
  scheduleData: WeekScheduleData;
  blockSlot: ReactNode;
  onChangeBlock?: (change: ScheduleChange) => void;
}) {
  const { block } = segment;
  const [preview, setPreview] = useState<{
    edge: "start" | "end";
    change: ScheduleChange;
  } | null>(null);
  const isDisabled = disabled || block.editable === false;
  const resize = useRef<{
    pointerId: number;
    y: number;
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
      change.date !== block.date ||
      change.startMinutes !== block.startMinutes ||
      change.endMinutes !== block.endMinutes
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
    resize.current = {
      pointerId: event.pointerId,
      y: event.clientY,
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
    const steps = Math.round(
      (((event.clientY - current.y) / height) * DAY_MINUTES) / stepMinutes,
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
    setPreview({ edge: current.edge, change: current.latest });
  }

  function onResizeEnd(event: PointerEvent<HTMLDivElement>, cancel: boolean) {
    const current = resize.current;
    if (!current || current.pointerId !== event.pointerId) return;
    resize.current = null;
    setPreview(null);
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
      aria-label={`Resize ${edge} of block ${block.id}`}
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
      data-dragging={isDragging || undefined}
      data-resizing={preview != null || undefined}
      style={{
        top: `${(Math.min(DAY_MINUTES, shownStart) / DAY_MINUTES) * 100}%`,
        height: `${(Math.max(0, shownEnd - shownStart) / DAY_MINUTES) * 100}%`,
        left: `${((segment.dayIndex + segment.lane / segment.lanes) / 7) * 100}%`,
        width: `${(1 / segment.lanes / 7) * 100}%`,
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
          aria-label={
            isDisabled
              ? `Block ${block.id} (non-editable)`
              : `Move block ${block.id}`
          }
          className={styles.block}
          data-disabled={isDisabled || undefined}
        >
          {blockSlot ?? block.id}
        </div>
        {segment.offsetMinutes === 0 && !isDisabled && renderHandle("start")}
        {segment.isLast && !isDisabled && renderHandle("end")}
      </MemoDataProvider>
    </div>
  );
}

export function WeekScheduleGrid({
  startDate,
  blocks = emptyBlocks,
  stepMinutes = 15,
  slotHeight = 24,
  timeLabelIntervalMinutes = 60,
  timeFormat = "24h",
  disabled = false,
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
  className,
  style,
}: WeekScheduleGridProps) {
  validateSchedule(startDate, blocks, stepMinutes);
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
  const firstDay = dayNumber(startDate);
  const segments = useMemo(
    () => makeSegments(startDate, blocks),
    [startDate, blocks],
  );
  const dailyTotals = useMemo(() => getDailyTotals(segments), [segments]);
  const dates = useMemo(
    () => Array.from({ length: 7 }, (_, index) => formatDay(firstDay + index)),
    [firstDay],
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
  const gridId = useId();
  const height = (DAY_MINUTES / stepMinutes) * slotHeight;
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

  function handleDragEnd(event: DragEndEvent) {
    const rect = gridRef.current?.getBoundingClientRect();
    const initial = event.active.rect.current.initial;
    if (!event.over || !rect || !initial || rect.width <= 0 || rect.height <= 0)
      return;
    const pointer = isPointerEvent(event.activatorEvent)
      ? event.activatorEvent
      : null;
    const x =
      (pointer ? pointer.clientX : initial.left + initial.width / 2) +
      event.delta.x;
    const y =
      (pointer ? pointer.clientY : initial.top + initial.height / 2) +
      event.delta.y;
    if (x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom)
      return;
    const day = firstDay + Math.floor(((x - rect.left) / rect.width) * 7);
    const minute =
      Math.floor(
        (((y - rect.top) / rect.height) * DAY_MINUTES) / stepMinutes + 1e-7,
      ) * stepMinutes;
    const payload = event.active.data.current;
    if (
      payload?.kind === "activity" &&
      typeof payload.activityTypeId === "string"
    ) {
      onDropActivity?.({
        activityTypeId: payload.activityTypeId,
        date: formatDay(day),
        startMinutes: minute,
        endMinutes: minute + 120,
      });
    } else if (
      payload?.kind === "block" &&
      typeof payload.id === "string" &&
      typeof payload.offsetMinutes === "number"
    ) {
      const current = blocks.find((item) => item.id === payload.id);
      if (!current || current.editable === false) return;
      const grabY = pointer
        ? pointer.clientY - initial.top
        : initial.height / 2;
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
      if (
        change.date !== current.date ||
        change.startMinutes !== current.startMinutes
      )
        onChangeBlock?.(change);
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
            key={date}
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
            <div className={styles.calendar}>
              {headerRow(dayHeader, (date) => date)}
              {rotationHeader != null &&
                headerRow(
                  rotationHeader,
                  () => null,
                  rotationLabel ?? "Rotation",
                )}
              {statusHeader != null &&
                headerRow(statusHeader, () => null, statusLabel ?? "Status")}
              <div className={styles.body}>
                <div className={styles.timeColumn} style={{ height }}>
                  {Array.from(
                    {
                      length: Math.ceil(DAY_MINUTES / timeLabelIntervalMinutes),
                    },
                    (_, index) => {
                      const minutes = index * timeLabelIntervalMinutes;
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
                      />
                    ))}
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
                      key={date}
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
                        aria-label={`${date} total`}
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

import { DragOverlay, useDraggable } from "@dnd-kit/core";
import { CSSProperties, createContext, ReactNode, useContext } from "react";
import { createPortal } from "react-dom";
import { MemoDataProvider } from "../MemoDataProvider/MemoDataProvider";
import styles from "./WeekScheduleGrid.module.css";

export const WeekScheduleDragContext = createContext<{
  disabled: boolean;
} | null>(null);

export interface DraggableActivityProps {
  activityTypeId: string;
  disabled?: boolean;
  contextName?: string;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}

export function DraggableActivity({
  activityTypeId,
  disabled = false,
  contextName = "draggableActivity",
  className,
  style,
  children,
}: DraggableActivityProps) {
  const schedule = useContext(WeekScheduleDragContext);
  const isDisabled = disabled || !schedule || schedule.disabled;
  const { attributes, listeners, setNodeRef, node, isDragging } = useDraggable({
    id: `activity:${activityTypeId}`,
    data: { kind: "activity", activityTypeId },
    disabled: isDisabled,
  });

  const sourceStyle =
    isDragging && node.current ? getComputedStyle(node.current) : undefined;
  const content = (
    <MemoDataProvider
      name={contextName}
      data={{ activityTypeId, isDragging, disabled: isDisabled }}
      deps={[activityTypeId, isDragging, isDisabled]}
    >
      {children}
    </MemoDataProvider>
  );

  return (
    <>
      <div
        ref={setNodeRef}
        className={[styles.activity, className].join(" ")}
        data-dragging={isDragging || undefined}
        {...attributes}
        {...listeners}
        style={{
          ...style,
          cursor: isDisabled ? style?.cursor : "grab",
          touchAction: "none",
        }}
      >
        {content}
      </div>
      {isDragging &&
        createPortal(
          <DragOverlay dropAnimation={null}>
            <div
              className={[
                styles.activity,
                styles.activityOverlay,
                className,
              ].join(" ")}
              data-activity-overlay=""
              aria-hidden="true"
              style={{
                ...style,
                font: sourceStyle?.font,
                color: sourceStyle?.color,
                backgroundColor: sourceStyle?.backgroundColor,
              }}
            >
              {content}
            </div>
          </DragOverlay>,
          document.body,
        )}
    </>
  );
}

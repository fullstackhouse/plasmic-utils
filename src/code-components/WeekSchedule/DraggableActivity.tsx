import { useDraggable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { CSSProperties, createContext, ReactNode, useContext } from "react";
import { MemoDataProvider } from "../MemoDataProvider/MemoDataProvider";
import styles from "./WeekScheduleGrid.module.css";

export const WeekScheduleDragContext = createContext<{
  disabled: boolean;
  hasDropPreview: boolean;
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
  const { attributes, listeners, setNodeRef, transform, isDragging } =
    useDraggable({
      id: `activity:${activityTypeId}`,
      data: { kind: "activity", activityTypeId },
      disabled: isDisabled,
    });

  return (
    <div
      ref={setNodeRef}
      className={[styles.activity, className].join(" ")}
      data-dragging={isDragging || undefined}
      data-preview-hidden={
        (isDragging && schedule?.hasDropPreview) || undefined
      }
      {...attributes}
      {...listeners}
      style={{
        ...style,
        transform: CSS.Translate.toString(transform),
        opacity: isDragging ? 0.6 : style?.opacity,
        cursor: isDisabled ? style?.cursor : "grab",
        touchAction: "none",
      }}
    >
      <MemoDataProvider
        name={contextName}
        data={{ activityTypeId, isDragging, disabled: isDisabled }}
        deps={[activityTypeId, isDragging, isDisabled]}
      >
        {children}
      </MemoDataProvider>
    </div>
  );
}

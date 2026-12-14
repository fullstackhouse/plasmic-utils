import type { PlasmicLoader } from "../../plasmic";
import { DraggableActivity } from "./DraggableActivity";

export function registerDraggableActivity(
  plasmic: PlasmicLoader,
  modulePath = "@myevaluations/myevals-plasmic-utils/dist",
) {
  plasmic.registerComponent(DraggableActivity, {
    name: "DraggableActivity",
    description:
      "An activity palette chip. Place inside the Activities slot of a WeekScheduleGrid; dropping it does not remove it from the palette.",
    importPath: modulePath + "/code-components/WeekSchedule/DraggableActivity",
    props: {
      activityTypeId: {
        type: "string",
        description: "Unique activity type identifier.",
      },
      disabled: { type: "boolean", defaultValue: false },
      contextName: {
        type: "string",
        defaultValue: "draggableActivity",
        advanced: true,
      },
      className: { type: "class" },
      style: { type: "object", advanced: true },
      children: "slot",
    },
    providesData: true,
  });
}

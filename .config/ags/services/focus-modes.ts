import { createState } from "ags";
import GLib from "gi://GLib";
import { focusedWorkspace, setGlobalSetting } from "../variables";
import { readJSONFile, writeJSONFile } from "../utils/json";

export type FocusModeId = "work" | "gaming" | "chill";

export interface FocusMode {
  id: FocusModeId;
  name: string;
  description: string;
  doNotDisturb: boolean;
  workspaces: number[];
}

const focusModesPath = `${GLib.get_home_dir()}/.config/ags/cache/focus-modes.json`;

const defaultModes: FocusMode[] = [
  {
    id: "work",
    name: "Work",
    description: "Keep notifications quiet while you focus.",
    doNotDisturb: true,
    workspaces: [],
  },
  {
    id: "gaming",
    name: "Gaming",
    description: "Avoid interruptions during a game.",
    doNotDisturb: true,
    workspaces: [],
  },
  {
    id: "chill",
    name: "Chill",
    description: "A relaxed desktop with notifications available.",
    doNotDisturb: false,
    workspaces: [],
  },
];

function loadFocusModes(): FocusMode[] {
  const saved = readJSONFile<unknown>(focusModesPath, []);
  if (!Array.isArray(saved)) return defaultModes;

  return defaultModes.map((defaults) => {
    const stored = saved.find(
      (mode): mode is Record<string, unknown> =>
        typeof mode === "object" &&
        mode !== null &&
        "id" in mode &&
        mode.id === defaults.id,
    );
    if (!stored) return defaults;

    return {
      ...defaults,
      doNotDisturb:
        typeof stored.doNotDisturb === "boolean"
          ? stored.doNotDisturb
          : defaults.doNotDisturb,
      workspaces: Array.isArray(stored.workspaces)
        ? Array.from(
            new Set(
              stored.workspaces.filter(
                (workspace): workspace is number =>
                  typeof workspace === "number" &&
                  Number.isInteger(workspace) &&
                  workspace >= 1 &&
                  workspace <= 100,
              ),
            ),
          )
        : defaults.workspaces,
    };
  });
}

const [focusModes, setFocusModesState] =
  createState<FocusMode[]>(loadFocusModes());
const [activeFocusMode, setActiveFocusMode] =
  createState<FocusModeId | null>(null);

function persistModes(modes: FocusMode[]) {
  setFocusModesState(modes);
  writeJSONFile(focusModesPath, modes);
}

export function updateFocusMode(
  id: FocusModeId,
  updates: Partial<Pick<FocusMode, "doNotDisturb" | "workspaces">>,
) {
  const modes = focusModes.peek();
  const mode = modes.find((candidate) => candidate.id === id);
  if (!mode) throw new Error(`Unknown focus mode: ${id}`);

  const nextWorkspaces = updates.workspaces ?? mode.workspaces;
  if (
    nextWorkspaces.some(
      (workspace) =>
        !Number.isInteger(workspace) || workspace < 1 || workspace > 100,
    )
  ) {
    throw new Error("Workspace numbers must be between 1 and 100.");
  }
  if (new Set(nextWorkspaces).size !== nextWorkspaces.length) {
    throw new Error("A workspace can only appear once in a mode.");
  }

  const conflict = modes.find(
    (candidate) =>
      candidate.id !== id &&
      candidate.workspaces.some((workspace) =>
        nextWorkspaces.includes(workspace),
      ),
  );
  if (conflict) {
    throw new Error(
      `Workspace ${nextWorkspaces.find((workspace) =>
        conflict.workspaces.includes(workspace),
      )} is already assigned to ${conflict.name}.`,
    );
  }

  const nextModes = modes.map((candidate) =>
    candidate.id === id
      ? {
          ...candidate,
          ...updates,
          workspaces: [...nextWorkspaces],
        }
      : candidate,
  );
  persistModes(nextModes);
  activateWorkspaceMode();

  const updatedMode = nextModes.find((candidate) => candidate.id === id)!;
  if (activeFocusMode.peek() === id) {
    setGlobalSetting("notifications.dnd", updatedMode.doNotDisturb);
  }
}

export function activateFocusMode(id: FocusModeId) {
  const mode = focusModes.peek().find((candidate) => candidate.id === id);
  if (!mode) throw new Error(`Unknown focus mode: ${id}`);
  setActiveFocusMode(id);
  setGlobalSetting("notifications.dnd", mode.doNotDisturb);
}

function activateWorkspaceMode() {
  const workspaceId = focusedWorkspace()?.id;
  if (!workspaceId || workspaceId < 1) return;

  const mode = focusModes
    .peek()
    .find((candidate) => candidate.workspaces.includes(workspaceId));
  if (mode && activeFocusMode.peek() !== mode.id) {
    activateFocusMode(mode.id);
  }
}

focusedWorkspace.subscribe(activateWorkspaceMode);
activateWorkspaceMode();

export { activeFocusMode, focusModes };

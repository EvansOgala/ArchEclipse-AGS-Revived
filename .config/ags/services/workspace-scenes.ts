import { createState } from "ags";
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import Hyprland from "gi://AstalHyprland";
import { execAsync } from "ags/process";
import { readJSONFile, writeJSONFile } from "../utils/json";

export interface WorkspaceSceneCommand {
  workspace: number;
  command: string;
  windowClass?: string;
}

export interface WorkspaceSceneWindow {
  address: string;
  pid: number;
  class: string;
  title: string;
  workspace: number;
}

export interface WorkspaceSceneWallpaper {
  monitor: string;
  workspaces: string[];
}

export interface WorkspaceScene {
  id: string;
  name: string;
  createdAt: string;
  focusedWorkspace: number;
  windows: WorkspaceSceneWindow[];
  wallpapers: WorkspaceSceneWallpaper[];
  commands: WorkspaceSceneCommand[];
}

export interface WorkspaceSceneRestoreResult {
  movedWindows: number;
  missingWindows: number;
  launchedCommands: number;
  skippedCommands: number;
  restoredWallpapers: number;
  missingWallpapers: number;
  errors: string[];
}

const hyprland = Hyprland.get_default();
const scenesPath = `${GLib.get_home_dir()}/.config/ags/cache/workspace-scenes.json`;
const wallpaperReader = `${GLib.get_home_dir()}/.config/ags/scripts/get-wallpapers.sh`;
const wallpaperSetter = `${GLib.get_home_dir()}/.config/hypr/wallpaper-daemon/set-wallpaper.sh`;
const [workspaceScenes, setWorkspaceScenesState] =
  createState<WorkspaceScene[]>(readJSONFile<WorkspaceScene[]>(scenesPath, []));

function persistScenes(scenes: WorkspaceScene[]) {
  setWorkspaceScenesState(scenes);
  writeJSONFile(scenesPath, scenes);
}

export async function createWorkspaceScene(name: string): Promise<void> {
  const normalizedName = name.trim();
  if (!normalizedName) throw new Error("Enter a name for this scene.");
  if (
    workspaceScenes.peek().some((scene) => {
      return scene.name.toLowerCase() === normalizedName.toLowerCase();
    })
  ) {
    throw new Error("A scene with that name already exists.");
  }

  const wallpapers = await Promise.all(
    hyprland.get_monitors().map(async (monitor) => {
      const output = await execAsync([
        "bash",
        wallpaperReader,
        "--current",
        monitor.name,
      ]);
      const paths: unknown = JSON.parse(output);
      if (
        !Array.isArray(paths) ||
        !paths.every((path) => typeof path === "string")
      ) {
        throw new Error(
          `Could not read wallpapers for monitor ${monitor.name}.`,
        );
      }
      return { monitor: monitor.name, workspaces: paths };
    }),
  );

  const windows = hyprland.clients.flatMap((client) => {
    const workspace = client.workspace;
    if (
      !client.mapped ||
      client.pid <= 0 ||
      !client.address ||
      !client.class ||
      !workspace ||
      workspace.id <= 0
    ) {
      return [];
    }

    return [
      {
        address: client.address,
        pid: client.pid,
        class: client.class,
        title: client.title ?? "",
        workspace: workspace.id,
      },
    ];
  });

  const focusedWorkspace = hyprland.focusedWorkspace?.id;
  const scene: WorkspaceScene = {
    id: GLib.uuid_string_random(),
    name: normalizedName,
    createdAt: new Date().toISOString(),
    focusedWorkspace:
      focusedWorkspace && focusedWorkspace > 0 ? focusedWorkspace : 1,
    windows,
    wallpapers,
    commands: [],
  };

  persistScenes([...workspaceScenes.peek(), scene]);
}

export function deleteWorkspaceScene(sceneId: string): void {
  persistScenes(workspaceScenes.peek().filter((scene) => scene.id !== sceneId));
}

export function addWorkspaceSceneCommand(
  sceneId: string,
  workspace: number,
  command: string,
  windowClass = "",
): void {
  const normalizedCommand = command.trim();
  const normalizedClass = windowClass.trim();
  if (!Number.isInteger(workspace) || workspace < 1 || workspace > 100) {
    throw new Error("Workspace must be a number from 1 to 100.");
  }
  if (!normalizedCommand) throw new Error("Enter an application command.");
  if (normalizedCommand.length > 500) {
    throw new Error("Commands must be 500 characters or fewer.");
  }
  if (normalizedClass.length > 128) {
    throw new Error("Window classes must be 128 characters or fewer.");
  }

  persistScenes(
    workspaceScenes.peek().map((scene) =>
      scene.id === sceneId
        ? {
            ...scene,
            commands: [
              ...scene.commands,
              {
                workspace,
                command: normalizedCommand,
                ...(normalizedClass ? { windowClass: normalizedClass } : {}),
              },
            ],
          }
        : scene,
    ),
  );
}

export function removeWorkspaceSceneCommand(
  sceneId: string,
  commandIndex: number,
): void {
  persistScenes(
    workspaceScenes.peek().map((scene) =>
      scene.id === sceneId
        ? {
            ...scene,
            commands: scene.commands.filter(
              (_, index) => index !== commandIndex,
            ),
          }
        : scene,
    ),
  );
}

export async function restoreWorkspaceScene(
  scene: WorkspaceScene,
): Promise<WorkspaceSceneRestoreResult> {
  const result: WorkspaceSceneRestoreResult = {
    movedWindows: 0,
    missingWindows: 0,
    launchedCommands: 0,
    skippedCommands: 0,
    restoredWallpapers: 0,
    missingWallpapers: 0,
    errors: [],
  };

  for (const savedWindow of scene.windows) {
    const client = hyprland.clients.find(
      (candidate) =>
        candidate.address === savedWindow.address &&
        candidate.pid === savedWindow.pid &&
        candidate.class === savedWindow.class,
    );
    if (!client) {
      result.missingWindows++;
      continue;
    }

    try {
      hyprland.dispatch(
        `hl.dsp.window.move({ workspace = ${savedWindow.workspace}, window = "pid:${savedWindow.pid}" })`,
        "",
      );
      result.movedWindows++;
    } catch (error) {
      result.errors.push(
        `Moving ${savedWindow.title || savedWindow.class}: ${String(error)}`,
      );
    }
  }

  for (const wallpaperSet of scene.wallpapers) {
    for (const [index, path] of wallpaperSet.workspaces.entries()) {
      if (!path) continue;
      if (!Gio.File.new_for_path(path).query_exists(null)) {
        result.missingWallpapers++;
        continue;
      }

      try {
        await execAsync([
          wallpaperSetter,
          String(index + 1),
          wallpaperSet.monitor,
          path,
        ]);
        result.restoredWallpapers++;
      } catch (error) {
        result.errors.push(
          `Restoring workspace ${index + 1} wallpaper on ${wallpaperSet.monitor}: ${String(error)}`,
        );
      }
    }
  }

  for (const item of scene.commands) {
    const windowClass = item.windowClass?.trim().toLowerCase();
    if (
      windowClass &&
      hyprland.clients.some(
        (client) =>
          client.mapped && client.class.toLowerCase() === windowClass,
      )
    ) {
      result.skippedCommands++;
      continue;
    }

    try {
      await execAsync([
        "hyprctl",
        "dispatch",
        "exec",
        `[workspace ${item.workspace}] ${item.command}`,
      ]);
      result.launchedCommands++;
    } catch (error) {
      result.errors.push(`Launching "${item.command}": ${String(error)}`);
    }
  }

  try {
    hyprland.dispatch(
      `hl.dsp.focus({workspace = ${scene.focusedWorkspace}})`,
      "",
    );
  } catch (error) {
    result.errors.push(
      `Focusing workspace ${scene.focusedWorkspace}: ${String(error)}`,
    );
  }

  return result;
}

export { workspaceScenes };

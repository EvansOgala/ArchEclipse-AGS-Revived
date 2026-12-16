import { For } from "ags";
import { Gtk } from "ags/gtk4";
import Pango from "gi://Pango";
import { notify } from "../../../utils/notification";
import {
  addWorkspaceSceneCommand,
  createWorkspaceScene,
  deleteWorkspaceScene,
  removeWorkspaceSceneCommand,
  restoreWorkspaceScene,
  workspaceScenes,
  WorkspaceScene,
} from "../../../services/workspace-scenes";

const showRestoreResult = (
  scene: WorkspaceScene,
  result: Awaited<ReturnType<typeof restoreWorkspaceScene>>,
) => {
  const details = [
    `${result.movedWindows} existing window${result.movedWindows === 1 ? "" : "s"} restored`,
    `${result.launchedCommands} app command${result.launchedCommands === 1 ? "" : "s"} launched`,
    `${result.skippedCommands} duplicate command${result.skippedCommands === 1 ? "" : "s"} skipped`,
    `${result.restoredWallpapers} wallpaper${result.restoredWallpapers === 1 ? "" : "s"} restored`,
  ];
  if (result.missingWindows) {
    details.push(
      `${result.missingWindows} saved window${result.missingWindows === 1 ? "" : "s"} no longer open`,
    );
  }
  if (result.missingWallpapers) {
    details.push(
      `${result.missingWallpapers} wallpaper file${result.missingWallpapers === 1 ? "" : "s"} missing`,
    );
  }
  if (result.errors.length) {
    details.push(`${result.errors.length} action${result.errors.length === 1 ? "" : "s"} failed`);
  }

  notify({
    summary: `Scene restored: ${scene.name}`,
    body: details.join(" · "),
  });
  result.errors.forEach((error) => console.error(error));
};

const SceneItem = ({ scene }: { scene: WorkspaceScene }) => {
  let commandEntry: Gtk.Entry | null = null;
  let classEntry: Gtk.Entry | null = null;
  let workspaceEntry: Gtk.Entry | null = null;

  const addCommand = () => {
    if (!workspaceEntry || !commandEntry) return;
    try {
      addWorkspaceSceneCommand(
        scene.id,
        Number(workspaceEntry.text),
        commandEntry.text,
        classEntry?.text ?? "",
      );
      commandEntry.text = "";
      if (classEntry) classEntry.text = "";
    } catch (error) {
      notify({ summary: "Could not add command", body: String(error) });
    }
  };

  return (
    <box class="sub-category workspace-scene" orientation={Gtk.Orientation.VERTICAL} spacing={8}>
      <box spacing={8}>
        <box orientation={Gtk.Orientation.VERTICAL} spacing={2} hexpand>
          <label label={scene.name} xalign={0} />
          <label
            class="workspace-scene-summary"
            label={`${scene.windows.length} saved window${scene.windows.length === 1 ? "" : "s"} · ${scene.wallpapers.length} monitor${scene.wallpapers.length === 1 ? "" : "s"} · ${scene.commands.length} launch command${scene.commands.length === 1 ? "" : "s"}`}
            xalign={0}
          />
        </box>
        <button
          label="Restore"
          onClicked={async () => {
            try {
              const result = await restoreWorkspaceScene(scene);
              showRestoreResult(scene, result);
            } catch (error) {
              notify({ summary: "Scene restore failed", body: String(error) });
            }
          }}
        />
        <button
          label="Delete"
          tooltipText={`Delete ${scene.name}`}
          onClicked={() => deleteWorkspaceScene(scene.id)}
        />
      </box>

      {scene.commands.map((item, index) => (
        <box spacing={8}>
          <label
            class="workspace-scene-command"
            label={`Workspace ${item.workspace}${item.windowClass ? ` · ${item.windowClass}` : ""} · ${item.command}`}
            xalign={0}
            hexpand
            ellipsize={Pango.EllipsizeMode.END}
          />
          <button
            label="✕"
            tooltipText="Remove launch command"
            onClicked={() => removeWorkspaceSceneCommand(scene.id, index)}
          />
        </box>
      ))}

      <box spacing={6}>
        <entry
          placeholderText="Workspace (1–100)"
          text="1"
          widthRequest={120}
          $={(self) => {
            workspaceEntry = self;
          }}
        />
        <entry
          placeholderText="Window class (optional)"
          widthRequest={160}
          tooltipText="If this class is already open, its launch command is skipped."
          $={(self) => {
            classEntry = self;
          }}
        />
        <entry
          placeholderText="App command (e.g. firefox)"
          hexpand
          $={(self) => {
            commandEntry = self;
          }}
          onActivate={addCommand}
        />
        <button label="Add app" onClicked={addCommand} />
      </box>
    </box>
  );
};

export default function WorkspaceScenes() {
  let nameEntry: Gtk.Entry | null = null;

  return (
    <box
      class="category workspace-scenes"
      orientation={Gtk.Orientation.VERTICAL}
      spacing={12}
    >
      <label label="Workspace Scenes" halign={Gtk.Align.START} />
      <label
        label="Save current windows and wallpapers, add app commands, then restore the scene later."
        xalign={0}
        wrap
      />
      <box spacing={8}>
        <entry
          placeholderText="Scene name (e.g. Coding)"
          hexpand
          $={(self) => {
            nameEntry = self;
          }}
          onActivate={async () => {
            if (!nameEntry) return;
            try {
              await createWorkspaceScene(nameEntry.text);
              notify({ summary: "Scene saved", body: nameEntry.text.trim() });
              nameEntry.text = "";
            } catch (error) {
              notify({ summary: "Could not save scene", body: String(error) });
            }
          }}
        />
        <button
          label="Save current scene"
          onClicked={async () => {
            if (!nameEntry) return;
            try {
              await createWorkspaceScene(nameEntry.text);
              notify({ summary: "Scene saved", body: nameEntry.text.trim() });
              nameEntry.text = "";
            } catch (error) {
              notify({ summary: "Could not save scene", body: String(error) });
            }
          }}
        />
      </box>
      <label
        class="workspace-scene-hint"
        label="Window snapshots work while the original windows are open. Add a window class to skip launching an app if it is already open. Commands run as your user; only add commands you trust."
        xalign={0}
        wrap
      />
      <For each={workspaceScenes}>
        {(scene) => <SceneItem scene={scene} />}
      </For>
    </box>
  );
}

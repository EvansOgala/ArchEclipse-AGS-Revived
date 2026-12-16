import { For, With, createState } from "ags";
import { Gtk } from "ags/gtk4";
import {
  activateFocusMode,
  FocusMode,
  focusModes,
  activeFocusMode,
  updateFocusMode,
} from "../services/focus-modes";
import { notify } from "../utils/notification";

function FocusModeCard({ mode }: { mode: FocusMode }) {
  const [workspaceDraft, setWorkspaceDraft] = createState(
    mode.workspaces.join(", "),
  );

  const saveWorkspaces = () => {
    const raw = workspaceDraft.peek().trim();
    const parts = raw ? raw.split(",").map((part) => part.trim()) : [];
    if (parts.some((part) => !/^\d+$/.test(part))) {
      notify({
        summary: "Focus Modes",
        body: "Enter workspace numbers separated by commas.",
      });
      return;
    }

    try {
      updateFocusMode(mode.id, { workspaces: parts.map(Number) });
      notify({
        summary: mode.name,
        body: "Workspace automation saved.",
      });
    } catch (error) {
      notify({
        summary: "Focus Modes",
        body: error instanceof Error ? error.message : String(error),
      });
    }
  };

  const toggleDnd = () => {
    try {
      updateFocusMode(mode.id, { doNotDisturb: !mode.doNotDisturb });
    } catch (error) {
      notify({
        summary: "Focus Modes",
        body: error instanceof Error ? error.message : String(error),
      });
    }
  };

  const enterMode = () => {
    try {
      activateFocusMode(mode.id);
    } catch (error) {
      notify({
        summary: "Focus Modes",
        body: error instanceof Error ? error.message : String(error),
      });
    }
  };

  return (
    <box
      class="focus-mode-card"
      orientation={Gtk.Orientation.VERTICAL}
      spacing={10}
    >
      <box class="focus-mode-heading" spacing={10}>
        <box orientation={Gtk.Orientation.VERTICAL} spacing={3} hexpand>
          <label class="focus-mode-name" label={mode.name} xalign={0} />
          <label
            class="focus-mode-description"
            label={mode.description}
            xalign={0}
            wrap
          />
        </box>
        <button
          class={activeFocusMode((active) =>
            active === mode.id ? "focus-mode-activate active" : "focus-mode-activate",
          )}
          label={activeFocusMode((active) =>
            active === mode.id ? "Active" : "Activate",
          )}
          onClicked={enterMode}
        />
      </box>
      <box class="focus-mode-options" spacing={10}>
        <box orientation={Gtk.Orientation.VERTICAL} spacing={4} hexpand>
          <label
            class="focus-mode-label"
            label="Switch automatically on workspaces"
            xalign={0}
          />
          <entry
            text={workspaceDraft}
            placeholderText="e.g. 1, 2, 10 — leave blank for manual"
            $={(self) => {
              self.connect("changed", (entry) =>
                setWorkspaceDraft(entry.text),
              );
              self.connect("activate", saveWorkspaces);
            }}
          />
        </box>
        <button label="Save" onClicked={saveWorkspaces} />
        <button
          class="focus-mode-dnd"
          label={mode.doNotDisturb ? "DND on" : "DND off"}
          tooltipText="Toggle Do Not Disturb when this mode is active"
          onClicked={toggleDnd}
        />
      </box>
    </box>
  );
}

export default function FocusModes() {
  return (
    <box
      class="focus-modes"
      orientation={Gtk.Orientation.VERTICAL}
      spacing={12}
    >
      <box orientation={Gtk.Orientation.VERTICAL} spacing={4}>
        <label class="focus-modes-title" label="Focus Modes" xalign={0} />
        <label
          class="focus-modes-description"
          label="Choose a mode manually or assign workspaces to switch automatically. Unassigned workspaces keep the current mode."
          wrap
          xalign={0}
        />
      </box>
      <scrolledwindow vexpand>
        <box orientation={Gtk.Orientation.VERTICAL} spacing={10}>
          <With value={focusModes}>
            {(modes) => (
              <For each={modes}>
                {(mode) => <FocusModeCard mode={mode} />}
              </For>
            )}
          </With>
        </box>
      </scrolledwindow>
    </box>
  );
}

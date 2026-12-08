import { createBinding, createComputed, With, createState } from "ags";
import App from "ags/gtk4/app";
import { Astal, Gdk, Gtk } from "ags/gtk4";
import GObject from "ags/gobject";
import Hyprland from "gi://AstalHyprland";
import { getMonitorName } from "../utils/monitor";
import { focusedWorkspace } from "../variables";
import { workspaceClientLayout } from "./bar/components/sub-components/WorkspaceOverview";

const hyprland = Hyprland.get_default();
const columns = 5;

type OverviewProps = {
  monitor: Gdk.Monitor;
  setup: (self: Gtk.Window) => void;
};

export default function WorkspaceOverview({ monitor, setup }: OverviewProps) {
  const monitorName = getMonitorName(monitor);
  const [selected, setSelected] = createState(0);
  let windowRef: Gtk.Window | null = null;

  const focusWorkspace = (id: number) => {
    if (id < 1) return;
    hyprland.dispatch(`hl.dsp.focus({workspace = ${id}})`, "");
    windowRef?.hide();
  };

  const moveSelection = (dx: number, dy: number) => {
    const max = Math.max(10, workspaceCards.peek().length);
    const current = selected.peek();
    const col = current % columns;
    const row = Math.floor(current / columns);
    const nextCol = Math.max(0, Math.min(columns - 1, col + dx));
    const nextRow = Math.max(0, Math.min(Math.ceil(max / columns) - 1, row + dy));
    const next = nextRow * columns + nextCol;
    if (next < max) setSelected(next);
  };

  const workspaceCards = createComputed(() => {
    const active = createBinding(hyprland, "workspaces")();
    const maxId = Math.max(
      10,
      ...active.map((workspace) => workspace.id).filter((id) => id > 0),
    );
    const byId = new Map(active.map((workspace) => [workspace.id, workspace]));
    return Array.from({ length: maxId }, (_, index) => ({
      id: index + 1,
      workspace: byId.get(index + 1) ?? null,
    }));
  });

  const card = (id: number, workspace: Hyprland.Workspace | null) => (
    <box
      class={createComputed(() => {
        const currentId = focusedWorkspace()?.id ?? 0;
        if (currentId === id) return "overview-card focused";
        return selected() === id - 1
          ? "overview-card selected"
          : "overview-card";
      })}
      orientation={Gtk.Orientation.VERTICAL}
      spacing={8}
      hexpand
      vexpand
      $={(self) => {
        const click = new Gtk.GestureClick();
        click.connect("released", () => focusWorkspace(id));
        self.add_controller(click);

        const dropTarget = new Gtk.DropTarget({
          actions: Gdk.DragAction.MOVE,
        });
        dropTarget.set_gtypes([GObject.TYPE_OBJECT]);
        dropTarget.connect("drop", (_, client: Hyprland.Client) => {
          hyprland.dispatch(
            `hl.dsp.window.move({ workspace = ${id}, window = "pid:${client.pid}" })`,
            "",
          );
          return true;
        });
        self.add_controller(dropTarget);
      }}
    >
      <box class="overview-card-heading" spacing={8}>
        <label class="overview-card-number" label={`${id}`} />
        <label
          class="overview-card-count"
          hexpand
          xalign={1}
          label={
            workspace
              ? createBinding(workspace, "clients")((clients) =>
                  `${clients.length} window${clients.length === 1 ? "" : "s"}`,
                )
              : "Empty"
          }
        />
      </box>
      <box class="overview-card-preview" hexpand vexpand>
        {workspaceClientLayout(workspace, 10)}
      </box>
    </box>
  );

  return (
    <window
      gdkmonitor={monitor}
      name={`workspace-overview-${monitorName}`}
      namespace="workspace-overview"
      application={App}
      class="workspace-overview-window"
      visible={false}
      layer={Astal.Layer.OVERLAY}
      keymode={Astal.Keymode.EXCLUSIVE}
      exclusivity={Astal.Exclusivity.IGNORE}
      anchor={
        Astal.WindowAnchor.TOP |
        Astal.WindowAnchor.RIGHT |
        Astal.WindowAnchor.BOTTOM |
        Astal.WindowAnchor.LEFT
      }
      $={(self) => {
        setup(self);
        windowRef = self;
        (self as any).openOverview = () => {
          setSelected(Math.max(0, (focusedWorkspace()?.id ?? 1) - 1));
          self.show();
          self.present();
        };

        const keyboard = new Gtk.EventControllerKey();
        keyboard.connect("key-pressed", (_, keyval) => {
          if (keyval === Gdk.KEY_Escape) {
            self.hide();
            return true;
          }
          if (keyval === Gdk.KEY_Left) {
            moveSelection(-1, 0);
            return true;
          }
          if (keyval === Gdk.KEY_Right) {
            moveSelection(1, 0);
            return true;
          }
          if (keyval === Gdk.KEY_Up) {
            moveSelection(0, -1);
            return true;
          }
          if (keyval === Gdk.KEY_Down) {
            moveSelection(0, 1);
            return true;
          }
          if (keyval === Gdk.KEY_Return || keyval === Gdk.KEY_KP_Enter) {
            focusWorkspace(selected.peek() + 1);
            return true;
          }
          if (keyval >= Gdk.KEY_1 && keyval <= Gdk.KEY_9) {
            focusWorkspace(keyval - Gdk.KEY_1 + 1);
            return true;
          }
          if (keyval === Gdk.KEY_0) {
            focusWorkspace(10);
            return true;
          }
          return false;
        });
        self.add_controller(keyboard);
      }}
    >
      <box
        class="workspace-overview-shell"
        orientation={Gtk.Orientation.VERTICAL}
        spacing={18}
        halign={Gtk.Align.CENTER}
        valign={Gtk.Align.CENTER}
        hexpand
        vexpand
      >
        <box class="overview-header" spacing={16}>
          <box orientation={Gtk.Orientation.VERTICAL} spacing={2} hexpand>
            <label class="overview-title" label="Workspace overview" xalign={0} />
            <label
              class="overview-subtitle"
              label="Select a workspace, drag a window to move it, or use the arrow keys."
              xalign={0}
            />
          </box>
          <button
            class="overview-close"
            label="✕"
            tooltipText="Close · Escape"
            onClicked={() => windowRef?.hide()}
          />
        </box>
        <With value={workspaceCards}>
          {(cards: { id: number; workspace: Hyprland.Workspace | null }[]) => {
            const rows = Array.from(
              { length: Math.ceil(cards.length / columns) },
              (_, row) => cards.slice(row * columns, row * columns + columns),
            );
            return (
              <box class="overview-grid" orientation={Gtk.Orientation.VERTICAL} spacing={12}>
                {rows.map((row) => (
                  <box class="overview-row" spacing={12} homogeneous>
                    {row.map(({ id, workspace }) => card(id, workspace))}
                  </box>
                ))}
              </box>
            );
          }}
        </With>
        <label
          class="overview-hint"
          label="Enter: switch  ·  1–9 / 0: jump  ·  Escape: close"
          xalign={0.5}
        />
      </box>
    </window>
  );
}

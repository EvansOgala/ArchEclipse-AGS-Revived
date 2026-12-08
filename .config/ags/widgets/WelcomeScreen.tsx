import { createState, With } from "ags";
import App from "ags/gtk4/app";
import { Astal, Gdk, Gtk } from "ags/gtk4";
import Hyprland from "gi://AstalHyprland";
import GLib from "gi://GLib";
import { timeout } from "ags/time";
import { getMonitorName } from "../utils/monitor";
import { readJSONFile, writeJSONFile } from "../utils/json";

const hyprland = Hyprland.get_default();
const progressPath = `${GLib.get_home_dir()}/.config/ags/cache/settings/welcome.json`;

const pages = [
  {
    icon: "",
    title: "Welcome to ArchEclipse",
    description:
      "A quick tour of the bar, panels, and shortcuts that make this desktop easier to use.",
    rows: [
      ["Search", "Find apps, clipboard items, emoji, and notes from the launcher."],
      ["Panels", "Open the side panels for settings, notifications, and system tools."],
      ["Personalize", "Choose wallpapers and adjust the desktop from Settings."],
    ],
  },
  {
    icon: "",
    title: "Find things quickly",
    description: "Use these shortcuts to get to common tools without leaving the keyboard.",
    rows: [
      ["SUPER + A", "Open the app list."],
      ["SUPER + SHIFT + V", "Browse clipboard history."],
      ["SUPER + .", "Open the emoji picker."],
      ["SUPER + SHIFT + N", "Open quick notes."],
    ],
  },
  {
    icon: "󰍜",
    title: "Make the desktop yours",
    description: "The panels collect the controls and information you use throughout the day.",
    rows: [
      ["SUPER + W", "Browse and set wallpapers."],
      ["SUPER + L", "Open the left panel: profile, settings, keybinds, and tools."],
      ["SUPER + R", "Open the right panel: calendar, notifications, and system resources."],
      ["SUPER + ESC", "Open power and session actions."],
    ],
  },
  {
    icon: "󰄬",
    title: "You’re ready",
    description: "You can revisit this tour any time with SUPER + CTRL + ALT + W.",
    rows: [
      ["Tip", "Hover over workspace buttons to preview open windows."],
      ["Overview", "Press SUPER + CTRL + TAB to open the full workspace grid."],
      ["Tip", "Open Settings from the left panel to tune the bar, panels, and notifications."],
      ["Tip", "Press Escape to close most panels and popovers."],
    ],
  },
];

type WelcomeProps = {
  monitor: Gdk.Monitor;
  setup: (self: Gtk.Window) => void;
};

export default function WelcomeScreen({ monitor, setup }: WelcomeProps) {
  const monitorName = getMonitorName(monitor);
  const [page, setPage] = createState(0);
  let windowRef: Gtk.Window | null = null;

  const finish = () => {
    writeJSONFile(progressPath, { completed: true, version: 1 });
    windowRef?.hide();
  };

  const open = () => {
    setPage(0);
    windowRef?.show();
    windowRef?.present();
  };

  return (
    <window
      gdkmonitor={monitor}
      name={`welcome-${monitorName}`}
      namespace="welcome"
      application={App}
      class="welcome-screen"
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
        (self as any).openWelcome = open;

        const keyboard = new Gtk.EventControllerKey();
        keyboard.connect("key-pressed", (_, keyval) => {
          if (keyval === Gdk.KEY_Escape) {
            finish();
            return true;
          }
          if (keyval === Gdk.KEY_Left) {
            setPage(Math.max(0, page.peek() - 1));
            return true;
          }
          if (keyval === Gdk.KEY_Right) {
            if (page.peek() === pages.length - 1) finish();
            else setPage(Math.min(pages.length - 1, page.peek() + 1));
            return true;
          }
          return false;
        });
        self.add_controller(keyboard);

        const progress = readJSONFile<{ completed?: boolean }>(progressPath, {});
        if (progress.completed !== true) {
          timeout(2500, () => {
            if (
              windowRef &&
              !windowRef.is_visible() &&
              hyprland.focusedMonitor?.name === monitorName
            ) {
              open();
            }
          });
        }
      }}
    >
      <box class="welcome-backdrop" halign={Gtk.Align.CENTER} valign={Gtk.Align.CENTER} hexpand vexpand>
        <box class="welcome-card" orientation={Gtk.Orientation.VERTICAL} spacing={20}>
          <With value={page}>
            {(index: number) => {
              const current = pages[index];
              return (
                <box orientation={Gtk.Orientation.VERTICAL} spacing={18}>
                  <label class="welcome-icon" label={current.icon} />
                  <label class="welcome-title" label={current.title} />
                  <label class="welcome-description" label={current.description} wrap />
                  <box class="welcome-list" orientation={Gtk.Orientation.VERTICAL} spacing={10}>
                    {current.rows.map(([heading, detail]) => (
                      <box class="welcome-row" orientation={Gtk.Orientation.VERTICAL} spacing={3}>
                        <label class="welcome-row-title" label={heading} xalign={0} />
                        <label class="welcome-row-detail" label={detail} xalign={0} wrap />
                      </box>
                    ))}
                  </box>
                  <box class="welcome-footer" spacing={10}>
                    <label class="welcome-page" label={`${index + 1} / ${pages.length}`} hexpand xalign={0} />
                    {index > 0 && (
                      <button
                        class="welcome-secondary"
                        label="Back"
                        onClicked={() => setPage(index - 1)}
                      />
                    )}
                    {index < pages.length - 1 ? (
                      <button
                        class="welcome-primary"
                        label="Next  →"
                        onClicked={() => setPage(index + 1)}
                      />
                    ) : (
                      <button
                        class="welcome-primary"
                        label="Finish"
                        onClicked={finish}
                      />
                    )}
                  </box>
                </box>
              );
            }}
          </With>
          <button
            class="welcome-skip"
            label="Skip tour"
            halign={Gtk.Align.CENTER}
            onClicked={finish}
          />
        </box>
      </box>
    </window>
  );
}

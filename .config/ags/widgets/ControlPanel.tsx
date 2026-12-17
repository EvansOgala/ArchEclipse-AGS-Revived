import app from "ags/gtk4/app";
import {
  globalSettings,
  globalTheme,
  setGlobalSetting,
  setGlobalTheme,
} from "../variables";
import { Accessor, createBinding, createComputed, createState } from "ags";
import { execAsync } from "ags/process";
import GLib from "gi://GLib";
import { notify } from "../utils/notification";

import Notifd from "gi://AstalNotifd";
import { Gtk } from "ags/gtk4";
const notifd = Notifd.get_default();

import Wp from "gi://AstalWp";
import brightness from "../services/brightness";
import Brightness from "../services/brightness";

function CustomSlider(props: {
  value: Accessor<number>;
  onChange: (val: number) => void;
  iconWidget: Gtk.Widget;
  visible?: Accessor<boolean> | boolean;
}) {
  return (
    <box
      class="control-panel-slider"
      spacing={5}
      visible={props.visible ?? true}
    >
      {props.iconWidget}
      <slider
        class="slider"
        onValueChanged={(self) => props.onChange(self.get_value())}
        value={props.value}
        hexpand
      />
    </box>
  );
}

function Volume() {
  const speaker = Wp.get_default()?.audio.defaultSpeaker!;
  const volumeIcon = createBinding(speaker, "volumeIcon");
  const volume = createBinding(speaker, "volume");

  const icon = (
    <image class={"icon"} pixelSize={15} iconName={volumeIcon} />
  ) as Gtk.Widget;

  const slider = (
    <CustomSlider
      iconWidget={icon}
      value={volume((v: number) => (isNaN(v) || v < 0 ? 0 : v > 1 ? 1 : v))}
      onChange={(val: number) => (speaker.volume = val)}
    />
  );
  return slider;
}

function BrightnessWidget() {
  const brightness = Brightness.get_default();
  const screen = createBinding(brightness, "screen");

  const icon = (
    <label
      class={"icon"}
      css={"font-size: 15px;"}
      label={screen((v) => {
        switch (true) {
          case v > 0.75:
            return "󰃠";
          case v > 0.5:
            return "󰃟";
          case v > 0:
            return "󰃞";
          default:
            return "󰃞";
        }
      })}
    />
  ) as Gtk.Widget;

  return (
    <CustomSlider
      iconWidget={icon}
      value={screen((v: number) => (isNaN(v) || v < 0 ? 0 : v > 1 ? 1 : v))}
      onChange={(val: number) => (brightness.screen = val)}
      visible={createBinding(brightness, "hasBacklight")}
    />
  );
}

function Theme() {
  return (
    <togglebutton
      active={globalTheme}
      onToggled={({ active }) =>
        globalTheme.peek() !== active && setGlobalTheme(active)
      }
      label={globalTheme((theme) => (theme ? "" : ""))}
      class="theme icon"
      tooltipMarkup={globalTheme((theme) =>
        theme ? `Switch to Dark Theme` : `Switch to Light Theme`,
      )}
    />
  );
}

function DndToggle() {
  const [hasPing, setHasPing] = createState(false);
  let pingTimeout: ReturnType<typeof setTimeout> | null = null;

  // Reset ping when DND is turned off
  const dndActive = globalSettings(({ notifications }) => {
    if (!notifications.dnd) {
      setHasPing(false);
    }
    return notifications.dnd;
  });

  return (
    <togglebutton
      active={dndActive}
      onToggled={({ active }) => {
        setGlobalSetting("notifications.dnd", active);
      }}
      $={(self) => {
        const handlerId = notifd.connect("notified", () => {
          if (globalSettings.peek().notifications.dnd) {
            setHasPing(true);

            if (pingTimeout) clearTimeout(pingTimeout);
            pingTimeout = setTimeout(() => setHasPing(false), 600);
          }
        });

        self.connect("destroy", () => {
          notifd.disconnect(handlerId);
          if (pingTimeout) clearTimeout(pingTimeout);
        });
      }}
      // class="dnd-toggle icon"
      class={hasPing((ping) => (ping ? "dnd-toggle active" : "dnd-toggle"))}
      tooltipMarkup={globalSettings(({ notifications }) =>
        notifications.dnd ? "Disable Do Not Disturb" : "Enable Do Not Disturb",
      )}
    >
      <label
        label={globalSettings(({ notifications }) =>
          notifications.dnd ? "" : "",
        )}
      ></label>
    </togglebutton>
  );
}

function WallpaperSwitcher() {
  return (
    <button
      label="󰸉"
      onClicked={(self) => {
        const window = app.get_window(
          `wallpaper-switcher-${(self.get_root() as any).monitorName}`,
        );
        if (window)
          window.is_visible()
            ? (window.visible = false)
            : (window.visible = true);
      }}
      tooltipMarkup={`Wallpaper Switcher\n<b>SUPER + W</b>`}
    />
  );
}

function NowCardToggle() {
  return (
    <button
      label="󰋚"
      tooltipText="Desktop Now card"
      onClicked={(self) => {
        const name = (self.get_root() as any).monitorName;
        const window = app.get_window(`now-card-${name}`) as any;
        window?.toggleNowCard?.();
      }}
    />
  );
}

function SettingsAppToggle({ monitorName }: { monitorName: string }) {
  return (
    <button
      label="󰒓"
      tooltipText="Settings"
      onClicked={() => {
        const window = app.get_window(`settings-app-${monitorName}`) as any;
        if (!window) {
          notify({
            summary: "Settings unavailable",
            body: `No Settings window is registered for ${monitorName}.`,
          });
          return;
        }

        if (window.openSettings) window.openSettings();
        else {
          window.show();
          window.present();
        }
      }}
    />
  );
}

function AppLauncher() {
  return (
    <button
      // class="app-launcher"
      label=""
      onClicked={(self) => {
        const window = app.get_window(
          `app-launcher-${(self.get_root() as any).monitorName}`,
        );
        if (window)
          window.is_visible()
            ? (window.visible = false)
            : (window.visible = true);
      }}
      tooltipMarkup={`App Launcher\n<b>SUPER</b>`}
    />
  );
}

function UserPanel() {
  return (
    <button
      class="user-panel"
      label=""
      onClicked={(self) => {
        const window = app.get_window(
          `user-panel-${(self.get_root() as any).monitorName}`,
        );
        if (window)
          window.is_visible()
            ? (window.visible = false)
            : (window.visible = true);
      }}
      tooltipMarkup={`User Panel\n<b>SUPER + ESC</b>`}
    />
  );
}

function RepositoryUpdates() {
  const [status, setStatus] = createState("Checking for updates…");
  const [checking, setChecking] = createState(false);
  const [updating, setUpdating] = createState(false);
  const [updateAvailable, setUpdateAvailable] = createState(false);
  const [updateBlocked, setUpdateBlocked] = createState(false);

  const findCheckout = async () => {
    const home = GLib.getenv("HOME") || GLib.get_home_dir();
    const expectedRemote =
      "https://github.com/EvansOgala/ArchEclipse-AGS-Revived";

    // maintenance/update.py updates Path.home(); inspect that same checkout.
    const root = (await execAsync([
      "git", "-C", home, "rev-parse", "--show-toplevel",
    ])).trim();
    const remote = (await execAsync([
      "git", "-C", root, "remote", "get-url", "origin",
    ])).trim().replace(/\.git$/, "");
    if (remote !== expectedRemote)
      throw new Error("The updater checkout has a different origin");
    return root;
  };

  const checkForUpdates = async () => {
    setChecking(true);
    setStatus("Checking for updates…");
    try {
      const repo = await findCheckout();
      const branch = (await execAsync([
        "git", "-C", repo, "branch", "--show-current",
      ])).trim() || "main";
      const local = (await execAsync([
        "git", "-C", repo, "rev-parse", "HEAD",
      ])).trim();
      await execAsync([
        "git", "-C", repo, "fetch", "--quiet", "origin", branch,
      ]);
      const latest = (await execAsync([
        "git", "-C", repo, "rev-parse", "FETCH_HEAD",
      ])).trim();
      const divergence = (await execAsync([
        "git", "-C", repo, "rev-list", "--left-right", "--count", `HEAD...${latest}`,
      ])).trim().split(/\s+/).map(Number);
      const localChanges = (await execAsync([
        "git", "-C", repo, "status", "--porcelain", "--untracked-files=no",
      ])).trim().length > 0;
      const localAhead = divergence[0] || 0;
      const remoteAhead = divergence[1] || 0;
      const available = remoteAhead > 0;
      const blocked = available && (localAhead > 0 || localChanges);

      setUpdateAvailable(available);
      setUpdateBlocked(blocked);
      setStatus(
        available
          ? blocked
            ? "Update found · save local changes first"
            : `Update available · ${latest.slice(0, 7)}`
          : localAhead > 0
            ? "Local commits ahead of origin"
            : `Up to date · ${local.slice(0, 7)}`,
      );
    } catch (error) {
      setUpdateAvailable(false);
      setUpdateBlocked(false);
      setStatus("Check failed · retry");
    } finally {
      setChecking(false);
    }
  };

  const openUpdater = async () => {
    setUpdating(true);
    setStatus("Updater running in terminal…");
    try {
      await execAsync(["kitty", "zsh", "-ic", "clear; archeclipse"]);
      await checkForUpdates();
    } catch (error) {
      setStatus(`Could not start updater · ${String(error).split("\n")[0]}`);
    } finally {
      setUpdating(false);
    }
  };

  return (
    <box
      class="control-panel-updates"
      orientation={Gtk.Orientation.VERTICAL}
      spacing={7}
      $={() => checkForUpdates()}
    >
      <box spacing={8}>
        <label
          class={status((value) =>
            value.startsWith("Update")
              ? "update-status-dot available"
              : value.startsWith("Check failed")
                ? "update-status-dot error"
                : "update-status-dot",
          )}
          label={updateAvailable((available) => (available ? "●" : "○"))}
        />
        <label class="update-status" label={status} hexpand xalign={0} />
        <button
          class="update-check-button"
          label=""
          tooltipText="Check the fork for updates"
          sensitive={createComputed(() => !checking() && !updating())}
          onClicked={() => checkForUpdates()}
        />
      </box>
      <button
        class="update-install-button"
        visible={updateAvailable}
        sensitive={createComputed(() => !updating() && !updateBlocked())}
        tooltipText={status}
        onClicked={openUpdater}
      >
        <box spacing={6} halign={Gtk.Align.CENTER}>
          <label label={updating() ? "⟳" : "⬇"} />
          <label label={updating() ? "Updater running…" : "Open updater"} />
        </box>
      </button>
    </box>
  );
}

export default ({ monitorName }: { monitorName: string }) => {
  return (
    <box
      class="control-panel"
      spacing={5}
      orientation={Gtk.Orientation.VERTICAL}
    >
      <box class="sliders" spacing={5} orientation={Gtk.Orientation.VERTICAL}>
        <Volume />
        <BrightnessWidget />
      </box>
      <box spacing={5} halign={Gtk.Align.CENTER}>
        <Theme />

        <DndToggle />
        <NowCardToggle />
        <SettingsAppToggle monitorName={monitorName} />
        <UserPanel />
        <AppLauncher />
        <WallpaperSwitcher />
      </box>
      <RepositoryUpdates />
    </box>
  );
};

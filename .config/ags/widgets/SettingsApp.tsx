import { createComputed, createState, For } from "ags";
import { Astal, Gdk, Gtk } from "ags/gtk4";
import app from "ags/gtk4/app";
import { execAsync } from "ags/process";
import Pango from "gi://Pango";
import { getMonitorName } from "../utils/monitor";
import { globalSettings } from "../variables";
import CustomScripts from "./leftPanel/components/CustomScripts";
import SettingsWidget from "./leftPanel/components/SettingsWidget";
import FocusModes from "./FocusModes";

type SettingsPage = "desktop" | "wifi" | "focus" | "tools";

type WifiNetwork = {
  inUse: boolean;
  ssid: string;
  signal: number;
  security: string;
};

type WifiProfile = {
  name: string;
  autoConnect: boolean;
  active: boolean;
};

function parseNmcliFields(line: string): string[] {
  const fields: string[] = [];
  let field = "";
  let escaped = false;
  for (const character of line) {
    if (escaped) {
      field += character;
      escaped = false;
    } else if (character === "\\") {
      escaped = true;
    } else if (character === ":") {
      fields.push(field);
      field = "";
    } else {
      field += character;
    }
  }
  fields.push(field);
  return fields;
}

export default function SettingsApp({
  monitor,
  setup,
}: {
  monitor: Gdk.Monitor;
  setup: (self: Gtk.Window) => void;
}) {
  const monitorName = getMonitorName(monitor);
  const geometry = monitor.get_geometry();
  const windowWidth = globalSettings(({ ui }) =>
    Math.min(ui.scale.value * 90, Math.floor(geometry.width * 0.9)),
  );
  const windowHeight = globalSettings(({ ui }) =>
    Math.min(ui.scale.value * 70, Math.floor(geometry.height * 0.88)),
  );
  const [page, setPage] = createState<SettingsPage>("desktop");
  const [networks, setNetworks] = createState<WifiNetwork[]>([]);
  const [savedNetworks, setSavedNetworks] = createState<WifiProfile[]>([]);
  const [wifiEnabled, setWifiEnabled] = createState(false);
  const [wifiStatus, setWifiStatus] = createState("Open Wi-Fi to view nearby and saved networks.");
  const [busy, setBusy] = createState(false);

  const refreshNetworks = async () => {
    setBusy(true);
    setWifiStatus("Checking NetworkManager…");
    try {
      const radio = await execAsync(["nmcli", "radio", "wifi"]);
      const enabled = radio.trim() === "enabled";
      setWifiEnabled(enabled);

      const [profilesOutput, activeOutput] = await Promise.all([
        execAsync([
          "nmcli",
          "--terse",
          "--escape",
          "yes",
          "--fields",
          "NAME,TYPE",
          "connection",
          "show",
        ]),
        execAsync([
          "nmcli",
          "--terse",
          "--escape",
          "yes",
          "--fields",
          "NAME,TYPE",
          "connection",
          "show",
          "--active",
        ]),
      ]);
      const activeProfiles = new Set(
        activeOutput
          .split("\n")
          .map(parseNmcliFields)
          .filter((fields) => fields[1] === "802-11-wireless")
          .map(([name]) => name),
      );
      const profileRows = profilesOutput
        .split("\n")
        .map(parseNmcliFields)
        .filter((fields) => fields.length >= 2 && fields[1] === "802-11-wireless")
        .map(([name]) => name);
      const profiles: WifiProfile[] = await Promise.all(
        profileRows.map(async (name) => {
          const autoConnect = await execAsync([
            "nmcli",
            "--get-values",
            "connection.autoconnect",
            "connection",
            "show",
            "id",
            name,
          ]);
          return {
            name,
            autoConnect: autoConnect.trim().toLowerCase() === "yes",
            active: activeProfiles.has(name),
          };
        }),
      );
      setSavedNetworks(profiles);

      if (!enabled) {
        setNetworks([]);
        setWifiStatus(
          `Wi-Fi is disabled · ${profiles.length} saved network${profiles.length === 1 ? "" : "s"}`,
        );
        return;
      }

      setWifiStatus("Scanning for nearby networks…");
      const output = await execAsync([
        "nmcli",
        "--terse",
        "--escape",
        "yes",
        "--fields",
        "IN-USE,SSID,SIGNAL,SECURITY",
        "device",
        "wifi",
        "list",
      ]);
      const parsed: WifiNetwork[] = output
        .split("\n")
        .map((line) => parseNmcliFields(line))
        .filter((fields) => fields.length >= 4 && fields[1].trim())
        .map(([inUse, ssid, signal, security]) => ({
          inUse: inUse.trim() === "*",
          ssid: ssid.trim(),
          signal: Number.parseInt(signal, 10) || 0,
          security: security.trim(),
        }));
      setNetworks(parsed);
      const connected = parsed.find((network) => network.inUse);
      setWifiStatus(
        connected
          ? `Connected to ${connected.ssid} · ${parsed.length} nearby`
          : parsed.length
            ? `${parsed.length} networks nearby`
            : "No networks found.",
      );
    } catch (error) {
      setNetworks([]);
      setSavedNetworks([]);
      setWifiStatus(`Wi-Fi controls unavailable: ${error}`);
    } finally {
      setBusy(false);
    }
  };

  const setWifiRadio = async (enabled: boolean) => {
    setBusy(true);
    setWifiStatus(enabled ? "Enabling Wi-Fi…" : "Disabling Wi-Fi…");
    try {
      await execAsync(["nmcli", "radio", "wifi", enabled ? "on" : "off"]);
      await refreshNetworks();
    } catch (error) {
      setWifiStatus(`Could not change Wi-Fi state: ${error}`);
    } finally {
      setBusy(false);
    }
  };

  const connectToNetwork = async (network: WifiNetwork) => {
    setBusy(true);
    setWifiStatus(`Connecting to ${network.ssid}…`);
    try {
      if (network.security !== "--" && network.security !== "") {
        await execAsync([
          "kitty",
          "-e",
          "nmcli",
          "--ask",
          "device",
          "wifi",
          "connect",
          network.ssid,
        ]);
      } else {
        await execAsync([
          "nmcli",
          "device",
          "wifi",
          "connect",
          network.ssid,
        ]);
      }
      setWifiStatus(`Connected to ${network.ssid}`);
      await refreshNetworks();
    } catch (error) {
      setWifiStatus(`Could not connect to ${network.ssid}: ${error}`);
    } finally {
      setBusy(false);
    }
  };

  const connectSavedNetwork = async (profile: WifiProfile) => {
    setBusy(true);
    setWifiStatus(`Connecting to ${profile.name}…`);
    try {
      await execAsync(["nmcli", "connection", "up", "id", profile.name]);
      setWifiStatus(`Connected to ${profile.name}`);
      await refreshNetworks();
    } catch (error) {
      setWifiStatus(`Could not connect to ${profile.name}: ${error}`);
    } finally {
      setBusy(false);
    }
  };

  const toggleAutoConnect = async (profile: WifiProfile) => {
    setBusy(true);
    try {
      await execAsync([
        "nmcli",
        "connection",
        "modify",
        "id",
        profile.name,
        "connection.autoconnect",
        profile.autoConnect ? "no" : "yes",
      ]);
      await refreshNetworks();
    } catch (error) {
      setWifiStatus(`Could not update ${profile.name}: ${error}`);
    } finally {
      setBusy(false);
    }
  };

  const tabButton = (id: SettingsPage, label: string) => (
    <button
      class={page((active) => active === id ? "settings-app-tab active" : "settings-app-tab")}
      label={label}
      onClicked={() => {
        setPage(id);
        if (id === "wifi") refreshNetworks();
      }}
    />
  );

  return (
    <window
      gdkmonitor={monitor}
      name={`settings-app-${monitorName}`}
      namespace="settings-app"
      application={app}
      class="settings-app-window"
      title="ArchEclipse Settings"
      defaultWidth={windowWidth}
      defaultHeight={windowHeight}
      visible={false}
      layer={Astal.Layer.OVERLAY}
      keymode={Astal.Keymode.ON_DEMAND}
      exclusivity={Astal.Exclusivity.IGNORE}
      anchor={Astal.WindowAnchor.TOP | Astal.WindowAnchor.RIGHT}
      marginTop={globalSettings(({ ui }) => Math.round(ui.scale.value * 2.8))}
      marginRight={globalSettings(({ ui }) => Math.round(ui.scale.value * 2.8))}
      $={(self) => {
        setup(self);
        (self as any).openSettings = (selectedPage: SettingsPage = "desktop") => {
          setPage(selectedPage);
          self.show();
          self.present();
          if (selectedPage === "wifi") refreshNetworks();
        };
      }}
    >
      <box
        class="settings-app"
        orientation={Gtk.Orientation.VERTICAL}
        spacing={globalSettings(({ ui }) => Math.round(ui.scale.value * 1.4))}
        widthRequest={windowWidth}
        heightRequest={windowHeight}
      >
        <box class="settings-app-header" spacing={12}>
          <box orientation={Gtk.Orientation.VERTICAL} hexpand>
            <label class="settings-app-title" label="Settings" xalign={0} />
            <label
              class="settings-app-subtitle"
              label="Shape your desktop, connections, and tools."
              xalign={0}
            />
          </box>
          <button
            class="settings-app-close"
            label="×"
            tooltipText="Close Settings"
            onClicked={() => app.get_window(`settings-app-${monitorName}`)?.hide()}
          />
        </box>
        <box class="settings-app-tabs" spacing={8}>
          {tabButton("desktop", "Desktop & Bar")}
          {tabButton("wifi", "Wi-Fi")}
          {tabButton("focus", "Focus Modes")}
          {tabButton("tools", "Tools & Extensions")}
        </box>
        <stack
          class="settings-app-content"
          visibleChildName={page}
          transitionType={Gtk.StackTransitionType.CROSSFADE}
          transitionDuration={160}
          vexpand
        >
          <box $type="named" name="desktop" class="settings-app-desktop">
            <SettingsWidget />
          </box>
          <box
            $type="named"
            name="wifi"
            class="settings-app-wifi"
            orientation={Gtk.Orientation.VERTICAL}
            spacing={12}
          >
            <box class="settings-app-section-heading" spacing={10}>
              <box orientation={Gtk.Orientation.VERTICAL} hexpand>
                <label class="settings-app-section-title" label="Wi-Fi networks" xalign={0} />
                <label class="settings-app-muted" label={wifiStatus} xalign={0} />
              </box>
              <button
                label={wifiEnabled((enabled) =>
                  enabled ? "Turn Wi-Fi off" : "Turn Wi-Fi on",
                )}
                sensitive={busy((isBusy) => !isBusy)}
                onClicked={() => setWifiRadio(!wifiEnabled.peek())}
              />
              <button
                label={busy((isBusy) => isBusy ? "Working…" : "Refresh")}
                sensitive={busy((isBusy) => !isBusy)}
                onClicked={refreshNetworks}
              />
            </box>
            <scrolledwindow vexpand>
              <box class="settings-app-network-list" orientation={Gtk.Orientation.VERTICAL} spacing={8}>
                <For each={networks}>
                  {(network) => {
                    const secured =
                      network.security !== "--" && network.security !== "";
                    return (
                      <box class="settings-app-network" spacing={10}>
                        <box orientation={Gtk.Orientation.VERTICAL} spacing={4} hexpand>
                          <label
                            class="settings-app-network-name"
                            label={`${network.inUse ? "●  " : ""}${network.ssid}`}
                            xalign={0}
                            ellipsize={Pango.EllipsizeMode.END}
                          />
                          <label
                            class="settings-app-muted"
                            label={`${network.signal}% signal · ${secured ? network.security : "Open network"}`}
                            xalign={0}
                          />
                        </box>
                        <button
                          label={network.inUse ? "Connected" : secured ? "Connect…" : "Connect"}
                          sensitive={busy((isBusy) => !isBusy && !network.inUse)}
                          tooltipText={secured ? "Secure password prompt opens in a terminal" : ""}
                          onClicked={() => connectToNetwork(network)}
                        />
                      </box>
                    );
                  }}
                </For>
              </box>
            </scrolledwindow>
            <label
              class="settings-app-section-title"
              label="Saved networks"
              xalign={0}
            />
            <scrolledwindow vexpand>
              <box class="settings-app-network-list" orientation={Gtk.Orientation.VERTICAL} spacing={8}>
                <For each={savedNetworks}>
                  {(profile) => (
                    <box class="settings-app-network" spacing={10}>
                      <box orientation={Gtk.Orientation.VERTICAL} spacing={4} hexpand>
                        <label
                          class="settings-app-network-name"
                          label={`${profile.active ? "●  " : ""}${profile.name}`}
                          xalign={0}
                          ellipsize={Pango.EllipsizeMode.END}
                        />
                        <label
                          class="settings-app-muted"
                          label={profile.autoConnect ? "Automatic connection enabled" : "Manual connection"}
                          xalign={0}
                        />
                      </box>
                      <button
                        label="Connect"
                        sensitive={createComputed(
                          () => !busy() && wifiEnabled() && !profile.active,
                        )}
                        onClicked={() => connectSavedNetwork(profile)}
                      />
                      <button
                        label={profile.autoConnect ? "Auto: on" : "Auto: off"}
                        sensitive={busy((isBusy) => !isBusy)}
                        tooltipText="Toggle automatic connection"
                        onClicked={() => toggleAutoConnect(profile)}
                      />
                    </box>
                  )}
                </For>
              </box>
            </scrolledwindow>
          </box>
          <box $type="named" name="focus" class="settings-app-focus">
            <FocusModes />
          </box>
          <box $type="named" name="tools" class="settings-app-tools">
            <box orientation={Gtk.Orientation.VERTICAL} spacing={8}>
              <label
                class="settings-app-muted"
                label="Manage and launch your existing custom actions. This does not install third-party plugins."
                wrap
                xalign={0}
              />
              <CustomScripts />
            </box>
          </box>
        </stack>
      </box>
    </window>
  );
}

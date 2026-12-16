import { createState, For } from "ags";
import { Astal, Gdk, Gtk } from "ags/gtk4";
import app from "ags/gtk4/app";
import { execAsync } from "ags/process";
import Pango from "gi://Pango";
import { getMonitorName } from "../utils/monitor";
import { globalSettings } from "../variables";
import CustomScripts from "./leftPanel/components/CustomScripts";
import SettingsWidget from "./leftPanel/components/SettingsWidget";

type SettingsPage = "desktop" | "wifi" | "tools";

type WifiNetwork = {
  inUse: boolean;
  ssid: string;
  signal: number;
  security: string;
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
  const [wifiStatus, setWifiStatus] = createState("Select Refresh to scan nearby networks.");
  const [busy, setBusy] = createState(false);

  const refreshNetworks = async () => {
    setBusy(true);
    setWifiStatus("Scanning for Wi-Fi networks…");
    try {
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
      setWifiStatus(
        parsed.length
          ? `${parsed.length} network${parsed.length === 1 ? "" : "s"} found`
          : "No networks found. Check that Wi-Fi is enabled.",
      );
    } catch (error) {
      setNetworks([]);
      setWifiStatus(`Wi-Fi scan failed. Is NetworkManager and nmcli available? ${error}`);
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

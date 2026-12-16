import app from "ags/gtk4/app";
import Bar, {
  activateState,
  barState,
  deactivateState,
  setBarState,
  toggleBarShown,
} from "./widgets/bar/Bar";
import BarHover from "./widgets/bar/BarHover";
import { getCssPath } from "./utils/scss";
import { logTime, logTimeWidget } from "./utils/time";
import { compileBinaries } from "./utils/gcc";
import RightPanelHover from "./widgets/rightPanel/RightPanelHover";
import RightPanel from "./widgets/rightPanel/RightPanel";
import LeftPanel from "./widgets/leftPanel/LeftPanel";
import LeftPanelHover from "./widgets/leftPanel/LeftPanelHover";
import WallpaperSwitcher from "./widgets/WallpaperSwitcher";
import AppLauncher from "./widgets/applauncher/AppLauncher";
import UserPanel from "./widgets/UserPanel";
import NotificationPopups from "./widgets/NotificationPopups";
import { createBinding, For, onCleanup, This } from "ags";
import Notifd from "gi://AstalNotifd";
import Hyprland from "gi://AstalHyprland";
import KeyStrokeVisualizer from "./widgets/KeyStrokeVisualizer";
import { leftPanelWidgetSelectors } from "./constants/widget.constants";
import { setGlobalSetting } from "./variables";
import { Gtk } from "ags/gtk4";
import AlwaysOnWidget from "./widgets/AlwaysOnWidget";
import WelcomeScreen from "./widgets/WelcomeScreen";
import WorkspaceOverview from "./widgets/WorkspaceOverview";
import NowCard from "./widgets/NowCard";
import SettingsApp from "./widgets/SettingsApp";
import { ensureAuthServerRunning } from "./utils/auth-session";
import { startFastfetchPinsSync } from "./services/fastfetch";
import { isRecording, toggleRecording } from "./services/record.service";
import { setSearchQuery } from "./widgets/bar/barStates/SearchBar";
const Notification = Notifd.get_default();
const hyprland = Hyprland.get_default();

const perMonitorDisplay = () => {
  const monitors = createBinding(app, "monitors");
  const createWidget = (Widget: any, monitor: any) => () => (
    <Widget
      monitor={monitor}
      setup={(self: any) => onCleanup(() => self.destroy())}
    />
  );
  const widgets = [
    Bar,
    BarHover,
    RightPanel,
    RightPanelHover,
    LeftPanel,
    LeftPanelHover,
    NotificationPopups,
    UserPanel,
    WallpaperSwitcher,
    AlwaysOnWidget,
    KeyStrokeVisualizer,
    WelcomeScreen,
    WorkspaceOverview,
    NowCard,
    SettingsApp,
  ];

  return (
    <For each={monitors}>
      {(monitor) => (
        <This this={app}>
          {(() => {
            const connector = monitor.get_connector()! as unknown as string;
            return widgets.map((Widget) =>
              logTimeWidget(connector, createWidget(Widget, monitor)),
            );
          })()}
        </This>
      )}
    </For>
  );
};

app.start({
  css: getCssPath(),
  main: () => {
    ensureAuthServerRunning();
    startFastfetchPinsSync();
    logTime("Compiling Binaries", () => compileBinaries());
    logTime("\tInitializing Per-Monitor Display", () => perMonitorDisplay());
  },
  async requestHandler(argv: string[], response: (response: string) => void) {
    const [cmd, arg, ...rest] = argv;
    const monitor = arg;

    const prefillLauncherInput = (window: any, value: string) => {
      const input = window?.entry as Gtk.TextView | Gtk.Entry | undefined;
      if (!input) return;

      if (
        "buffer" in input &&
        input.buffer &&
        "get_end_iter" in input.buffer &&
        "place_cursor" in input.buffer
      ) {
        const buffer = input.buffer as Gtk.TextBuffer;
        buffer.text = value;
        const iter = buffer.get_end_iter();
        buffer.place_cursor(iter);
        input.grab_focus();
        return;
      }

      if ("set_text" in input) {
        (input as Gtk.Entry).set_text(value);
        (input as Gtk.Entry).set_position(-1);
        (input as Gtk.Entry).grab_focus();
      }
    };

    if (cmd == "delete-notification") {
      const id = parseInt(arg);
      const notification = Notification.notifications.find((n) => n.id === id);
      if (notification) {
        notification.dismiss();
        response(`Notification ${id} dismissed.`);
      } else {
        response(`Notification ${id} not found.`);
      }
      return;
    } else if (cmd == "welcome") {
      const welcome = app.get_window(`welcome-${monitor}`) as any;
      if (welcome?.openWelcome) welcome.openWelcome();
      else welcome?.show();
      response("Welcome tour opened.");
      return;
    } else if (cmd == "overview") {
      const overview = app.get_window(`workspace-overview-${monitor}`) as any;
      if (overview?.openOverview) overview.openOverview();
      else overview?.show();
      response("Workspace overview opened.");
      return;
    } else if (cmd === "now") {
      const nowCard = app.get_window(`now-card-${monitor}`) as any;
      if (nowCard?.toggleNowCard) nowCard.toggleNowCard();
      else nowCard?.show();
      response("Desktop Now card toggled.");
      return;
    } else if (cmd === "settings") {
      const targetMonitor = monitor || hyprland.focusedMonitor?.name;
      const settings = targetMonitor
        ? (app.get_window(`settings-app-${targetMonitor}`) as any)
        : null;
      if (!settings) {
        response("Settings window not found.");
        return;
      }

      if (settings.openSettings) settings.openSettings();
      else {
        settings.show();
        settings.present();
      }
      response(`Settings opened on ${targetMonitor}.`);
      return;
    } else if (cmd == "clipboard") {
      activateState("search");
      setSearchQuery("cb ");
      response("Clipboard widget opened.");
      return;
    } else if (cmd == "emojis") {
      activateState("search");
      setSearchQuery("emoji ");
      response("Emoji picker opened.");
      return;
    } else if (cmd == "notes") {
      activateState("search");
      setSearchQuery("note ");
      response("Notes widget opened.");
      return;
    } else if (cmd == "apps") {
      activateState("search");
      setSearchQuery("apps ");
      response("Apps list opened.");
      return;
    }

    if (cmd == "screenrecord") {
      const state = await toggleRecording(arg as "now" | "area");
      response(`Recording ${state}.`);
      return;
    }

    if (cmd == "search") {
      if (barState.peek() === "search") {
        deactivateState("search");
      } else {
        activateState("search");
      }
      response("Search toggled.");
      return;
    }

    if (cmd == "bar") {
      toggleBarShown(monitor);
      response("Bar toggled.");
      return;
    }
    response("unknown command");
  },
});

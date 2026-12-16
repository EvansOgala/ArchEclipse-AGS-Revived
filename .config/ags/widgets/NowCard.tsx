import AstalMpris from "gi://AstalMpris";
import { Gtk, Astal, Gdk } from "ags/gtk4";
import app from "ags/gtk4/app";
import { createBinding, createComputed, createState, With } from "ags";
import GLib from "gi://GLib";
import Pango from "gi://Pango";
import { interval } from "ags/time";
import { getMonitorName } from "../utils/monitor";
import { notify } from "../utils/notification";
import { workspaceAmbienceClass } from "../services/workspace-ambience";
import {
  date_less,
  date_more,
  globalSettings,
  systemResourcesData,
  weatherData,
} from "../variables";
import Picture from "./Picture";

const mpris = AstalMpris.get_default();
const DEFAULT_COVER = `${GLib.get_home_dir()}/.config/ags/assets/player/player_default.png`;

const weatherSymbol = (code?: number) => {
  if (code === 0) return "󰖙";
  if (code === 1 || code === 2) return "󰖐";
  if (code === 3) return "󰖑";
  if (code != null && code >= 95) return "󰖓";
  if (code != null && code >= 71 && code <= 86) return "󰖘";
  if (code != null && ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)))
    return "󰖗";
  return "󰖙";
};

export default function NowCard({
  monitor,
  setup,
}: {
  monitor: Gdk.Monitor;
  setup: (self: Gtk.Window) => void;
}) {
  const monitorName = getMonitorName(monitor);
  const geometry = monitor.get_geometry();
  const cardWidth = globalSettings(({ ui }) =>
    Math.min(
      ui.scale.value * 33,
      Math.floor(geometry.width * 0.86) - ui.scale.value * 3.6,
    ),
  );
  const activePlayer = createComputed(() => {
    const players = createBinding(mpris, "players")();
    const ranked = players.map((player) => ({
      player,
      playing:
        createBinding(player, "playbackStatus")() ===
        AstalMpris.PlaybackStatus.PLAYING,
      title: createBinding(player, "title")(),
    }));
    return ranked.find(({ playing }) => playing)?.player ??
      ranked.find(({ title }) => !!title)?.player ??
      null;
  });
  const [timerRemaining, setTimerRemaining] = createState(0);
  const [calendarVisible, setCalendarVisible] = createState(false);
  let countdown: ReturnType<typeof interval> | null = null;

  const startTimer = (minutes: number) => {
    countdown?.cancel();
    const deadline = Date.now() + minutes * 60_000;
    setTimerRemaining(minutes * 60);
    countdown = interval(1000, () => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setTimerRemaining(remaining);
      if (remaining === 0) {
        countdown?.cancel();
        countdown = null;
        notify({ summary: "Timer complete", body: `${minutes}-minute timer finished.` });
      }
    });
  };

  const stopTimer = () => {
    countdown?.cancel();
    countdown = null;
    setTimerRemaining(0);
  };

  return (
    <window
      gdkmonitor={monitor}
      name={`now-card-${monitorName}`}
      namespace="now-card"
      application={app}
      class="now-card-window"
      visible={false}
      layer={Astal.Layer.OVERLAY}
      keymode={Astal.Keymode.ON_DEMAND}
      exclusivity={Astal.Exclusivity.IGNORE}
      anchor={Astal.WindowAnchor.TOP | Astal.WindowAnchor.RIGHT}
      marginTop={globalSettings(({ ui }) => Math.round(ui.scale.value * 1.8))}
      marginRight={globalSettings(({ ui }) => Math.round(ui.scale.value * 1.8))}
      $={(self) => {
        setup(self);
        self.connect("destroy", stopTimer);
        (self as any).toggleNowCard = () => {
          if (self.visible) self.hide();
          else {
            self.show();
            self.present();
          }
        };
      }}
    >
      <box
        class={createComputed(
          () => `now-card ${workspaceAmbienceClass()}`,
        )}
        orientation={Gtk.Orientation.VERTICAL}
        spacing={globalSettings(({ ui }) => Math.round(ui.scale.value * 1.4))}
        widthRequest={cardWidth}
      >
        <box class="now-card-heading" spacing={10}>
          <box orientation={Gtk.Orientation.VERTICAL} hexpand>
            <label class="now-card-eyebrow" label="YOUR DESKTOP, RIGHT NOW" xalign={0} />
            <label class="now-card-time" label={date_less} xalign={0} />
            <label class="now-card-date" label={date_more} xalign={0} />
          </box>
          <button
            class="now-card-close"
            label="×"
            tooltipText="Close"
            onClicked={() => app.get_window(`now-card-${monitorName}`)?.hide()}
          />
        </box>

        <box class="now-card-weather" spacing={10}>
          <label
            class="now-card-symbol"
            label={weatherData((weather) =>
              weatherSymbol(weather?.current.weather_code),
            )}
          />
          <label
            class="now-card-weather-text"
            label={weatherData((weather) =>
              weather
                ? `${weather.current.temp}${weather.current.temp_unit} · ${weather.city ?? "Local weather"}`
                : "Weather unavailable",
            )}
            xalign={0}
            hexpand
          />
        </box>

        <box class="now-card-productivity" orientation={Gtk.Orientation.VERTICAL} spacing={8}>
          <box spacing={8}>
            <label class="now-card-section" label="QUICK TIMER" xalign={0} hexpand />
            <label
              class="now-card-timer-status"
              label={timerRemaining((seconds) =>
                seconds > 0
                  ? `Running · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
                  : "Set a reminder",
              )}
              xalign={1}
            />
          </box>
          <box class="now-card-timer-controls" spacing={6}>
            {[5, 15, 30].map((minutes) => (
              <button
                label={`${minutes} min`}
                onClicked={() => startTimer(minutes)}
              />
            ))}
            <button
              label={calendarVisible((visible) => visible ? "Hide calendar" : "Calendar")}
              hexpand
              onClicked={() => setCalendarVisible(!calendarVisible.peek())}
            />
            <button
              class="now-card-timer-stop"
              label="×"
              tooltipText="Cancel timer"
              visible={timerRemaining((seconds) => seconds > 0)}
              onClicked={stopTimer}
            />
          </box>
          <revealer
            revealChild={calendarVisible}
            transitionType={Gtk.RevealerTransitionType.SLIDE_DOWN}
            transitionDuration={180}
          >
            <Gtk.Calendar
              class="now-card-calendar"
              canFocus={false}
              focusOnClick={false}
            />
          </revealer>
        </box>

        <box class="now-card-player" orientation={Gtk.Orientation.VERTICAL} spacing={10}>
          <label class="now-card-section" label="NOW PLAYING" xalign={0} />
          <With value={activePlayer}>
            {(player) =>
              player ? (
                <box spacing={12}>
                  <Picture
                    class="now-card-cover"
                    width={76}
                    height={76}
                    file={createBinding(player, "coverArt")((art) =>
                      art || DEFAULT_COVER,
                    )}
                  />
                  <box orientation={Gtk.Orientation.VERTICAL} spacing={5} hexpand>
                    <label
                      class="now-card-track"
                      label={createBinding(player, "title")((title) => title || "Unknown track")}
                      xalign={0}
                      ellipsize={Pango.EllipsizeMode.END}
                      maxWidthChars={28}
                    />
                    <label
                      class="now-card-artist"
                      label={createBinding(player, "artist")((artist) => artist || "Unknown artist")}
                      xalign={0}
                      ellipsize={Pango.EllipsizeMode.END}
                      maxWidthChars={28}
                    />
                    <box class="now-card-controls" spacing={8}>
                      <button
                        label="󰒮"
                        tooltipText="Previous track"
                        onClicked={() => player.previous()}
                      />
                      <button
                        label={createBinding(player, "playbackStatus")((status) =>
                          status === AstalMpris.PlaybackStatus.PLAYING ? "󰏤" : "󰐊",
                        )}
                        tooltipText="Play or pause"
                        onClicked={() => player.play_pause()}
                      />
                      <button
                        label="󰒭"
                        tooltipText="Next track"
                        onClicked={() => player.next()}
                      />
                    </box>
                  </box>
                </box>
              ) : (
                <label class="now-card-empty" label="Nothing playing at the moment" xalign={0} />
              )
            }
          </With>
        </box>

        <With value={systemResourcesData}>
          {(stats) => (
            <box class="now-card-system" spacing={8}>
              <label
                label={stats ? `CPU ${stats.cpuLoad.toFixed(0)}%` : "CPU —"}
                hexpand
                xalign={0}
              />
              <label
                label={stats ? `RAM ${stats.ramUsage.toFixed(0)}%` : "RAM —"}
                xalign={1}
              />
            </box>
          )}
        </With>

        <button
          class="now-card-settings"
          label="Open Settings"
          onClicked={() => {
            app.get_window(`settings-app-${monitorName}`)?.show();
            app.get_window(`settings-app-${monitorName}`)?.present();
          }}
        />
      </box>
    </window>
  );
}

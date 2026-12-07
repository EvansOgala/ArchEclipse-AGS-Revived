import { createState, createComputed, For, With } from "ags";
import { execAsync } from "ags/process";
import { monitorFile } from "ags/file";
import app from "ags/gtk4/app";
import { Gtk } from "ags/gtk4";
import { Astal } from "ags/gtk4";
import { notify } from "../utils/notification";
import {
  focusedWorkspace,
  globalSettings,
  setGlobalSetting,
} from "../variables";
import { getMonitorName } from "../utils/monitor";
import Picture from "./Picture";
import Gio from "gi://Gio";
import { Progress } from "./Progress";
import { timeout } from "ags/time";
import { Gdk } from "ags/gtk4";
import { formatKiloBytes } from "../utils/bytes";
import { readJson } from "../utils/json";
import GLib from "gi://GLib";
import Pango from "gi://Pango";

export function toThumbnailPath(file: string) {
  return file
    .replace("/.config/wallpapers/", "/.config/ags/cache/thumbnails/")
    .replace(/\.[^/.]+$/, ".jpg");
}

export default ({
  monitor,
  setup,
}: {
  monitor: Gdk.Monitor;
  setup: (self: Gtk.Window) => void;
}) => {
  const monitorName = getMonitorName(monitor)!;
  const [selectedWorkspaceId, setSelectedWorkspaceId] = createState<number>(1);

  // progress status
  const [progressStatus, setProgressStatus] = createState<
    "loading" | "error" | "success" | "idle"
  >("idle");

  const targetTypes = ["workspace", "sddm", "lockscreen"];
  const [targetType, setTargetType] = createState<string>("workspace");
  const [wallhavenMode, setWallhavenMode] = createState(false);
  const [wallhavenQuery, setWallhavenQuery] = createState("");
  const [wallhavenResults, setWallhavenResults] = createState<any[]>([]);
  const [wallhavenPage, setWallhavenPage] = createState(1);
  const [wallhavenLastPage, setWallhavenLastPage] = createState(1);
  const [wallhavenBusy, setWallhavenBusy] = createState(false);
  const [wallhavenDownloadId, setWallhavenDownloadId] = createState("");
  const wallhavenScript = `${GLib.get_home_dir()}/.config/ags/scripts/wallhaven.py`;
  const wallhavenDir = `${GLib.get_home_dir()}/.config/wallpapers/wallhaven`;
  let wallhavenRequestId = 0;
  const sortingOptions = ["date_added", "relevance", "random", "views", "favorites", "toplist"];
  const resolutionOptions = ["", "1280x720", "1920x1080", "2560x1440", "3840x2160"];
  const ratioOptions = ["", "16x9", "16x10", "21x9", "4x3", "1x1", "9x16"];
  const rowOptions = [1, 2, 3, 4];
  const tileSizeOptions = [192, 224, 256, 288, 320];

  function cycleSetting(key: "sorting" | "minimumResolution" | "aspectRatio" | "masonryRows" | "tileSize", options: (string | number)[]) {
    const current = globalSettings.peek().wallpaperSwitcher[key];
    const index = options.indexOf(current);
    const next = options[(index + 1 + options.length) % options.length];
    setGlobalSetting(`wallpaperSwitcher.${key}`, next);
  }

  const [wallpapers, setWallpapers] = createState<Record<string, string[]>>({});

  const selectedWallpapers = createComputed(() => {
    return (
      wallpapers()[
        globalSettings(({ wallpaperSwitcher }) => wallpaperSwitcher.category)()
      ] || []
    );
  });

  async function FetchWallpapers() {
    try {
      // Added await so that the function actually waits for the bash script to complete.
      const output = await execAsync(
        `bash ${GLib.get_home_dir()}/.config/ags/scripts/get-wallpapers.sh`,
      );
      const wallpapers = readJson(output);
      setWallpapers(wallpapers);
    } catch (err) {
      notify({ summary: "Error", body: String(err) });
      print("Error fetching wallpapers: " + String(err));
    }
  }

  const [currentWallpapers, setCurrentWallpapers] = createState<string[]>([]);

  async function FetchCurrentWallpapers(monitorName: string) {
    try {
      execAsync(
        `bash ${GLib.get_home_dir()}/.config/ags/scripts/get-wallpapers.sh --current ${monitorName}`,
      )
        .then((output) => {
          const wallpapers = JSON.parse(output).map((item: string) =>
            String(item),
          );
          setCurrentWallpapers(wallpapers);
        })
        .catch((err) => {
          notify({ summary: "Error", body: String(err) });
          print("Error fetching current wallpapers: " + String(err));
        });
    } catch (err) {
      notify({ summary: "Error", body: String(err) });
      print("Error fetching current wallpapers: " + String(err));
    }
  }

  async function searchWallhaven(page = 1) {
    const requestId = ++wallhavenRequestId;
    setWallhavenMode(true);
    setWallhavenPage(page);
    setWallhavenBusy(true);
    setProgressStatus("loading");
    try {
      const output = await execAsync([
        "python3",
        wallhavenScript,
        "--search",
        "--q",
        wallhavenQuery.peek().trim(),
        "--categories",
        "100",
        "--purity",
        "100",
        "--sorting",
        globalSettings.peek().wallpaperSwitcher.sorting || "date_added",
        "--atleast",
        globalSettings.peek().wallpaperSwitcher.minimumResolution || "",
        "--ratios",
        globalSettings.peek().wallpaperSwitcher.aspectRatio || "",
        "--page",
        String(page),
      ]);
      if (requestId !== wallhavenRequestId) return;
      const payload = JSON.parse(output);
      setWallhavenResults(Array.isArray(payload.data) ? payload.data : []);
      setWallhavenLastPage(Math.max(1, Number(payload.meta?.last_page) || 1));
      setProgressStatus("success");
    } catch (error) {
      if (requestId === wallhavenRequestId) {
        setWallhavenResults([]);
        setProgressStatus("error");
        notify({ summary: "Wallhaven search failed", body: String(error) });
      }
    } finally {
      if (requestId === wallhavenRequestId) setWallhavenBusy(false);
    }
  }

  async function applyWallpaperPath(wallpaper: string) {
    const command = {
      sddm: [
        "pkexec",
        "bash",
        "-c",
        'sed -i "s|^background=.*|background=$1|" /usr/share/sddm/themes/where_is_my_sddm_theme/theme.conf',
        "ags-wallpaper",
        wallpaper,
      ],
      lockscreen: [
        "bash",
        "-c",
        'mkdir -p "$HOME/.config/wallpapers/lockscreen" && cp -- "$1" "$HOME/.config/wallpapers/lockscreen/wallpaper"',
        "ags-wallpaper",
        wallpaper,
      ],
      workspace: [
        `${GLib.get_home_dir()}/.config/hypr/wallpaper-daemon/set-wallpaper.sh`,
        String(selectedWorkspaceId.peek()),
        monitorName,
        wallpaper,
      ],
    }[targetType.peek()];

    if (!command) throw new Error("Unknown wallpaper target");
    await execAsync(command);
    await FetchCurrentWallpapers(monitorName);
  }

  async function saveWallhavenWallpaper(item: any, apply: boolean) {
    if (!item || wallhavenDownloadId.peek() !== "") return;
    const filename = String(item.full || "").split("/").pop() || `${item.id}.jpg`;
    if (!/^[a-zA-Z0-9._-]+$/.test(filename)) {
      notify({ summary: "Wallhaven", body: "The wallpaper filename was invalid." });
      return;
    }
    setWallhavenDownloadId(item.id);
    setProgressStatus("loading");
    try {
      const output = await execAsync([
        "python3",
        wallhavenScript,
        "--download",
        String(item.id),
        "--dest",
        `${wallhavenDir}/${filename}`,
        "--full-url",
        String(item.full || ""),
      ]);
      const path = JSON.parse(output).path as string;
      await FetchWallpapers();
      if (apply) {
        await applyWallpaperPath(path);
        notify({ summary: "Wallpaper applied", body: String(item.id) });
      } else {
        notify({ summary: "Wallpaper saved", body: "Saved to the wallhaven folder." });
      }
      setProgressStatus("success");
    } catch (error) {
      setProgressStatus("error");
      notify({ summary: "Wallhaven download failed", body: String(error) });
    } finally {
      setWallhavenDownloadId("");
    }
  }

  // Main Display Component
  function Display() {
    const getCurrentWorkspaces = (
      <box>
        <With value={currentWallpapers}>
          {(wallpapers) => {
            return (
              <box
                hexpand={true}
                vexpand={true}
                halign={Gtk.Align.CENTER}
                spacing={10}
              >
                {wallpapers.map((wallpaper, workspaceId) => (
                  <button
                    class={focusedWorkspace((workspace) => {
                      const i = workspace?.id || 1;
                      return i === workspaceId + 1
                        ? "wallpaper-button focused"
                        : "wallpaper-button";
                    })}
                    css={wallpaper == "" ? "background-color: black" : ""}
                    onClicked={(self) => {
                      setTargetType("workspace");
                      setSelectedWorkspaceId(workspaceId + 1);
                    }}
                    tooltipMarkup={`Set wallpaper for <b>Workspace ${workspaceId + 1}</b>`}
                  >
                    {wallpaper == "" ? (
                      <label
                        class="no-wallpaper"
                        label="No Wallpaper"
                        halign={Gtk.Align.CENTER}
                        valign={Gtk.Align.CENTER}
                      />
                    ) : (
                      <Picture
                        class="wallpaper"
                        file={toThumbnailPath(wallpaper)}
                        info={[
                          String(workspaceId + 1),
                          wallpaper.split(".").pop() || "unknown",
                        ]}
                      ></Picture>
                    )}
                  </button>
                ))}
              </box>
            );
          }}
        </With>
      </box>
    );

    const allWallpapersDisplay = (
      <Gtk.ScrolledWindow
        visible={wallhavenMode((remote) => !remote)}
        hscrollbarPolicy={Gtk.PolicyType.ALWAYS}
        vscrollbarPolicy={Gtk.PolicyType.NEVER}
        heightRequest={globalSettings(({ wallpaperSwitcher }) => wallpaperSwitcher.masonryRows * (wallpaperSwitcher.tileSize + 8) + 16)}
        hexpand
      >
        <box halign={Gtk.Align.CENTER}>
          <Gtk.FlowBox
            class="all-wallpapers"
            orientation={Gtk.Orientation.VERTICAL}
            rowSpacing={8}
            columnSpacing={8}
            selectionMode={Gtk.SelectionMode.NONE}
            homogeneous={false}
            maxChildrenPerLine={globalSettings(({ wallpaperSwitcher }) => wallpaperSwitcher.masonryRows)}
            hexpand
          >
            <For each={selectedWallpapers}>
              {(wallpaper) => {
                const handleLeftClick = (self: Gtk.Button) => {
                  setProgressStatus("loading");
                  const target = targetType.peek();
                  const command = {
                    sddm: [
                      "pkexec",
                      "bash",
                      "-c",
                      `sed -i "s|^background=.*|background=${wallpaper}|" /usr/share/sddm/themes/where_is_my_sddm_theme/theme.conf`,
                    ],
                    lockscreen: [
                      "bash",
                      "-c",
                      `mkdir -p \$HOME/.config/wallpapers/lockscreen && cp "${wallpaper}" \$HOME/.config/wallpapers/lockscreen/wallpaper`,
                    ],
                    workspace: [
                      `${GLib.get_home_dir()}/.config/hypr/wallpaper-daemon/set-wallpaper.sh`,
                      String(selectedWorkspaceId.peek()),
                      String((self.get_root() as any).monitorName),
                      wallpaper,
                    ],
                  }[target];

                  execAsync(command!)
                    .then(() => {
                      FetchCurrentWallpapers(
                        (self.get_root() as any).monitorName,
                      );
                    })
                    .finally(() => {
                      setProgressStatus("success");
                    })
                    .catch((err) => {
                      setProgressStatus("error");
                      notify({ summary: "Error", body: String(err) });
                      throw err;
                    });
                };

                const handleRightClick = () => {
                  setProgressStatus("loading");
                  execAsync(
                    `bash -c "rm -f '${toThumbnailPath(
                      wallpaper,
                    )}' && rm -f '${wallpaper}'"`,
                  )
                    .then(() =>
                      notify({
                        summary: "Success",
                        body: "Wallpaper deleted successfully!",
                      }),
                    )
                    .catch((err) => {
                      setProgressStatus("error");
                      notify({ summary: "Error", body: String(err) });
                      throw err;
                    })
                    .finally(() => {
                      FetchWallpapers();
                      setProgressStatus("success");
                    });
                };

                const fileSize = (path: string) => {
                  const file = Gio.File.new_for_path(path);

                  try {
                    const info = file.query_info(
                      "standard::size",
                      Gio.FileQueryInfoFlags.NONE,
                      null,
                    );

                    const size = info.get_size(); // bytes
                    return formatKiloBytes(size / 1024); // convert to KB and format
                  } catch (e) {
                    // logError(e);
                    print("Error getting file size: " + String(e));
                    return "N/A";
                  }
                };

                return (
                  <button
                    class="wallpaper-button preview"
                    onClicked={handleLeftClick}
                    $={(self) => {
                      const gesture = new Gtk.GestureClick({
                        button: 3, // Right click only
                      });

                      gesture.connect("pressed", () => {
                        handleRightClick();
                      });

                      self.add_controller(gesture);
                    }}
                    tooltipMarkup={targetType(
                      (type) =>
                        "Click to set as <b>" +
                        type +
                        "</b> wallpaper.\nRight-click to delete." +
                        // get filename from path
                        `\n ${wallpaper.split("/").pop()}` +
                        // file size
                        `\n Size: ${fileSize(wallpaper)}`,
                    )}
                  >
                    <Picture
                      class="wallpaper"
                      file={toThumbnailPath(wallpaper)}
                      height={globalSettings(({ wallpaperSwitcher }) => wallpaperSwitcher.tileSize)}
                      width={globalSettings(({ wallpaperSwitcher }) => Math.round(wallpaperSwitcher.tileSize * 1.6))}
                      info={[wallpaper.split(".").pop() || "unknown"]}
                    ></Picture>
                  </button>
                ) as Gtk.Widget;
              }}
            </For>
          </Gtk.FlowBox>
        </box>
      </Gtk.ScrolledWindow>
    );

    const resetButton = (
      <button
        valign={Gtk.Align.CENTER}
        class="reload-wallpapers"
        label="󰑐"
        tooltipMarkup={`Reload <b>Wallpaper Daemon</b>`}
        onClicked={() => {
          setProgressStatus("loading");
          execAsync('bash -c "$HOME/.config/hypr/wallpaper-daemon/reload.sh"')
            .then(FetchWallpapers)
            .finally(() => setProgressStatus("success"))
            .catch((err) => {
              setProgressStatus("error");
              notify({ summary: "Error", body: String(err) });
            });
        }}
      />
    );

    const randomButton = (
      <button
        valign={Gtk.Align.CENTER}
        class="random-wallpaper"
        label=""
        tooltipMarkup={`Set a <b>Random</b> wallpaper`}
        onClicked={(self) => {
          setProgressStatus("loading");
          const randomWallpaper =
            selectedWallpapers.peek()[
              Math.floor(Math.random() * selectedWallpapers.peek().length)
            ];
          execAsync([
            `${GLib.get_home_dir()}/.config/hypr/wallpaper-daemon/set-wallpaper.sh`,
            String(selectedWorkspaceId.peek()),
            String((self.get_root() as any).monitorName),
            randomWallpaper,
          ])
            .finally(() => {
              FetchCurrentWallpapers((self.get_root() as any).monitorName);
              setProgressStatus("success");
            })
            .catch((err) => {
              setProgressStatus("error");
              notify({ summary: "Error", body: String(err) });
            });
        }}
      />
    );

    const targetButtons = (
      <box class="targets" hexpand={true} halign={Gtk.Align.CENTER}>
        {targetTypes.map((type) => (
          <togglebutton
            valign={Gtk.Align.CENTER}
            class={type}
            label={type}
            active={targetType((t) => t === type)}
            onToggled={({ active }) => {
              if (active) setTargetType(type);
            }}
          />
        ))}
      </box>
    );

    const selectedWorkspaceLabel = (
      <label
        class="selected-workspace"
        label={createComputed(
          () =>
            `Wallpaper -> ${targetType()} ${
              targetType() === "workspace" ? selectedWorkspaceId() : ""
            }`,
        )}
        $={(self) =>
          createComputed([selectedWorkspaceId, targetType]).subscribe(() => {
            self.add_css_class("ping");
            timeout(500, () => {
              self.remove_css_class("ping");
            });
          })
        }
      />
    );

    const addWallpaper = (
      <button
        label=""
        class="upload"
        tooltipMarkup={`Add a <b>New Custom Wallpaper</b>`}
        onClicked={async () => {
          setProgressStatus("loading");
          try {
            const filename = await execAsync(
              'zenity --file-selection --title="Select Wallpaper" --file-filter="Images (png, jpg, webp, gif, mp4) | *.png *.jpg *.jpeg *.webp *.gif *.mp4"',
            );

            if (!filename || filename.trim() === "") {
              setProgressStatus("idle");
              return;
            }

            const cleanPath = filename.trim();

            print(`Selected file path: ${cleanPath}`);

            const homeDir = GLib.get_home_dir();
            const targetDir = homeDir + "/.config/wallpapers/custom";
            const basename = cleanPath.split("/").pop() || "wallpaper";
            const targetPath = targetDir + "/" + basename;

            print(`Target directory: ${targetDir}`);
            print(`Target path: ${targetPath}`);

            await execAsync(`mkdir -p ${JSON.stringify(targetDir)}`);

            print(
              `About to copy ${JSON.stringify(cleanPath)} to ${JSON.stringify(targetPath)}`,
            );
            await execAsync(
              `cp -- ${JSON.stringify(cleanPath)} ${JSON.stringify(targetPath)}`,
            );
            print(`File copy completed`);

            // --- ADDED BLOCK: Force preview generation ---
            try {
              const thumbDir = homeDir + "/.config/ags/cache/thumbnails/custom";
              const thumbPath =
                thumbDir + "/" + basename.replace(/\.[^/.]+$/, ".jpg");
              await execAsync(`mkdir -p ${JSON.stringify(thumbDir)}`);

              // If it's a video, extract the first frame using ffmpeg. If it's an image, extract it using magick.
              if (cleanPath.toLowerCase().match(/\.(mp4|webm)$/)) {
                await execAsync(
                  `ffmpeg -i ${JSON.stringify(targetPath)} -vframes 1 -vf "scale=500:-1" -y ${JSON.stringify(thumbPath)}`,
                );
              } else {
                await execAsync(
                  `magick ${JSON.stringify(targetPath)} -resize "500x500^" -gravity center -extent 500x500 ${JSON.stringify(thumbPath)}`,
                );
              }
              print(`Thumbnail generated successfully at: ${thumbPath}`);
            } catch (thumbErr) {
              print(
                `Warning: Failed to generate thumbnail: ${String(thumbErr)}`,
              );
            }
            // --- END OF ADDED BLOCK ---

            notify({
              summary: "Success",
              body: "Wallpaper added successfully!",
            });

            setProgressStatus("success");

            await FetchWallpapers();

            timeout(2000, () => {
              setProgressStatus("idle");
            });
          } catch (err) {
            setProgressStatus("idle");

            const errorStr = String(err);
            if (!errorStr.includes("exit status 1")) {
              setProgressStatus("error");
              print(`Error adding wallpaper: ${errorStr}`);
              notify({
                summary: "Error",
                body: errorStr,
              });
            }
          }
        }}
      />
    );

    const displayColorScheme = (
      <box
        class="color-scheme"
        spacing={10}
        tooltipMarkup={`Dynamic Colors using <b>Pywal</b>`}
      >
        {/* from 1 to 7 */}
        {[1, 2, 3, 4, 5, 6, 7].map((color, index) => (
          <label
            label={""}
            class="color"
            css={`
              color: var(--color${color});
            `}
          ></label>
        ))}
      </box>
    );

    const categorySelector = (
      <menubutton class="category-selector" halign={Gtk.Align.CENTER}>
        <label
          label={wallhavenMode((remote) =>
            remote
              ? "Wallhaven · SFW"
              : globalSettings(({ wallpaperSwitcher }) => wallpaperSwitcher.category)(),
          )}
        />
        <popover>
          <With value={wallpapers}>
            {(wallpapers) => (
              <box
                orientation={Gtk.Orientation.VERTICAL}
                spacing={5}
                class={"popover"}
              >
                <button
                  class="category"
                  label="Wallhaven · SFW General"
                  onClicked={() => searchWallhaven(1)}
                />
                <button
                  class="category"
                  label="Local wallpapers"
                  onClicked={() => setWallhavenMode(false)}
                />
                {Object.keys(wallpapers).map((category) => (
                  <button
                    class={"category"}
                    label={category}
                    onClicked={() => {
                      setWallhavenMode(false);
                      setGlobalSetting("wallpaperSwitcher.category", category);
                    }}
                  />
                ))}
              </box>
            )}
          </With>
        </popover>
      </menubutton>
    );

    const wallhavenControls = (
      <box
        class="wallhaven-controls"
        visible={wallhavenMode((remote) => remote)}
        spacing={6}
        hexpand
      >
        <entry
          class="wallhaven-query"
          text={wallhavenQuery}
          placeholderText="Search Wallhaven (SFW general wallpapers)"
          hexpand
          onActivate={() => searchWallhaven(1)}
          $={(self) => {
            self.connect("changed", (entry) => setWallhavenQuery(entry.text));
          }}
        />
        <button
          class="wallhaven-filter"
          tooltipText="Cycle Wallhaven sort order"
          label={globalSettings(({ wallpaperSwitcher }) => wallpaperSwitcher.sorting)((value) => `Sort: ${value}`)}
          onClicked={() => { cycleSetting("sorting", sortingOptions); searchWallhaven(1); }}
        />
        <button
          class="wallhaven-filter"
          tooltipText="Cycle minimum image resolution"
          label={globalSettings(({ wallpaperSwitcher }) => wallpaperSwitcher.minimumResolution)((value) => value || "Any resolution")}
          onClicked={() => { cycleSetting("minimumResolution", resolutionOptions); searchWallhaven(1); }}
        />
        <button
          class="wallhaven-filter"
          tooltipText="Cycle aspect ratio"
          label={globalSettings(({ wallpaperSwitcher }) => wallpaperSwitcher.aspectRatio)((value) => value || "Any ratio")}
          onClicked={() => { cycleSetting("aspectRatio", ratioOptions); searchWallhaven(1); }}
        />
        <button
          class="wallhaven-search"
          label={wallhavenBusy((busy) => (busy ? "Searching…" : "Search"))}
          sensitive={wallhavenBusy((busy) => !busy)}
          onClicked={() => searchWallhaven(1)}
        />
        <button
          class="wallhaven-page"
          label="‹"
          tooltipText="Previous results"
          sensitive={createComputed(() => wallhavenPage() > 1 && !wallhavenBusy())}
          onClicked={() => searchWallhaven(Math.max(1, wallhavenPage.peek() - 1))}
        />
        <label
          class="wallhaven-page-label"
          label={createComputed(() => `${wallhavenPage()} / ${wallhavenLastPage()}`)}
        />
        <button
          class="wallhaven-page"
          label="›"
          tooltipText="Next results"
          sensitive={createComputed(() => wallhavenPage() < wallhavenLastPage() && !wallhavenBusy())}
          onClicked={() => searchWallhaven(Math.min(wallhavenLastPage.peek(), wallhavenPage.peek() + 1))}
        />
      </box>
    );

    const wallhavenDisplay = (
      <Gtk.ScrolledWindow
        class="wallhaven-results"
        visible={wallhavenMode((remote) => remote)}
        hscrollbarPolicy={Gtk.PolicyType.ALWAYS}
        vscrollbarPolicy={Gtk.PolicyType.NEVER}
        heightRequest={globalSettings(({ wallpaperSwitcher }) => wallpaperSwitcher.masonryRows * (wallpaperSwitcher.tileSize + 48) + 16)}
        hexpand
      >
        <Gtk.FlowBox
          class="wallhaven-results-row"
          orientation={Gtk.Orientation.VERTICAL}
          rowSpacing={8}
          columnSpacing={8}
          selectionMode={Gtk.SelectionMode.NONE}
          homogeneous={false}
          maxChildrenPerLine={globalSettings(({ wallpaperSwitcher }) => wallpaperSwitcher.masonryRows)}
        >
          <label
            visible={wallhavenBusy((busy) => busy)}
            class="wallhaven-empty"
            label="Searching Wallhaven…"
          />
          <label
            visible={createComputed(() => wallhavenResults().length === 0 && !wallhavenBusy())}
            class="wallhaven-empty"
            label="No results yet. Search for SFW general wallpapers."
          />
          <For each={wallhavenResults}>
            {(item) => (
              <button
                class="wallhaven-result"
                sensitive={wallhavenDownloadId((id) => id === "")}
                tooltipMarkup={`${item.id} · ${item.resolution} · click to download and apply; right-click to save`}
                onClicked={() => saveWallhavenWallpaper(item, true)}
                $={(self) => {
                  const rightClick = new Gtk.GestureClick({ button: 3 });
                  rightClick.connect("pressed", () => saveWallhavenWallpaper(item, false));
                  self.add_controller(rightClick);
                }}
              >
                <box orientation={Gtk.Orientation.VERTICAL} spacing={4}>
                  {item.thumbnail ? (
                    <Picture
                      class="wallhaven-thumbnail"
                      file={item.thumbnail}
                      height={globalSettings(({ wallpaperSwitcher }) => wallpaperSwitcher.tileSize)}
                      width={globalSettings(({ wallpaperSwitcher }) => {
                        const [width, height] = String(item.resolution || "16:9").split(/[:x]/).map(Number);
                        const ratio = width > 0 && height > 0 ? width / height : 16 / 9;
                        return Math.round(wallpaperSwitcher.tileSize * Math.min(2.4, Math.max(0.65, ratio)));
                      })}
                      info={[item.resolution || "Wallhaven", item.id]}
                    />
                  ) : (
                    <label
                      class="wallhaven-placeholder"
                      label="Preview unavailable"
                      valign={Gtk.Align.CENTER}
                    />
                  )}
                  <label
                    class="wallhaven-result-label"
                    label={wallhavenDownloadId((id) => id === item.id ? "Downloading…" : item.id)}
                    ellipsize={Pango.EllipsizeMode.END}
                  />
                </box>
              </button>
            )}
          </For>
        </Gtk.FlowBox>
      </Gtk.ScrolledWindow>
    );

    const actions = (
      <box
        class="actions"
        hexpand={true}
        halign={Gtk.Align.CENTER}
        spacing={10}
      >
        {targetButtons}
        {selectedWorkspaceLabel}
        {displayColorScheme}
        {categorySelector}
        {randomButton}
        {resetButton}
        {addWallpaper}
        <button
          class="gallery-setting"
          tooltipText="Change the number of wallpaper rows"
          label={globalSettings(({ wallpaperSwitcher }) => wallpaperSwitcher.masonryRows)((value) => `${value} rows`)}
          onClicked={() => cycleSetting("masonryRows", rowOptions)}
        />
        <button
          class="gallery-setting"
          tooltipText="Change wallpaper tile height"
          label={globalSettings(({ wallpaperSwitcher }) => wallpaperSwitcher.tileSize)((value) => `${value}px tiles`)}
          onClicked={() => cycleSetting("tileSize", tileSizeOptions)}
        />
        <Progress
          status={progressStatus}
          transitionType={Gtk.RevealerTransitionType.SWING_RIGHT}
        />
      </box>
    );

    return (
      <box
        class="wallpaper-switcher"
        orientation={Gtk.Orientation.VERTICAL}
        spacing={5}
      >
        {getCurrentWorkspaces}
        {actions}
        {wallhavenControls}
        {allWallpapersDisplay}
        {wallhavenDisplay}
      </box>
    );
  }
  return (
    <window
      gdkmonitor={monitor}
      namespace="wallpaper-switcher"
      name={`wallpaper-switcher-${monitorName}`}
      application={app}
      visible={false}
      keymode={Astal.Keymode.ON_DEMAND}
      exclusivity={Astal.Exclusivity.IGNORE}
      layer={Astal.Layer.OVERLAY}
      anchor={
        Astal.WindowAnchor.LEFT |
        Astal.WindowAnchor.BOTTOM |
        Astal.WindowAnchor.RIGHT
      }
      $={async (self) => {
        setup(self);
        (self as any).monitorName = monitorName;
        // Existing installs may have the earlier compact tile sizes saved.
        if (globalSettings.peek().wallpaperSwitcher.tileSize < 192) {
          setGlobalSetting("wallpaperSwitcher.tileSize", 192);
        }
        FetchWallpapers();
        FetchCurrentWallpapers(monitorName);

        // Initialize selected workspace
        focusedWorkspace.subscribe(() => {
          const workspace = focusedWorkspace.peek();
          if (workspace) {
            setSelectedWorkspaceId(workspace.id);
          }
        });
      }}
    >
      <Display />
    </window>
  );
};

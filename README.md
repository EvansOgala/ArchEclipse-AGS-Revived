<div align="center">

<img src=".github/assets/overview.png" alt="ArchEclipse Overview" width="100%"/>

<br/>

# ArchEclipse-AGS-Revived

**A production-grade Hyprland desktop environment — built from scratch, engineered for daily use.**

[![Discord](https://img.shields.io/badge/Discord-Join%20Server-5865F2?logo=discord&logoColor=white)](https://discord.gg/fMGt4vH6s5)

[![Arch Linux](https://img.shields.io/badge/Arch_Linux-1793D1?style=flat-square&logo=arch-linux&logoColor=white)](https://archlinux.org/)
[![Hyprland](https://img.shields.io/badge/Hyprland-blue?style=flat-square)](https://hyprland.org/)
[![GTK4](https://img.shields.io/badge/GTK4-4A86CF?style=flat-square&logo=gtk&logoColor=white)](https://gtk.org/)
[![Python](https://img.shields.io/badge/Python-3776AB?style=flat-square&logo=python&logoColor=white)](https://python.org/)
[![Stars](https://img.shields.io/github/stars/EvansOgala/ArchEclipse-AGS-Revived?style=social)](https://github.com/EvansOgala/ArchEclipse-AGS-Revived/stargazers)
[![Issues](https://img.shields.io/github/issues/EvansOgala/ArchEclipse-AGS-Revived?style=flat-square)](https://github.com/EvansOgala/ArchEclipse-AGS-Revived/issues)

</div>

---

## What Is This?

ArchEclipse is my personal, battle-tested desktop configuration for Arch Linux + Hyprland. It's a **fully integrated system** that I use daily for coding, trading, gaming, and general productivity.

Every component was written, tuned, and iterated on over real-world use. The result is a cohesive environment where the UI, system utilities, automation scripts, and visual theming all work as a single product — not a patchwork of borrowed configs.

The project spans multiple languages and layers of the stack:

| Layer                              | Technologies                          |
| ---------------------------------- | ------------------------------------- |
| **UI / Widgets**                   | GTK4, TypeScript, TSX (Ags framework) |
| **Automation & Tooling**           | Python 3, Bash                        |
| **Performance-Critical Utilities** | C                                     |
| **Compositor**                     | Hyprland (Wayland)                    |

---

## Architecture & Technical Highlights

### Architecture

```mermaid
graph TB
    subgraph Install["Setup & maintenance"]
        Installer["install.py / update.py<br/>Python installer"]
        Pacman["pacman/pkglist.txt<br/>package list"]
        Archeclipse["archeclipse CLI<br/>update wrapper"]
    end

    subgraph Hypr["Hyprland — window manager (Lua)"]
        HyprMain["hyprland.lua<br/>entry point"]
        HyprConfig["config/*.lua<br/>bind, animations, monitor,<br/>windowrule, gesture, input"]
        HyprScripts["scripts / scripts-c<br/>screenshot, screenrecord,<br/>hyprlock, wallpaper-loop"]
        WallpaperDaemon["wallpaper-daemon<br/>hyprpaper / mpvpaper"]
        Evremap["evremap<br/>key remapping service"]
    end

    subgraph AGS["AGS / Astal shell (GTK4 + TypeScript)"]
        App["app.tsx<br/>shell bootstrap"]

        subgraph BarSys["Bar system"]
            Bar["Bar.tsx<br/>state machine:<br/>compact/expanded/search/<br/>volume/brightness/recording"]
            CompactBar["CompactBar.tsx"]
            ExpandedBar["ExpandedBar.tsx"]
            SearchBar["SearchBar.tsx"]
            BarSub["sub-components<br/>Battery, Volume, Bandwidth,<br/>Brightness, Player, Recording"]
        end

        AppLauncher["AppLauncher.tsx<br/>Gtk.Popover launcher +<br/>QuickApps + AppHistory"]

        subgraph Panels["Side panels"]
            LeftPanel["LeftPanel.tsx<br/>Settings, ChatBot,<br/>BooruViewer, MangaViewer,<br/>KeyBinds, UserProfile"]
            RightPanel["RightPanel.tsx<br/>Calendar, Notifications,<br/>SystemResources, Crypto, Waifu"]
        end

        subgraph Core["Core layers"]
            Widgets["widgets/<br/>reusable TSX components"]
            Services["services/<br/>brightness, record,<br/>autoSwitchWorkspace"]
            Utils["utils/<br/>settings-sync, auth-session,<br/>color, icon, notification"]
            Classes["class/<br/>Supabase.class.tsx<br/>BooruImage.class.tsx"]
            Constants["constants/ + interfaces/<br/>typed config & API contracts"]
            SCSS["scss/<br/>bar, panel, widgets themes"]
        end

        subgraph NativeScripts["Native/companion scripts"]
            CLoops["*.c loops<br/>system-resources, bandwidth,<br/>keystroke visualizer"]
            PyScripts["*.py<br/>chatbot, booru, manga,<br/>crypto, auth-callback"]
            ShScripts["*.sh<br/>get-wallpapers, translate,<br/>get-keybinds, image-color"]
        end
    end

    subgraph Backend["External services"]
        Supabase[("Supabase<br/>auth + RLS + settings sync")]
        APIs[("Booru / manga / crypto /<br/>weather / chatbot APIs")]
    end

    Installer --> Pacman
    Installer --> HyprMain
    Archeclipse --> Installer

    HyprMain --> HyprConfig
    HyprConfig --> HyprScripts
    HyprConfig --> WallpaperDaemon
    HyprConfig --> Evremap
    HyprMain -- "spawns/execs" --> App

    App --> BarSys
    App --> AppLauncher
    App --> Panels
    App --> Core

    Bar --> CompactBar
    Bar --> ExpandedBar
    Bar --> SearchBar
    Bar --> BarSub
    SearchBar -.->|opens| AppLauncher

    Widgets --> Core
    LeftPanel --> Widgets
    RightPanel --> Widgets
    BarSys --> Widgets

    Core --> NativeScripts
    Utils --> Classes
    Classes -->|"auth, settings sync"| Supabase
    NativeScripts -->|"HTTP calls"| APIs

    SCSS -.->|styles| App

    classDef install fill:#EEEDFE,stroke:#534AB7,color:#26215C
    classDef hypr fill:#E1F5EE,stroke:#0F6E56,color:#04342C
    classDef ags fill:#FAECE7,stroke:#993C1D,color:#4A1B0C
    classDef core fill:#E6F1FB,stroke:#185FA5,color:#042C53
    classDef ext fill:#FAEEDA,stroke:#854F0B,color:#412402

    class Installer,Pacman,Archeclipse install
    class HyprMain,HyprConfig,HyprScripts,WallpaperDaemon,Evremap hypr
    class App,Bar,CompactBar,ExpandedBar,SearchBar,BarSub,AppLauncher,LeftPanel,RightPanel ags
    class Widgets,Services,Utils,Classes,Constants,SCSS,CLoops,PyScripts,ShScripts core
    class Supabase,APIs ext
```

### Dynamic Theming Engine

A custom pipeline generates a full system color scheme from the active wallpaper at runtime using [Cwal](https://github.com/nitinbhat972/cwal) a custom C implementation of PyWal (10-50x faster, zero Python overhead) that generates a full color scheme at runtime. Colors propagate automatically to GTK4 widgets, terminal, and all UI components. No manual color editing required — ever.

- Per-workspace wallpaper assignment with both static and animated (video) support
- Search SFW general wallpapers from Wallhaven in the wallpaper picker
- Global light/dark mode toggle with instant application across the entire environment
- Color changes hot-reload without restarting any component

### GTK4 Widget System (TypeScript/TSX)

All shell UI is built with the **Ags GTK4 v3** framework — replacing prior Eww and Ags GTK3 implementations. Widgets are written in TypeScript with TSX, enabling type-safe, component-based UI development that mirrors modern web frontend workflows.

The bar is fully modular — widgets are swappable at runtime. Current slots include:

- Workspace overview with live thumbnails
- Full workspace grid with keyboard navigation and drag-to-move
- Network bandwidth monitor
- Weather integration
- Media player (MPRIS)
- System tray
- Quick settings for volume, brightness, theme, and Do Not Disturb, with fork update status and an updater shortcut
- Audio-reactive, album-art-tinted media glow and a desktop Now card for music, weather, calendar, quick timers, and system status
- A standalone Settings app for desktop/bar configuration, Focus Modes, NetworkManager Wi-Fi radio and saved profiles, and existing custom actions
- Workspace-specific palette accents that softly respond to music, plus more consistent wallpaper-derived theme colors
- Notification popups
- Live crypto price display
- First-run guided tour with a shortcut reference

The standalone Settings app opens from the bar's quick controls. Its Wi-Fi page
uses NetworkManager's `nmcli`; protected networks prompt for credentials in a
terminal rather than exposing the password in a process argument. The Tools &
Extensions page manages the existing custom actions and does not load
third-party plugins. The Settings window adapts to the configured UI scale and
stays within the active monitor's available space; the Now card also follows
the configured scale. Focus Mode workspace assignments are optional and stored
locally; only explicitly assigned workspaces trigger automatic mode changes.

### Application Launcher (Rofi Replacement)

A custom-built launcher written in GTK4/TS replacing Rofi entirely, with built-in support for:

- App launching with fuzzy search
- Clipboard history browser
- Emoji picker
- Inline arithmetic evaluation
- URL forwarding to default browser
- Arbitrary custom command execution

### Panels

**Right Panel** — Configurable layout with swappable widgets: media player, notification history, calendar, script runner, crypto portfolio viewer, and an anime image viewer powered by the [Danbooru](https://danbooru.donmai.us) and [Gelbooru](https://gelbooru.com) APIs.

The scheduled task widget uses per-user systemd timers for daily and one-time commands, so schedules keep running after the panel closes.

**Left Panel** — Power-user tools: an integrated chatbot (multi-API), a booru image browser, a manga reader ([MangaDex](https://mangadex.org/) API, WIP), live keybinds reference, and a Hyprland/Ags settings panel.

### Installer & Updater

The entire configuration deploys via a single command using a Python-based installer that handles dependency resolution, git-based dotfile deployment, and package management automatically. Post-install, the environment stays up to date with a single `archeclipse` command.

---

## Workspace Layout

| Workspace      | Assigned Application |
| -------------- | -------------------- |
| W2             | Browser              |
| W4             | Spotify              |
| W5             | Btop                 |
| W6             | Discord              |
| W7             | Steam / Lutris       |
| W10            | Games                |
| W1, W3, W8, W9 | General purpose      |

Applications launch automatically into their designated workspaces at login.

---

## Installation

**Requirements:** Arch Linux (or Arch-based), Hyprland configured and working, Python 3.

> All other dependencies are installed automatically by the installer.

### One-line Install

```bash
python3 <(curl -fsSL https://raw.githubusercontent.com/EvansOgala/ArchEclipse-AGS-Revived/refs/heads/main/.config/hypr/maintenance/install.py)
```

### Update

```bash
archeclipse
```

---

## Configuration Tips

- **User avatar:** `$HOME/.face.icon`
- **Wallpaper picker:** `SUPER + W`
- **Custom wallpapers:** `$HOME/.config/wallpapers/custom`
- **Custom Hyprland config:** `$HOME/.config/hypr/configs/custom`
- **Laptop users:** Install `upower` for battery monitoring
- **Full keybinds reference:** [bind.lua](https://github.com/EvansOgala/ArchEclipse-AGS-Revived/blob/main/.config/hypr/config/bind.lua) or via the Left Panel in-environment

---

## Roadmap

- [ ] Per-component tutorials and documentation _(in progress)_
- [ ] Gaming performance optimization _(in progress)_
- [ ] Continuous polish and refinement _(ongoing)_

Issues, suggestions, and feature requests are always welcome — [open one here](https://github.com/EvansOgala/ArchEclipse-AGS-Revived/issues).

---

## Visuals

### Application Launcher

![Application Launcher](.github/assets/app-launcher.png)

### Right Panel — Configurable Layouts

| Layout A                                                  | Layout B                                                  |
| --------------------------------------------------------- | --------------------------------------------------------- |
| ![Right Panel 1](.github/assets/right-panel-layout-1.png) | ![Right Panel 2](.github/assets/right-panel-layout-2.png) |

### Left Panel

| Chatbot                                           | Booru Viewer                                    |
| ------------------------------------------------- | ----------------------------------------------- |
| ![Chatbot](.github/assets/left-panel-chatbot.png) | ![Booru](.github/assets/left-panel-booru-1.png) |

| Settings                                            | Keybinds                                            |
| --------------------------------------------------- | --------------------------------------------------- |
| ![Settings](.github/assets/left-panel-settings.png) | ![Keybinds](.github/assets/left-panel-keybinds.png) |

### Wallpaper Switcher

![Wallpaper Switcher](.github/assets/wallpaper-switcher.png)

### Workspace Overview

![Workspace Overview](.github/assets/workspace-overview.gif)

### Theme Switching

| Dark Mode                              | Light Mode                               |
| -------------------------------------- | ---------------------------------------- |
| ![Dark](.github/assets/dark-theme.png) | ![Light](.github/assets/light-theme.png) |

### Keystroke Visualizer _(optional)_

![Keystroke Visualizer](.github/assets/keystroke-visualizer.gif)

### User Panel

![User Panel](.github/assets/user-panel.gif)

Credits to AymanLyesri for the original archived ArchEclipse-AGS project.

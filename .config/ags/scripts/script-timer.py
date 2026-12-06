#!/usr/bin/env python3
"""Manage persistent per-user scheduled tasks for the AGS panel."""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

TASK_ID = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
STATE_DIR = Path.home() / ".local/state/archeclipse/script-timer"
TASKS_FILE = STATE_DIR / "tasks.json"
LEGACY_FILE = Path.home() / ".config/ags/cache/script-timer/tasks.json"
UNIT_DIR = Path.home() / ".config/systemd/user"
SCRIPT_PATH = Path(__file__).resolve()


def run_systemctl(*args: str, check: bool = True) -> subprocess.CompletedProcess[str]:
    result = subprocess.run(
        ["systemctl", "--user", *args],
        text=True,
        capture_output=True,
        check=False,
    )
    if check and result.returncode:
        detail = result.stderr.strip() or result.stdout.strip() or "systemctl failed"
        raise RuntimeError(detail)
    return result


def read_tasks() -> list[dict[str, Any]]:
    source = TASKS_FILE if TASKS_FILE.exists() else LEGACY_FILE
    try:
        raw = json.loads(source.read_text(encoding="utf-8")) if source.exists() else []
    except (OSError, json.JSONDecodeError) as error:
        raise RuntimeError(f"Could not read scheduled tasks: {error}") from error
    if not isinstance(raw, list):
        raise RuntimeError("Scheduled task data must be a list")

    tasks: list[dict[str, Any]] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        task_id = str(item.get("id", ""))
        name = str(item.get("name", "")).strip()[:80]
        command = str(item.get("command", "")).strip()[:4096]
        task_time = str(item.get("time", ""))
        repeat = item.get("repeat")
        if repeat not in ("daily", "once"):
            repeat = "daily" if item.get("type", True) else "once"
        if not TASK_ID.fullmatch(task_id) or not name or not command:
            continue
        if not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", task_time):
            continue
        next_run = item.get("nextRun")
        tasks.append({
            "id": task_id,
            "name": name,
            "command": command,
            "time": task_time,
            "repeat": repeat,
            "active": bool(item.get("active", True)),
            "nextRun": int(next_run) if repeat == "once" and isinstance(next_run, (int, float)) else next_run_ms(task_time),
        })

    if source == LEGACY_FILE and tasks:
        write_tasks(tasks)
        for task in tasks:
            install_task(task)
        run_systemctl("daemon-reload")
        for task in tasks:
            set_task_active(task, task["active"])
    return tasks


def write_tasks(tasks: list[dict[str, Any]]) -> None:
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    temporary = TASKS_FILE.with_suffix(".tmp")
    temporary.write_text(json.dumps(tasks, indent=2) + "\n", encoding="utf-8")
    temporary.replace(TASKS_FILE)


def next_run_ms(task_time: str) -> int:
    hour, minute = map(int, task_time.split(":"))
    now = dt.datetime.now().astimezone()
    upcoming = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if upcoming <= now:
        upcoming += dt.timedelta(days=1)
    return int(upcoming.timestamp() * 1000)


def unit_quote(value: str) -> str:
    escaped = value.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")
    return f'"{escaped}"'


def unit_name(task: dict[str, Any]) -> str:
    return f"archeclipse-script-task-{task['id']}"


def install_task(task: dict[str, Any]) -> None:
    UNIT_DIR.mkdir(parents=True, exist_ok=True)
    base = unit_name(task)
    service = UNIT_DIR / f"{base}.service"
    timer = UNIT_DIR / f"{base}.timer"
    runner = " ".join(unit_quote(arg) for arg in ("/usr/bin/python3", str(SCRIPT_PATH), "run", task["id"]))
    session_environment = "".join(
        f"Environment={unit_quote(f'{key}={os.environ[key]}')}\n"
        for key in (
            "PATH",
            "WAYLAND_DISPLAY",
            "DISPLAY",
            "DBUS_SESSION_BUS_ADDRESS",
            "XDG_CURRENT_DESKTOP",
        )
        if os.environ.get(key)
    )
    service.write_text(
        "[Unit]\n"
        f"Description=ArchEclipse task: {task['name']}\n\n"
        "[Service]\nType=oneshot\n"
        f"WorkingDirectory={unit_quote(str(Path.home()))}\n"
        f"{session_environment}"
        f"ExecStart={runner}\n",
        encoding="utf-8",
    )

    if task["repeat"] == "daily":
        calendar = f"*-*-* {task['time']}:00"
        persistent = "true"
    else:
        timestamp = dt.datetime.fromtimestamp(task["nextRun"] / 1000).astimezone()
        calendar = timestamp.strftime("%Y-%m-%d %H:%M:%S")
        persistent = "true"

    timer.write_text(
        "[Unit]\n"
        f"Description=Schedule for ArchEclipse task: {task['name']}\n\n"
        "[Timer]\n"
        f"OnCalendar={calendar}\nAccuracySec=1s\nPersistent={persistent}\nUnit={base}.service\n\n"
        "[Install]\nWantedBy=timers.target\n",
        encoding="utf-8",
    )


def set_task_active(task: dict[str, Any], active: bool) -> None:
    action = "enable" if active else "disable"
    run_systemctl(action, "--now", f"{unit_name(task)}.timer")
    task["active"] = active


def save_task(args: argparse.Namespace) -> None:
    if not TASK_ID.fullmatch(args.id):
        raise RuntimeError("Invalid task ID")
    name = args.name.strip()
    command = args.command.strip()
    if not name or len(name) > 80 or any(ord(char) < 32 for char in name):
        raise RuntimeError("Task name must contain 1 to 80 characters")
    if not command or len(command) > 4096:
        raise RuntimeError("Command must contain 1 to 4096 characters")
    if not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", args.time):
        raise RuntimeError("Use a valid 24-hour time, such as 08:30")

    tasks = [task for task in read_tasks() if task["id"] != args.id]
    task = {
        "id": args.id,
        "name": name,
        "command": command,
        "time": args.time,
        "repeat": args.repeat,
        "active": True,
        "nextRun": next_run_ms(args.time),
    }
    run_systemctl("disable", "--now", f"{unit_name(task)}.timer", check=False)
    install_task(task)
    write_tasks([task, *tasks])
    run_systemctl("daemon-reload")
    set_task_active(task, True)


def delete_task(task_id: str) -> None:
    tasks = read_tasks()
    task = next((item for item in tasks if item["id"] == task_id), None)
    if task is None:
        return
    run_systemctl("disable", "--now", f"{unit_name(task)}.timer", check=False)
    for suffix in (".timer", ".service"):
        (UNIT_DIR / f"{unit_name(task)}{suffix}").unlink(missing_ok=True)
    write_tasks([item for item in tasks if item["id"] != task_id])
    run_systemctl("daemon-reload")


def run_task(task_id: str) -> int:
    if not TASK_ID.fullmatch(task_id):
        raise RuntimeError("Invalid task ID")
    tasks = read_tasks()
    task = next((item for item in tasks if item["id"] == task_id), None)
    if task is None:
        raise RuntimeError("Scheduled task no longer exists")

    result = subprocess.run(["/bin/bash", "-c", task["command"]], check=False)
    notify = shutil.which("notify-send")
    if notify:
        status = "completed" if result.returncode == 0 else "failed"
        subprocess.run([notify, "Scheduled task", f"{task['name']} {status}"], check=False)

    if task["repeat"] == "once":
        run_systemctl("disable", f"{unit_name(task)}.timer", check=False)
        for suffix in (".timer", ".service"):
            (UNIT_DIR / f"{unit_name(task)}{suffix}").unlink(missing_ok=True)
        write_tasks([item for item in tasks if item["id"] != task_id])
        run_systemctl("daemon-reload", check=False)
    return result.returncode


def main() -> int:
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="action", required=True)
    commands.add_parser("list")
    save = commands.add_parser("save")
    save.add_argument("--id", required=True)
    save.add_argument("--name", required=True)
    save.add_argument("--time", required=True)
    save.add_argument("--repeat", choices=("daily", "once"), required=True)
    save.add_argument("--command", required=True)
    toggle = commands.add_parser("toggle")
    toggle.add_argument("--id", required=True)
    toggle.add_argument("--active", choices=("true", "false"), required=True)
    remove = commands.add_parser("delete")
    remove.add_argument("--id", required=True)
    execute = commands.add_parser("run")
    execute.add_argument("task_id")
    args = parser.parse_args()

    try:
        if args.action == "list":
            print(json.dumps(read_tasks()))
        elif args.action == "save":
            save_task(args)
            print(json.dumps(read_tasks()))
        elif args.action == "toggle":
            tasks = read_tasks()
            task = next((item for item in tasks if item["id"] == args.id), None)
            if task is None:
                raise RuntimeError("Scheduled task not found")
            set_task_active(task, args.active == "true")
            write_tasks(tasks)
            print(json.dumps(tasks))
        elif args.action == "delete":
            delete_task(args.id)
            print(json.dumps(read_tasks()))
        else:
            return run_task(args.task_id)
    except (OSError, RuntimeError, subprocess.SubprocessError) as error:
        print(str(error), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

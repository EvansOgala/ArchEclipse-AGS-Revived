import { Gtk } from "ags/gtk4";
import { Accessor, createState, For, With } from "ags";
import { execAsync } from "ags/process";
import { globalTransition } from "../../../variables";
import { notify } from "../../../utils/notification";
import { Eventbox } from "../../Custom/Eventbox";
import GLib from "gi://GLib";
import Pango from "gi://Pango";

interface ScriptTask {
  id: string;
  name: string;
  command: string;
  time: string;
  repeat: "daily" | "once";
  active: boolean;
  nextRun: number;
}

const helperPath = `${GLib.get_home_dir()}/.config/ags/scripts/script-timer.py`;
const [scriptTasks, setScriptTasks] = createState<ScriptTask[]>([]);
const [showAddForm, setShowAddForm] = createState(false);
const [editingTask, setEditingTask] = createState<ScriptTask | null>(null);

const predefinedCommands = [
  { label: "🔔 Send notification", command: "notify-send 'Timer' 'Scheduled task ran'" },
  { label: "🔒 Lock screen", command: "hyprlock" },
];

async function runHelper(args: string[]): Promise<ScriptTask[]> {
  const output = await execAsync(["python3", helperPath, ...args]);
  const tasks = JSON.parse(output) as ScriptTask[];
  setScriptTasks(tasks);
  return tasks;
}

async function refreshTasks() {
  try {
    await runHelper(["list"]);
  } catch (error) {
    notify({
      summary: "Scheduled Tasks",
      body: error instanceof Error ? error.message : String(error),
    });
  }
}

async function updateTasks(args: string[], action: string): Promise<boolean> {
  try {
    await runHelper(args);
    notify({ summary: "Scheduled Tasks", body: action });
    return true;
  } catch (error) {
    notify({
      summary: "Scheduled Tasks",
      body: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

const TaskForm = ({
  task,
  onCancel,
}: {
  task?: ScriptTask;
  onCancel: () => void;
}) => {
  const [nameEntry, setNameEntry] = createState(task?.name || "");
  const [timeEntry, setTimeEntry] = createState(task?.time || "12:00");
  const [daily, setDaily] = createState(task?.repeat !== "once");
  const [commandEntry, setCommandEntry] = createState(task?.command || "");

  const saveTask = async () => {
    const id = task?.id || GLib.uuid_string_random();
    const saved = await updateTasks(
      [
        "save",
        `--id=${id}`,
        `--name=${nameEntry.get().trim()}`,
        `--time=${timeEntry.get().trim()}`,
        `--repeat=${daily.get() ? "daily" : "once"}`,
        `--command=${commandEntry.get().trim()}`,
      ],
      task ? "Task updated" : "Task scheduled",
    );
    if (saved) {
      setShowAddForm(false);
      setEditingTask(null);
    }
  };

  return (
    <box class="form-container" orientation={Gtk.Orientation.VERTICAL} spacing={8}>
      <entry
        text={nameEntry}
        placeholderText="Task name"
        $={(self) => {
          self.connect("changed", (entry) => setNameEntry(entry.text));
        }}
      />
      <entry
        text={timeEntry}
        placeholderText="Time (24-hour, HH:MM)"
        maxLength={5}
        $={(self) => {
          self.connect("changed", (entry) => setTimeEntry(entry.text));
        }}
      />
      <entry
        text={commandEntry}
        placeholderText="Command to run as your user"
        $={(self) => {
          self.connect("changed", (entry) => setCommandEntry(entry.text));
        }}
      />
      <label
        class="task-help"
        xalign={0}
        wrap
        label="Commands run without an interactive password prompt. Review the command before scheduling it."
      />
      <box class="suggestions" orientation={Gtk.Orientation.VERTICAL} spacing={3}>
        {predefinedCommands.map((preset) => (
          <button
            class="suggestion"
            label={preset.label}
            onClicked={() => setCommandEntry(preset.command)}
          />
        ))}
      </box>
      <box class="task-type-selector" spacing={8}>
        <togglebutton
          label="Daily"
          active={daily((value) => value)}
          onToggled={(self) => {
            if (self.active) setDaily(true);
          }}
        />
        <togglebutton
          label="One-time"
          active={daily((value) => !value)}
          onToggled={(self) => {
            if (self.active) setDaily(false);
          }}
        />
      </box>
      <box class="form-actions" spacing={8}>
        <button
          class="success"
          label={task ? "✓ Update" : "+ Schedule"}
          onClicked={saveTask}
          hexpand
        />
        <button class="danger" label="✕ Cancel" onClicked={onCancel} />
      </box>
    </box>
  );
};

const TaskItem = ({ task }: { task: ScriptTask }) => {
  const [isHovered, setIsHovered] = createState(false);
  const scheduleLabel = () => {
    if (task.repeat === "daily") return `Daily · ${task.time}`;
    const date = new Date(task.nextRun);
    return `Once · ${date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`;
  };

  return (
    <Eventbox
      class="task-eventbox"
      onHover={() => setIsHovered(true)}
      onHoverLost={() => setIsHovered(false)}
    >
      <box
        class={`task ${task.active ? "active" : "inactive"}`}
        orientation={Gtk.Orientation.VERTICAL}
        spacing={6}
      >
        <box class="task-header" spacing={5}>
          <box class="task-info" orientation={Gtk.Orientation.VERTICAL} hexpand>
            <label class="task-name" label={task.name} xalign={0} />
            <label class="task-schedule" label={scheduleLabel()} xalign={0} />
          </box>
          <revealer
            revealChild={isHovered}
            transitionType={Gtk.RevealerTransitionType.SLIDE_LEFT}
            transitionDuration={globalTransition}
          >
            <box class="task-actions" spacing={4}>
              <togglebutton
                class={task.active ? "success" : "danger"}
                active={task.active}
                label={task.active ? "●" : "○"}
                onToggled={(self) =>
                  updateTasks(
                    ["toggle", `--id=${task.id}`, `--active=${self.active}`],
                    self.active ? "Task enabled" : "Task paused",
                  )
                }
              />
              <button
                label="✏"
                onClicked={() => {
                  setEditingTask(task);
                  setShowAddForm(true);
                }}
              />
              <button
                label="✕"
                onClicked={() => updateTasks(["delete", `--id=${task.id}`], "Task removed")}
              />
            </box>
          </revealer>
        </box>
        <label
          class="task-command"
          label={task.command.length > 60 ? `${task.command.slice(0, 59)}…` : task.command}
          xalign={0}
          ellipsize={Pango.EllipsizeMode.END}
        />
      </box>
    </Eventbox>
  );
};

const ScriptTimer = ({
  className,
}: {
  className?: string | Accessor<string>;
}) => {
  const toggleForm = () => {
    setEditingTask(null);
    setShowAddForm(!showAddForm.get());
  };

  return (
    <box
      class={`script-timer module ${className ?? ""}`}
      orientation={Gtk.Orientation.VERTICAL}
      spacing={5}
      $={refreshTasks}
    >
      <box class="header">
        <label class="title" label="Scheduled Tasks" hexpand halign={Gtk.Align.START} />
        <button
          class="add-btn"
          label={showAddForm((show) => (show ? "✕" : "+"))}
          onClicked={toggleForm}
        />
      </box>
      <label
        class="task-help"
        xalign={0}
        wrap
        label="Runs through your user systemd service, even after the panel closes."
      />
      <revealer
        revealChild={showAddForm}
        transitionType={Gtk.RevealerTransitionType.SWING_DOWN}
        transitionDuration={globalTransition}
      >
        <With value={editingTask}>
          {(task) => (
            <TaskForm
              task={task || undefined}
              onCancel={() => {
                setShowAddForm(false);
                setEditingTask(null);
              }}
            />
          )}
        </With>
      </revealer>
      <scrolledwindow class="task-list" vexpand>
        <box orientation={Gtk.Orientation.VERTICAL} spacing={5}>
          <label
            visible={scriptTasks((tasks) => tasks.length === 0)}
            class="task-help"
            label="No scheduled tasks yet."
          />
          <For each={scriptTasks}>{(task) => <TaskItem task={task} />}</For>
        </box>
      </scrolledwindow>
    </box>
  );
};

export default ScriptTimer;

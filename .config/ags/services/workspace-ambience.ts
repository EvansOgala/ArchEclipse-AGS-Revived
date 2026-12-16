import AstalMpris from "gi://AstalMpris";
import { createBinding, createComputed } from "ags";
import { cavaEnergy } from "../widgets/Cava";
import { focusedWorkspace } from "../variables";

const mpris = AstalMpris.get_default();

const isMediaPlaying = createComputed(() => {
  const players = createBinding(mpris, "players")();
  return players.some(
    (player) =>
      createBinding(player, "playbackStatus")() ===
      AstalMpris.PlaybackStatus.PLAYING,
  );
});

export const workspaceAmbienceClass = createComputed(() => {
  const workspaceId = Math.abs(focusedWorkspace()?.id ?? 1);
  const paletteIndex = ((Math.max(1, workspaceId) - 1) % 6) + 1;
  const energy = isMediaPlaying() ? cavaEnergy() : 0;
  const intensity =
    energy >= 0.45 ? "ambience-high" : energy >= 0.16 ? "ambience-medium" : "ambience-resting";

  return `workspace-ambience-${paletteIndex} ${intensity}`;
});

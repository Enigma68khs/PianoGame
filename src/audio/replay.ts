import type { PerformanceEvent, TimedAccompaniment } from "@/engine/types";
import type { PianoSynth } from "./pianoSynth";

/**
 * Seconds of the performance handed to the audio engine ahead of time. Scheduling everything at once would run into
 * the synth's voice limit; more than a second keeps playback smooth when a background tab throttles timers to 1 Hz.
 */
const LOOKAHEAD = 1.5;
const INTERVAL_MS = 100;

export interface ReplayHandle {
  /** Total length in seconds. */
  length: number;
  cancel(): void;
}

/**
 * Re-creates the player's performance from the recorded events: exactly the pitches that sounded
 * (wrong notes stay wrong, missed notes stay missing) at the recorded times, plus the accompaniment.
 */
export function replayPerformance(
  synth: PianoSynth,
  events: readonly PerformanceEvent[],
  accompaniment: readonly TimedAccompaniment[],
  onEnd?: () => void,
): ReplayHandle {
  const { ctx } = synth;
  const sounds = [
    ...events.flatMap((e) =>
      e.playedPitch === null ? [] : [{ time: e.time, pitch: e.playedPitch, velocity: e.velocity ?? 0.8, duration: e.soundDuration ?? 0.5 }],
    ),
    ...accompaniment.map((a) => ({ time: a.time, pitch: a.pitch, velocity: a.velocity, duration: Math.max(a.duration * 1.3, 0.4) })),
  ].sort((a, b) => a.time - b.time);

  const first = Math.min(0, ...sounds.map((s) => s.time));
  const origin = ctx.currentTime + 0.25 - first;
  const total = Math.max(0, ...sounds.map((s) => s.time + s.duration)) - first + 0.8;

  let next = 0;
  const pump = () => {
    const horizon = ctx.currentTime + LOOKAHEAD;
    while (next < sounds.length && origin + sounds[next].time <= horizon) {
      const s = sounds[next++];
      synth.play({ pitch: s.pitch, velocity: s.velocity, duration: s.duration, when: origin + s.time });
    }
  };
  const interval = setInterval(pump, INTERVAL_MS);
  pump();

  const timer = setTimeout(() => {
    clearInterval(interval);
    onEnd?.();
  }, total * 1000);
  return {
    length: total,
    cancel() {
      clearInterval(interval);
      clearTimeout(timer);
      synth.stopAll();
    },
  };
}

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { getAudio } from "@/audio/audioEngine";
import { replayPerformance } from "@/audio/replay";
import { JUDGE, LANES } from "@/engine/constants";
import { GameController, type GameResult } from "@/engine/gameController";
import type { NoteNaming, SongData, TimedNote } from "@/engine/types";
import { furElise } from "@/songs/furElise";
import { midnightGroove } from "@/songs/midnightGroove";
import { installFakeBrowser, type FakeAudioContext } from "./fakeBrowser";

// Drawing is not under test and would dominate the run time; the stand-in only remembers what it was asked to show.
const drawn = vi.hoisted(() => ({ songTime: Number.NaN, noteNaming: "", labels: [] as string[] }));
vi.mock("@/engine/renderer", () => ({
  Renderer: class {
    constructor(_canvas: unknown, _background: unknown, noteNaming: string) {
      drawn.noteNaming = noteNaming;
    }
    render(frame: { t: number }) {
      drawn.songTime = frame.t;
    }
    judgement(_lane: number, _judgement: string, _now: number, label: string) {
      drawn.labels.push(label);
    }
    clearFx() {}
  },
}));
vi.mock("@/engine/backgrounds", () => ({ createBackground: () => null }));

let browser: ReturnType<typeof installFakeBrowser>;
let ctx: FakeAudioContext;

beforeAll(async () => {
  browser = installFakeBrowser();
  ctx = (await getAudio()).synth.ctx as unknown as FakeAudioContext;
});
afterEach(() => vi.useRealTimers());

const STEP = 0.005; // audio-clock seconds per animation frame

interface DebugApi {
  getSongTime(): number;
  getState(): string;
  getNotes(): TimedNote[];
}
const debugApi = () => (window as unknown as { __pianoGame: DebugApi }).__pianoGame;

const createController = (inputOffset: number, onComplete: (r: GameResult) => void = () => {}, song: SongData = furElise, noteNaming?: NoteNaming) =>
  GameController.create({ song, difficulty: "normal", volume: 0.8, canvas: browser.canvas, inputOffset, noteNaming, onChange() {}, onComplete });

/**
 * Plays the whole song as someone who presses and releases every note exactly `late` seconds after it is due on
 * the song clock, with the calibration set to `offset`.
 */
async function playThrough(late: number, offset: number, song?: SongData): Promise<GameResult> {
  let result: GameResult | null = null;
  const controller = await createController(offset, (r) => (result = r), song);
  controller.start();
  const api = debugApi();
  const actions = api
    .getNotes()
    .flatMap((n) => [
      { at: n.time + late, type: "keydown" as const, code: LANES[n.lane].code },
      { at: n.time + n.duration * 0.98 + late, type: "keyup" as const, code: LANES[n.lane].code },
    ])
    .sort((a, b) => a.at - b.at);
  let next = 0;
  for (let frame = 0; frame < 40_000 && !result; frame++) {
    ctx.currentTime += STEP;
    while (next < actions.length && api.getState() === "PLAYING" && api.getSongTime() >= actions[next].at) {
      browser.key(actions[next].type, actions[next].code);
      next++;
    }
    browser.runFrame();
  }
  controller.destroy();
  if (!result) throw new Error("the song never finished");
  return result;
}

describe("latency calibration through the whole controller", () => {
  // [how late the player really presses (ms), saved offset (ms), expected judgement]
  it.each([
    [0, 0, "perfect"],
    [75, -75, "perfect"],
    [145, -75, "great"], // 70 ms later than their usual lag
    [140, -120, "perfect"],
    [150, -150, "perfect"],
    [200, -200, "perfect"],
    [250, -250, "perfect"],
    [100, -200, "great"], // 100 ms earlier than their usual lag
    [-100, 100, "perfect"], // a player who taps early
    [-250, 250, "perfect"],
  ] as const)("presses %i ms late with offset %i ms → every note %s", async (late, offset, judgement) => {
    const { stats, totalNotes } = await playThrough(late / 1000, offset / 1000);
    expect(stats).toMatchObject({ [judgement]: totalNotes, miss: 0, wrong: 0 });
  });

  it.each([-200, 0, 200])("draws the tiles on the judged time (offset %i ms)", async (offset) => {
    const controller = await createController(offset / 1000);
    controller.start();
    for (let frame = 0; frame < 800; frame++) {
      ctx.currentTime += STEP;
      browser.runFrame();
    }
    expect(debugApi().getState()).toBe("PLAYING");
    expect(drawn.songTime).toBeCloseTo(debugApi().getSongTime() + offset / 1000, 6);
    controller.destroy();
  });

  it("still misses a player who is outside the window after correction", async () => {
    // a song with widely spaced notes, so a very late press cannot land on the following note instead
    const { stats, totalNotes } = await playThrough(0.2 + JUDGE.GREAT + 0.04, -0.2, midnightGroove);
    expect(stats).toMatchObject({ perfect: 0, great: 0, miss: totalNotes });
  });
});

describe("note names", () => {
  // Für Elise opens on E5 (lane 3); pressing lane 2 sounds D#5
  it.each([
    [undefined, "solfege", "WRONG 레♯"],
    ["solfege", "solfege", "WRONG 레♯"],
    ["letters", "letters", "WRONG D#5"],
  ] as const)("setting %s → tiles in %s, pop-up '%s'", async (setting, naming, popup) => {
    const controller = await createController(0, undefined, furElise, setting);
    controller.start();
    while (debugApi().getSongTime() < 0) {
      ctx.currentTime += STEP;
      browser.runFrame();
    }
    drawn.labels.length = 0;
    browser.key("keydown", LANES[2].code);
    browser.key("keyup", LANES[2].code);
    expect(drawn.noteNaming).toBe(naming);
    expect(drawn.labels).toContain(popup);
    controller.destroy();
  });
});

describe("audio", () => {
  /** Oscillators come in pairs (two strings per note). */
  const notesSince = (index: number) => ctx.oscillators.slice(index).filter((_, i) => i % 2 === 0);

  it("replay sounds every note in full, including the first, and finishes", async () => {
    const { events, accompaniment } = await playThrough(0, 0);
    const { synth } = await getAudio();
    synth.stopAll();
    vi.useFakeTimers();
    const before = ctx.oscillators.length;
    let ended = false;
    const handle = replayPerformance(synth, events, accompaniment, () => (ended = true));
    for (let i = 0; i < handle.length * 10 + 1; i++) {
      ctx.currentTime += 0.1;
      vi.advanceTimersByTime(100);
    }
    const notes = notesSince(before);
    expect(notes.length).toBe(events.length + accompaniment.length);
    // none was scheduled late, and none was cut off before the shortest length a note can have here (0.4 s)
    expect(notes.filter((n) => n.start < n.createdAt)).toEqual([]);
    expect(notes.filter((n) => n.stop < n.start + 0.4)).toEqual([]);
    expect(ended).toBe(true);
  });

  it("cancelling a replay stops further notes from being scheduled", async () => {
    const { events, accompaniment } = await playThrough(0, 0);
    const { synth } = await getAudio();
    vi.useFakeTimers();
    const handle = replayPerformance(synth, events, accompaniment);
    handle.cancel();
    const scheduled = ctx.oscillators.length;
    ctx.currentTime += 10;
    vi.advanceTimersByTime(10_000);
    expect(ctx.oscillators.length).toBe(scheduled);
  });

  it("holds at most 40 undamped voices, cutting the oldest first", async () => {
    const { synth } = await getAudio();
    synth.stopAll();
    const before = ctx.oscillators.length;
    for (let i = 0; i < 100; i++) {
      ctx.currentTime += 0.001;
      synth.play({ pitch: 60, velocity: 0.8, duration: 5 });
    }
    const cut = notesSince(before).map((n) => n.stop < n.start + 4);
    expect(cut).toEqual([...Array(60).fill(true), ...Array(40).fill(false)]);
  });

  it("leaves a voice alone once its damper has already fallen", async () => {
    const { synth } = await getAudio();
    synth.stopAll();
    const before = ctx.oscillators.length;
    synth.play({ pitch: 60, velocity: 0.8, duration: 0.5, voiceId: "x" });
    const naturalStop = ctx.oscillators[before].stop;
    ctx.currentTime += 0.7;
    synth.noteOff("x");
    expect(ctx.oscillators[before].stop).toBe(naturalStop);
  });

  it.each(["resume", "restart"] as const)("%s wakes an audio context the browser suspended", async (action) => {
    const controller = await createController(0);
    controller.start();
    controller.pause();
    ctx.state = "suspended";
    const calls = ctx.resumeCalls;
    controller[action]();
    expect(ctx.resumeCalls).toBe(calls + 1);
    controller.destroy();
  });
});

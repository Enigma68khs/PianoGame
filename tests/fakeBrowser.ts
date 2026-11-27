/**
 * Just enough of a browser to run GameController + PianoSynth under vitest (node): a hand-cranked AudioContext
 * clock, window/document event targets, requestAnimationFrame and a canvas element (the renderer is mocked).
 * Every oscillator records when it starts and stops, so a test can tell whether a sound was cut short.
 */
import { vi } from "vitest";

export interface OscRecord {
  start: number;
  /** The latest scheduled stop (a later stop() call replaces an earlier one, as in Web Audio). */
  stop: number;
  /** AudioContext time at which the oscillator was created. */
  createdAt: number;
}

const param = () => ({
  value: 0,
  setValueAtTime() {},
  linearRampToValueAtTime() {},
  exponentialRampToValueAtTime() {},
  setTargetAtTime() {},
  cancelScheduledValues() {},
});

const node = () => ({
  connect: <T>(target: T) => target,
  disconnect() {},
  gain: param(),
  frequency: param(),
  Q: param(),
  detune: param(),
  threshold: param(),
  knee: param(),
  ratio: param(),
  attack: param(),
  release: param(),
});

export class FakeAudioContext {
  currentTime = 0;
  sampleRate = 48000;
  state = "running";
  resumeCalls = 0;
  destination = node();
  readonly oscillators: OscRecord[] = [];

  createGain = node;
  createBiquadFilter = node;
  createDynamicsCompressor = node;
  createPeriodicWave = () => ({});
  createBuffer = (_channels: number, length: number) => ({ getChannelData: () => new Float32Array(length) });
  createBufferSource = () => ({ ...node(), buffer: null, start() {} });

  createOscillator() {
    const record: OscRecord = { start: 0, stop: Infinity, createdAt: this.currentTime };
    this.oscillators.push(record);
    return {
      ...node(),
      onended: null,
      setPeriodicWave() {},
      start: (when: number) => void (record.start = when),
      stop: (when?: number) => void (record.stop = when ?? this.currentTime),
    };
  }

  async resume() {
    this.resumeCalls++;
    this.state = "running";
  }
}

export function installFakeBrowser() {
  let frame: (() => void) | null = null;
  const win = Object.assign(new EventTarget(), { AudioContext: FakeAudioContext, devicePixelRatio: 1 });
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal("HTMLInputElement", class {});
  vi.stubGlobal("requestAnimationFrame", (f: () => void) => ((frame = f), 1));
  vi.stubGlobal("cancelAnimationFrame", () => {});

  const canvas = new EventTarget() as unknown as HTMLCanvasElement;

  const key = (type: "keydown" | "keyup", code: string) =>
    void win.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code, repeat: false }));

  return { canvas, key, runFrame: () => frame?.() };
}

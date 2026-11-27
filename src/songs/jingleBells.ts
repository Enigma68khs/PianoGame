import { buildSong, leftHand, type ChartDef } from "./builder";

/**
 * "Jingle Bells" — James Lord Pierpont (1822–1893), published 1857. Public domain.
 *
 * HAND TRANSCRIPTION of the chorus made for this project (no third-party MIDI / engraving); the note
 * sequence was cross-checked against letter-note pages. 4/4, eighth-note units (2 per beat).
 * Fixed pitch → lane table: C4 → 0 · D4 → 1 · E4 → 2 · F4 G4 → 3
 * Half and whole notes are Hold tiles (holdMinBeats 2). The chorus ends differently the second time (G G F D C);
 * that last C is played as a held C-major chord.
 *
 * Accompaniment (written for the game): a bouncing root–upper note on C, F, D and G chords, all below C4.
 */

// everything the two passes through the chorus share
const CHORUS = [
  // jingle bells, jingle bells, jingle all the way
  "E4:2:2", "E4:2:2", "E4:4:2",
  "E4:2:2", "E4:2:2", "E4:4:2",
  "E4:2:2", "G4:2:3", "C4:3:0", "D4:1:1",
  "E4:8:2",
  // oh what fun it is to ride in a one-horse open sleigh
  "F4:2:3", "F4:2:3", "F4:3:3", "F4:1:3",
  "F4:2:3", "E4:2:2", "E4:2:2", "E4:1:2", "E4:1:2",
];
// first time: …in a one-horse open sleigh (hey!) → leads back to the top
const FIRST_ENDING = ["E4:2:2", "D4:2:1", "D4:2:1", "E4:2:2", "D4:4:1", "G4:4:3"];
// second time: …G G F D, resolving on C
const SECOND_ENDING = ["G4:2:3", "G4:2:3", "F4:2:3", "D4:2:1"];
const FINAL = ["C4+E4+G4:8:0+2+3"];

// left hand, two entries per bar: [low, high] of the chord
const C = ["C3", "G3"] as const;
const F = ["F2", "C3"] as const;
const D = ["D3", "A3"] as const;
const G = ["G2", "D3"] as const;
const SHARED = [C, C, /**/ C, C, /**/ C, C, /**/ C, C, /**/ F, F, /**/ C, C]; // bars 1–6 of each pass
const HARMONY = [...SHARED, D, D, /**/ G, G, ...SHARED, G, G]; //                the second pass stops at the closing chord
const CLOSE = HARMONY.length * 4; // unit at which the closing chord starts

const def: ChartDef = {
  id: "jingle-bells",
  title: "Jingle Bells",
  composer: "James Lord Pierpont",
  bpm: 112,
  unit: 0.5,
  holdMinBeats: 2,
  melody: [...CHORUS, ...FIRST_ENDING, ...CHORUS, ...SECOND_ENDING, ...FINAL],
  accompaniment: [...leftHand(HARMONY, 4), `C2@${CLOSE}:8`, `C3@${CLOSE}:8`],
  source: "Hand transcription of the chorus of Pierpont's \"Jingle Bells\" (1857, public domain). No third-party MIDI/score file used.",
  coverage:
    "The chorus played twice with its two endings (~34 s at Normal) over a simple accompaniment; the final C is played as a C-major chord added for the game. NOT the complete piece — the verses are not included.",
};

export const jingleBells = buildSong(def);

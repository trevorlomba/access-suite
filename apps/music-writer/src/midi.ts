import { STEPS_PER_BEAT, type Song } from './song';

/** Ticks per quarter note. */
export const PPQ = 480;
const TICKS_PER_STEP = PPQ / STEPS_PER_BEAT;

function varLen(n: number): number[] {
  const bytes = [n & 0x7f];
  while ((n >>= 7) > 0) bytes.unshift((n & 0x7f) | 0x80);
  return bytes;
}

const u32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0) & 0x7f);

/**
 * A standard MIDI file (format 0, one track) that opens in Notion, MuseScore,
 * GarageBand and other notation and music programs.
 */
export function songToMidi(song: Song): Uint8Array {
  type Ev = { tick: number; order: number; bytes: number[] };
  const events: Ev[] = [];
  const name = ascii(song.name || 'Song');
  events.push({ tick: 0, order: 0, bytes: [0xff, 0x03, ...varLen(name.length), ...name] });
  const usPerQuarter = Math.round(60_000_000 / song.bpm);
  events.push({ tick: 0, order: 0, bytes: [0xff, 0x51, 0x03, (usPerQuarter >> 16) & 0xff, (usPerQuarter >> 8) & 0xff, usPerQuarter & 0xff] });
  events.push({ tick: 0, order: 0, bytes: [0xff, 0x58, 0x04, 4, 2, 24, 8] }); // 4/4
  for (const n of song.notes) {
    const on = n.start * TICKS_PER_STEP;
    const off = (n.start + n.length) * TICKS_PER_STEP;
    events.push({ tick: on, order: 2, bytes: [0x90, n.pitch, 80] });
    // Note-offs sort before note-ons at the same tick so repeated notes re-strike.
    events.push({ tick: off, order: 1, bytes: [0x80, n.pitch, 0] });
  }
  events.sort((a, b) => a.tick - b.tick || a.order - b.order);
  const end = Math.max(song.bars * 4 * PPQ, ...events.map((e) => e.tick));
  const track: number[] = [];
  let last = 0;
  for (const e of events) {
    track.push(...varLen(e.tick - last), ...e.bytes);
    last = e.tick;
  }
  track.push(...varLen(end - last), 0xff, 0x2f, 0x00);
  return new Uint8Array([
    ...ascii('MThd'), ...u32(6), 0, 0, 0, 1, (PPQ >> 8) & 0xff, PPQ & 0xff,
    ...ascii('MTrk'), ...u32(track.length), ...track,
  ]);
}

/** A safe file name: letters, digits, spaces, dashes. */
export function midiFileName(song: Song): string {
  const base = song.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 60) || 'song';
  return `${base}.mid`;
}

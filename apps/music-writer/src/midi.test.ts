import { describe, expect, it } from 'vitest';
import { midiFileName, songToMidi } from './midi';
import { EMPTY_SONG } from './song';

const text = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.slice(at, at + n));

describe('MIDI export', () => {
  const song = { ...EMPTY_SONG, bpm: 120, notes: [{ pitch: 60, start: 0, length: 2 }, { pitch: 64, start: 2, length: 2 }] };
  const bytes = songToMidi(song);

  it('writes a format 0 standard MIDI file', () => {
    expect(text(bytes, 0, 4)).toBe('MThd');
    expect([...bytes.slice(8, 14)]).toEqual([0, 0, 0, 1, 0x01, 0xe0]); // format 0, 1 track, 480 ppq
    expect(text(bytes, 14, 4)).toBe('MTrk');
    const len = (bytes[18]! << 24) | (bytes[19]! << 16) | (bytes[20]! << 8) | bytes[21]!;
    expect(bytes.length).toBe(22 + len);
    expect([...bytes.slice(-3)]).toEqual([0xff, 0x2f, 0x00]);
  });

  it('encodes the tempo and a note-on and note-off for every note', () => {
    const arr = [...bytes];
    const tempoAt = arr.findIndex((b, i) => b === 0xff && arr[i + 1] === 0x51);
    expect(arr.slice(tempoAt + 3, tempoAt + 6)).toEqual([0x07, 0xa1, 0x20]); // 500,000 µs = 120 bpm
    const ons = arr.filter((b, i) => b === 0x90 && (arr[i + 1] === 60 || arr[i + 1] === 64)).length;
    const offs = arr.filter((b, i) => b === 0x80 && (arr[i + 1] === 60 || arr[i + 1] === 64)).length;
    expect([ons, offs]).toEqual([2, 2]);
  });

  it('makes a safe file name', () => {
    expect(midiFileName({ ...EMPTY_SONG, name: 'Dad’s song / v2' })).toBe('Dads song  v2.mid');
    expect(midiFileName({ ...EMPTY_SONG, name: '../../' })).toBe('song.mid');
  });
});

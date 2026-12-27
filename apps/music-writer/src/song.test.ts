import { describe, expect, it } from 'vitest';
import { EMPTY_SONG, historyReducer, noteAt, parseSong, stepLabel, type History } from './song';

const start: History = { song: EMPTY_SONG, past: [], future: [] };

describe('song editing', () => {
  it('adds a note and removes it when the same cell is chosen again', () => {
    let s = historyReducer(start, { type: 'toggle', pitch: 60, step: 0, length: 2 });
    expect(s.song.notes).toEqual([{ pitch: 60, start: 0, length: 2 }]);
    s = historyReducer(s, { type: 'toggle', pitch: 60, step: 1, length: 2 });
    expect(s.song.notes).toEqual([]);
  });

  it('shortens a note so it never overlaps the next one or runs past the end', () => {
    let s = historyReducer(start, { type: 'toggle', pitch: 60, step: 4, length: 1 });
    s = historyReducer(s, { type: 'toggle', pitch: 60, step: 0, length: 8 });
    expect(noteAt(s.song.notes, 60, 0)).toEqual({ pitch: 60, start: 0, length: 4 });
    s = historyReducer(s, { type: 'toggle', pitch: 62, step: 31, length: 8 });
    expect(noteAt(s.song.notes, 62, 31)?.length).toBe(1);
  });

  it('places every note of a chord', () => {
    const s = historyReducer(start, { type: 'chord', pitches: [60, 64, 67], step: 2, length: 4 });
    expect(s.song.notes.map((n) => n.pitch)).toEqual([60, 64, 67]);
  });

  it('undoes and redoes every change, including clearing the song', () => {
    let s = historyReducer(start, { type: 'toggle', pitch: 60, step: 0, length: 2 });
    s = historyReducer(s, { type: 'clear' });
    expect(s.song.notes).toHaveLength(0);
    s = historyReducer(s, { type: 'undo' });
    expect(s.song.notes).toHaveLength(1);
    s = historyReducer(s, { type: 'redo' });
    expect(s.song.notes).toHaveLength(0);
  });

  it('keeps tempo in a safe range', () => {
    expect(historyReducer(start, { type: 'set', patch: { bpm: 999 } }).song.bpm).toBe(200);
    expect(historyReducer(start, { type: 'set', patch: { bpm: 1 } }).song.bpm).toBe(40);
  });

  it('labels steps in words', () => {
    expect(stepLabel(0)).toBe('bar 1, beat 1');
    expect(stepLabel(3)).toBe('bar 1, beat 2 and a half');
    expect(stepLabel(8)).toBe('bar 2, beat 1');
  });
});

describe('loading a saved song', () => {
  it('accepts a valid song', () => {
    const song = { ...EMPTY_SONG, notes: [{ pitch: 60, start: 0, length: 2 }] };
    expect(parseSong(JSON.parse(JSON.stringify(song)))).toEqual(song);
  });

  it('rejects damaged or hostile data instead of breaking the page', () => {
    expect(parseSong(null)).toBeNull();
    expect(parseSong({ ...EMPTY_SONG, bpm: 'fast' })).toBeNull();
    expect(parseSong({ ...EMPTY_SONG, bars: 100000 })).toBeNull();
    expect(parseSong({ ...EMPTY_SONG, notes: [{ pitch: 500, start: 0, length: 1 }] })).toBeNull();
    expect(parseSong({ ...EMPTY_SONG, notes: 'x' })).toBeNull();
  });
});

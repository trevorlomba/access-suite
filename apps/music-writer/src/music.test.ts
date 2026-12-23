import { describe, expect, it } from 'vitest';
import { CHORDS, chordPitches, maxInversion, pitchName, spokenPitch, visibleRows, inScale } from './music';

describe('music theory', () => {
  it('names pitches for display and for speech', () => {
    expect(pitchName(60)).toBe('C4');
    expect(pitchName(61)).toBe('C♯4');
    expect(spokenPitch(70)).toBe('A sharp 4');
  });

  it('shows one octave of the key, highest first', () => {
    expect(visibleRows(0, 'major', 4).map(pitchName)).toEqual(['C5', 'B4', 'A4', 'G4', 'F4', 'E4', 'D4', 'C4']);
    expect(visibleRows(9, 'minor', 3).map(pitchName)).toEqual(['A4', 'G4', 'F4', 'E4', 'D4', 'C4', 'B3', 'A3']);
    expect(visibleRows(0, 'chromatic', 4)).toHaveLength(13);
  });

  it('knows which notes are in a key', () => {
    expect(inScale(66, 7, 'major')).toBe(true); // F♯ in G major
    expect(inScale(65, 7, 'major')).toBe(false); // F natural
  });

  it('builds chords, inversions and rootless voicings', () => {
    expect(chordPitches(60, { chord: 'maj', inversion: 0, removeRoot: false })).toEqual([60, 64, 67]);
    expect(chordPitches(60, { chord: 'maj', inversion: 1, removeRoot: false })).toEqual([64, 67, 72]);
    expect(chordPitches(60, { chord: 'maj', inversion: 2, removeRoot: false })).toEqual([67, 72, 76]);
    expect(chordPitches(60, { chord: 'm7', inversion: 0, removeRoot: true })).toEqual([63, 67, 70]);
    expect(maxInversion({ chord: '7', removeRoot: false })).toBe(3);
    expect(maxInversion({ chord: '7', removeRoot: true })).toBe(2);
  });

  it('clamps an out-of-range inversion and never leaves the keyboard', () => {
    expect(chordPitches(60, { chord: 'maj', inversion: 9, removeRoot: false })).toEqual([67, 72, 76]);
    expect(chordPitches(105, { chord: '13', inversion: 0, removeRoot: false }).every((p) => p <= 108)).toBe(true);
  });

  it('has the chord set from the original toolkit, each with a unique id', () => {
    expect(new Set(CHORDS.map((c) => c.id)).size).toBe(CHORDS.length);
    expect(CHORDS.length).toBeGreaterThanOrEqual(18);
  });
});

/**
 * Music theory for the piano roll. Pitches are MIDI note numbers (60 = middle C).
 *
 * The chord list and the inversion / remove-root controls come from the
 * notion-access Keyboard Maestro toolkit this tool grew out of.
 */

export const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'] as const;
/** Spoken names: screen readers and speech say "sharp" more reliably than "♯". */
const SPOKEN_NAMES = ['C', 'C sharp', 'D', 'D sharp', 'E', 'F', 'F sharp', 'G', 'G sharp', 'A', 'A sharp', 'B'];

export const MIN_PITCH = 24; // C1
export const MAX_PITCH = 108; // C8

const pc = (pitch: number) => ((pitch % 12) + 12) % 12;
const octaveOf = (pitch: number) => Math.floor(pitch / 12) - 1;

export function pitchName(pitch: number): string {
  return `${NOTE_NAMES[pc(pitch)]}${octaveOf(pitch)}`;
}

export function spokenPitch(pitch: number): string {
  return `${SPOKEN_NAMES[pc(pitch)]} ${octaveOf(pitch)}`;
}

export function frequency(pitch: number): number {
  return 440 * 2 ** ((pitch - 69) / 12);
}

export type ScaleId = 'major' | 'minor' | 'chromatic';

export const SCALES: Record<ScaleId, { name: string; steps: readonly number[] }> = {
  major: { name: 'Major', steps: [0, 2, 4, 5, 7, 9, 11] },
  minor: { name: 'Minor', steps: [0, 2, 3, 5, 7, 8, 10] },
  chromatic: { name: 'All 12 notes', steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
};

export function inScale(pitch: number, tonic: number, scale: ScaleId): boolean {
  return SCALES[scale].steps.includes(pc(pitch - tonic));
}

/**
 * The rows shown for one octave view, highest first (as on a piano roll):
 * from the tonic in `octave` up to the tonic an octave higher, keeping only
 * notes in the scale. Fewer rows means larger targets.
 */
export function visibleRows(tonic: number, scale: ScaleId, octave: number): number[] {
  const base = (octave + 1) * 12 + pc(tonic);
  const rows: number[] = [];
  for (let p = base; p <= base + 12; p++) {
    if (p >= MIN_PITCH && p <= MAX_PITCH && inScale(p, tonic, scale)) rows.push(p);
  }
  return rows.reverse();
}

export interface ChordType {
  id: string;
  name: string;
  /** Spoken / long name, e.g. for screen readers. */
  long: string;
  intervals: readonly number[];
}

export const CHORDS: readonly ChordType[] = [
  { id: 'maj', name: 'Major', long: 'Major triad', intervals: [0, 4, 7] },
  { id: 'min', name: 'Minor', long: 'Minor triad', intervals: [0, 3, 7] },
  { id: 'dim', name: 'dim', long: 'Diminished triad', intervals: [0, 3, 6] },
  { id: 'aug', name: 'aug', long: 'Augmented triad', intervals: [0, 4, 8] },
  { id: 'sus4', name: 'sus4', long: 'Suspended fourth', intervals: [0, 5, 7] },
  { id: '6', name: '6', long: 'Major sixth', intervals: [0, 4, 7, 9] },
  { id: 'm6', name: 'm6', long: 'Minor sixth', intervals: [0, 3, 7, 9] },
  { id: '7', name: '7', long: 'Dominant seventh', intervals: [0, 4, 7, 10] },
  { id: 'maj7', name: 'Maj7', long: 'Major seventh', intervals: [0, 4, 7, 11] },
  { id: 'm7', name: 'm7', long: 'Minor seventh', intervals: [0, 3, 7, 10] },
  { id: 'm7b5', name: 'm7♭5', long: 'Half-diminished seventh', intervals: [0, 3, 6, 10] },
  { id: 'dim7', name: 'dim7', long: 'Diminished seventh', intervals: [0, 3, 6, 9] },
  { id: 'mMaj7', name: 'mMaj7', long: 'Minor major seventh', intervals: [0, 3, 7, 11] },
  { id: '7#5', name: '7♯5', long: 'Augmented seventh', intervals: [0, 4, 8, 10] },
  { id: 'maj7#5', name: 'Maj7♯5', long: 'Augmented major seventh', intervals: [0, 4, 8, 11] },
  { id: '9', name: '9', long: 'Dominant ninth', intervals: [0, 4, 7, 10, 14] },
  { id: 'maj9', name: 'Maj9', long: 'Major ninth', intervals: [0, 4, 7, 11, 14] },
  { id: '13', name: '13', long: 'Dominant thirteenth', intervals: [0, 4, 7, 10, 14, 21] },
];

export function chordById(id: string): ChordType {
  return CHORDS.find((c) => c.id === id) ?? CHORDS[0]!;
}

export interface ChordOptions {
  chord: string;
  /** 0 = root position, 1 = first inversion, ... */
  inversion: number;
  removeRoot: boolean;
}

/** Highest inversion that makes sense for a chord (one less than its note count). */
export function maxInversion(opts: Pick<ChordOptions, 'chord' | 'removeRoot'>): number {
  const n = chordById(opts.chord).intervals.length - (opts.removeRoot ? 1 : 0);
  return Math.max(0, n - 1);
}

/** The pitches of a chord built on `root`, low to high, clamped to the keyboard. */
export function chordPitches(root: number, opts: ChordOptions): number[] {
  let notes = chordById(opts.chord).intervals.map((i) => root + i);
  if (opts.removeRoot && notes.length > 1) notes = notes.slice(1);
  const inv = Math.min(Math.max(0, opts.inversion), notes.length - 1);
  for (let i = 0; i < inv; i++) notes.push(notes.shift()! + 12);
  return notes.filter((p) => p >= MIN_PITCH && p <= MAX_PITCH).sort((a, b) => a - b);
}

export function inversionName(n: number): string {
  if (n === 0) return 'Root position';
  const ord = ['First', 'Second', 'Third', 'Fourth', 'Fifth'][n - 1] ?? `${n}th`;
  return `${ord} inversion`;
}

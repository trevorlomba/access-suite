import { MAX_PITCH, MIN_PITCH, type ScaleId } from './music';

/** Time is counted in steps; two steps per beat (eighth notes), four beats per bar. */
export const STEPS_PER_BEAT = 2;
export const BEATS_PER_BAR = 4;
export const STEPS_PER_BAR = STEPS_PER_BEAT * BEATS_PER_BAR;
export const MAX_BARS = 64;
export const MIN_BPM = 40;
export const MAX_BPM = 200;
const HISTORY_LIMIT = 200;

export interface Note {
  pitch: number;
  /** First step the note sounds on. */
  start: number;
  /** Length in steps. */
  length: number;
}

export interface Song {
  version: 1;
  name: string;
  bpm: number;
  /** Pitch class of the key's tonic, 0 = C. */
  tonic: number;
  scale: ScaleId;
  bars: number;
  notes: Note[];
}

export const EMPTY_SONG: Song = {
  version: 1,
  name: 'My song',
  bpm: 90,
  tonic: 0,
  scale: 'major',
  bars: 4,
  notes: [],
};

export const totalSteps = (song: Song) => song.bars * STEPS_PER_BAR;

/** "bar 2, beat 3" or "bar 2, beat 3 and a half" for the off-beat eighth. */
export function stepLabel(step: number): string {
  const bar = Math.floor(step / STEPS_PER_BAR) + 1;
  const inBar = step % STEPS_PER_BAR;
  const beat = Math.floor(inBar / STEPS_PER_BEAT) + 1;
  const half = inBar % STEPS_PER_BEAT === 1;
  return `bar ${bar}, beat ${beat}${half ? ' and a half' : ''}`;
}

export const LENGTHS = [
  { steps: 1, name: 'Eighth' },
  { steps: 2, name: 'Quarter' },
  { steps: 4, name: 'Half' },
  { steps: 8, name: 'Whole' },
] as const;

export function lengthName(steps: number): string {
  return LENGTHS.find((l) => l.steps === steps)?.name.toLowerCase() ?? `${steps}-step`;
}

/** The note of this pitch sounding at `step`, if any. */
export function noteAt(notes: readonly Note[], pitch: number, step: number): Note | undefined {
  return notes.find((n) => n.pitch === pitch && n.start <= step && step < n.start + n.length);
}

function sorted(notes: Note[]): Note[] {
  return notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
}

/**
 * Add a note without overlapping others of the same pitch: it is shortened
 * so it ends where the next one starts, and never runs past the song's end.
 */
function addNote(notes: Note[], song: Song, pitch: number, start: number, length: number): Note[] {
  if (pitch < MIN_PITCH || pitch > MAX_PITCH || start < 0 || start >= totalSteps(song)) return notes;
  const rest = notes.filter((n) => !(n.pitch === pitch && n.start <= start && start < n.start + n.length));
  const next = rest
    .filter((n) => n.pitch === pitch && n.start > start)
    .reduce((min, n) => Math.min(min, n.start), Infinity);
  const len = Math.max(1, Math.min(length, totalSteps(song) - start, next - start));
  return [...rest, { pitch, start, length: len }];
}

export type Action =
  | { type: 'toggle'; pitch: number; step: number; length: number }
  | { type: 'chord'; pitches: number[]; step: number; length: number }
  | { type: 'remove'; pitch: number; step: number }
  | { type: 'set'; patch: Partial<Pick<Song, 'name' | 'bpm' | 'tonic' | 'scale'>> }
  | { type: 'addBar' }
  | { type: 'clear' }
  | { type: 'load'; song: Song }
  | { type: 'undo' }
  | { type: 'redo' };

export interface History {
  song: Song;
  past: Song[];
  future: Song[];
}

export function edit(song: Song, action: Action): Song {
  switch (action.type) {
    case 'toggle': {
      const existing = noteAt(song.notes, action.pitch, action.step);
      if (existing) return { ...song, notes: song.notes.filter((n) => n !== existing) };
      return { ...song, notes: sorted(addNote(song.notes, song, action.pitch, action.step, action.length)) };
    }
    case 'chord': {
      let notes = song.notes;
      for (const p of action.pitches) notes = addNote(notes, song, p, action.step, action.length);
      return { ...song, notes: sorted(notes) };
    }
    case 'remove': {
      const existing = noteAt(song.notes, action.pitch, action.step);
      return existing ? { ...song, notes: song.notes.filter((n) => n !== existing) } : song;
    }
    case 'set': {
      const patch = { ...action.patch };
      if (patch.bpm !== undefined) patch.bpm = Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(patch.bpm)));
      if (patch.tonic !== undefined) patch.tonic = ((Math.round(patch.tonic) % 12) + 12) % 12;
      if (patch.name !== undefined) patch.name = patch.name.slice(0, 80);
      return { ...song, ...patch };
    }
    case 'addBar':
      return song.bars >= MAX_BARS ? song : { ...song, bars: song.bars + 1 };
    case 'clear':
      return { ...song, notes: [] };
    case 'load':
      return action.song;
    default:
      return song;
  }
}

/** Every change goes through here so it can be undone. */
export function historyReducer(state: History, action: Action): History {
  if (action.type === 'undo') {
    const prev = state.past[state.past.length - 1];
    if (!prev) return state;
    return { song: prev, past: state.past.slice(0, -1), future: [state.song, ...state.future] };
  }
  if (action.type === 'redo') {
    const [next, ...future] = state.future;
    if (!next) return state;
    return { song: next, past: [...state.past, state.song], future };
  }
  const song = edit(state.song, action);
  if (song === state.song) return state;
  return { song, past: [...state.past, state.song].slice(-HISTORY_LIMIT), future: [] };
}

const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/**
 * Accept a song from storage or a backup only if every field is sane, so a
 * damaged or hand-edited file can't break the page.
 */
export function parseSong(raw: unknown): Song | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Record<string, unknown>;
  if (s.version !== 1) return null;
  if (typeof s.name !== 'string' || !isInt(s.bpm, MIN_BPM, MAX_BPM) || !isInt(s.tonic, 0, 11)) return null;
  if (s.scale !== 'major' && s.scale !== 'minor' && s.scale !== 'chromatic') return null;
  if (!isInt(s.bars, 1, MAX_BARS) || !Array.isArray(s.notes)) return null;
  const steps = s.bars * STEPS_PER_BAR;
  const notes: Note[] = [];
  for (const n of s.notes as unknown[]) {
    const o = n as Record<string, unknown> | null;
    if (!o || !isInt(o.pitch, MIN_PITCH, MAX_PITCH) || !isInt(o.start, 0, steps - 1) || !isInt(o.length, 1, steps)) {
      return null;
    }
    notes.push({ pitch: o.pitch, start: o.start, length: Math.min(o.length, steps - o.start) });
  }
  return { version: 1, name: s.name.slice(0, 80), bpm: s.bpm, tonic: s.tonic, scale: s.scale, bars: s.bars, notes: sorted(notes) };
}

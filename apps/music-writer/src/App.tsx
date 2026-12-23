import { useEffect, useReducer, useRef, useState, type KeyboardEvent } from 'react';
import { BigButton, Dialog, STORAGE_PREFIX, ScanGroup, SettingsPanel, readJSON, writeJSON } from '@access-suite/access-ui';
import {
  CHORDS,
  NOTE_NAMES,
  SCALES,
  chordById,
  chordPitches,
  inversionName,
  maxInversion,
  pitchName,
  spokenPitch,
  visibleRows,
  type ChordOptions,
  type ScaleId,
} from './music';
import {
  EMPTY_SONG,
  LENGTHS,
  MAX_BARS,
  STEPS_PER_BAR,
  STEPS_PER_BEAT,
  historyReducer,
  lengthName,
  noteAt,
  parseSong,
  stepLabel,
  totalSteps,
  type History,
} from './song';
import { Synth, audioSupported } from './audio';
import { midiFileName, songToMidi } from './midi';

export const SONG_KEY = `${STORAGE_PREFIX}music-writer:song`;
export const TOOLS_KEY = `${STORAGE_PREFIX}music-writer:tools`;

interface Tools {
  mode: 'note' | 'chord';
  length: number;
  octave: number;
  chord: ChordOptions;
}

const DEFAULT_TOOLS: Tools = { mode: 'note', length: 2, octave: 4, chord: { chord: 'maj', inversion: 0, removeRoot: false } };
const MIN_OCTAVE = 1;
const MAX_OCTAVE = 6;

function loadTools(): Tools {
  const t = readJSON<Partial<Tools>>(TOOLS_KEY, {});
  const length = LENGTHS.some((l) => l.steps === t.length) ? t.length! : DEFAULT_TOOLS.length;
  const octave = Number.isInteger(t.octave) && t.octave! >= MIN_OCTAVE && t.octave! <= MAX_OCTAVE ? t.octave! : 4;
  const c = t.chord;
  const chord =
    c && CHORDS.some((x) => x.id === c.chord) && Number.isInteger(c.inversion)
      ? { chord: c.chord, inversion: Math.min(Math.max(0, c.inversion), maxInversion(c)), removeRoot: !!c.removeRoot }
      : DEFAULT_TOOLS.chord;
  return { mode: t.mode === 'chord' ? 'chord' : 'note', length, octave, chord };
}

function initHistory(): History {
  return { song: parseSong(readJSON<unknown>(SONG_KEY, null)) ?? EMPTY_SONG, past: [], future: [] };
}

const chordLabel = (c: ChordOptions) =>
  `${chordById(c.chord).name}${c.inversion ? `, ${inversionName(c.inversion).toLowerCase()}` : ''}${c.removeRoot ? ', no root' : ''}`;

export function App() {
  const [{ song, past, future }, dispatch] = useReducer(historyReducer, undefined, initHistory);
  const [tools, setTools] = useState<Tools>(loadTools);
  const [bar, setBar] = useState(0);
  const [focus, setFocus] = useState({ row: 0, col: 0 });
  const [playing, setPlaying] = useState<null | { from: number; to: number }>(null);
  const [playhead, setPlayhead] = useState<number | null>(null);
  const [dialog, setDialog] = useState<null | 'key' | 'chord' | 'clear' | 'settings'>(null);
  const [announcement, setAnnouncement] = useState('');
  const synthRef = useRef<Synth | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const canPlay = audioSupported();

  useEffect(() => writeJSON(SONG_KEY, song), [song]);
  useEffect(() => writeJSON(TOOLS_KEY, tools), [tools]);

  const synth = () => (synthRef.current ??= new Synth());
  const bars = song.bars;
  const shownBar = Math.min(bar, bars - 1);
  const rows = visibleRows(song.tonic, song.scale, tools.octave);
  const firstStep = shownBar * STEPS_PER_BAR;
  const cols = Array.from({ length: STEPS_PER_BAR }, (_, i) => firstStep + i);
  const say = (text: string) => setAnnouncement(text);
  const patchTools = (p: Partial<Tools>) => setTools((t) => ({ ...t, ...p }));

  // --- Playback -------------------------------------------------------------
  useEffect(() => {
    if (!playing) return;
    const s = synth();
    const stepSec = 60 / song.bpm / STEPS_PER_BEAT;
    const startedAt = s.now + 0.05;
    const tick = window.setInterval(() => {
      const step = playing.from + Math.floor((s.now - startedAt) / stepSec);
      if (step >= playing.to) {
        s.stop();
        setPlaying(null);
        setPlayhead(null);
        return;
      }
      setPlayhead(Math.max(playing.from, step));
      setBar(Math.floor(Math.max(playing.from, step) / STEPS_PER_BAR));
    }, 40);
    return () => window.clearInterval(tick);
    // The song is fixed for the length of one playback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  const play = (from: number, to: number) => {
    if (!canPlay) return;
    const s = synth();
    s.stop();
    s.playSong({ ...song, notes: song.notes.filter((n) => n.start < to) }, from);
    setPlaying({ from, to });
    setPlayhead(from);
    say(from === 0 ? 'Playing the song.' : `Playing bar ${shownBar + 1}.`);
  };

  const stop = () => {
    synthRef.current?.stop();
    setPlaying(null);
    setPlayhead(null);
    say('Stopped.');
  };

  // Escape always silences sound, whatever else it does.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        synthRef.current?.stop();
        setPlaying(null);
        setPlayhead(null);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => () => synthRef.current?.stop(), []);

  // --- Writing --------------------------------------------------------------
  const preview = (pitches: number[]) => {
    if (!canPlay || playing) return;
    const sec = (60 / song.bpm / STEPS_PER_BEAT) * Math.min(tools.length, 4);
    for (const p of pitches) synth().note(p, 0, sec);
  };

  const onCell = (pitch: number, step: number) => {
    const existing = noteAt(song.notes, pitch, step);
    if (existing) {
      dispatch({ type: 'remove', pitch, step });
      say(`Removed ${spokenPitch(pitch)} at ${stepLabel(existing.start)}.`);
      return;
    }
    if (tools.mode === 'chord') {
      const pitches = chordPitches(pitch, tools.chord);
      dispatch({ type: 'chord', pitches, step, length: tools.length });
      preview(pitches);
      say(`Added ${pitchName(pitch).replace('♯', ' sharp')} ${chordById(tools.chord.chord).long} at ${stepLabel(step)}.`);
    } else {
      dispatch({ type: 'toggle', pitch, step, length: tools.length });
      preview([pitch]);
      say(`Added ${spokenPitch(pitch)}, ${lengthName(tools.length)} note, at ${stepLabel(step)}.`);
    }
  };

  const undo = () => {
    dispatch({ type: 'undo' });
    say('Undone.');
  };
  const redo = () => {
    dispatch({ type: 'redo' });
    say('Redone.');
  };

  const saveMidi = () => {
    const blob = new Blob([songToMidi(song) as BlobPart], { type: 'audio/midi' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = midiFileName(song);
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    say(`Saved ${a.download}. It opens in Notion, MuseScore and other music programs.`);
  };

  const goBar = (n: number) => {
    const b = Math.min(Math.max(0, n), bars - 1);
    setBar(b);
    say(`Bar ${b + 1} of ${bars}.`);
  };

  const setOctave = (o: number) => {
    const octave = Math.min(MAX_OCTAVE, Math.max(MIN_OCTAVE, o));
    patchTools({ octave });
    say(`Showing ${spokenPitch(rows.length ? (octave + 1) * 12 + song.tonic : 60)} and up.`);
  };

  // Arrow keys move around the grid; only one cell is in the tab order.
  const onGridKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    };
    const m = moves[e.key];
    if (!m) return;
    e.preventDefault();
    const row = Math.min(Math.max(0, focus.row + m[0]), rows.length - 1);
    const col = Math.min(Math.max(0, focus.col + m[1]), STEPS_PER_BAR - 1);
    setFocus({ row, col });
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-cell="${row}:${col}"]`)?.focus();
  };

  const visible = new Set(rows);
  const hiddenInBar = song.notes.filter(
    (n) => !visible.has(n.pitch) && n.start < firstStep + STEPS_PER_BAR && n.start + n.length > firstStep,
  ).length;
  const focusRow = Math.min(focus.row, rows.length - 1);

  return (
    <div className="tool music">
      <header className="tool-header">
        <h1>Music Writer</h1>
        <ScanGroup label="Tools" className="tool-header__tools">
          <a href="../" className="big-btn big-btn--quiet home-link" data-scan-item="">
            ⌂ All tools
          </a>
          <BigButton onClick={() => setDialog('settings')}>⚙ Settings</BigButton>
        </ScanGroup>
      </header>

      {!canPlay && (
        <p className="warn" role="status">
          This browser can’t play sound. You can still write music and save it as a MIDI file.
        </p>
      )}

      <main className="music-main">
        <section className="music-controls" aria-label="Controls">
          <ScanGroup label="Play">
            {playing ? (
              <BigButton variant="danger" onClick={stop}>
                ■ Stop
              </BigButton>
            ) : (
              <>
                <BigButton variant="primary" onClick={() => play(0, totalSteps(song))} disabled={!canPlay}>
                  ▶ Play song
                </BigButton>
                <BigButton onClick={() => play(firstStep, firstStep + STEPS_PER_BAR)} disabled={!canPlay}>
                  ▶ Play bar
                </BigButton>
              </>
            )}
            <BigButton onClick={undo} disabled={past.length === 0}>
              ↶ Undo
            </BigButton>
            <BigButton onClick={redo} disabled={future.length === 0}>
              ↷ Redo
            </BigButton>
          </ScanGroup>

          <ScanGroup label="Write notes or chords">
            <BigButton aria-pressed={tools.mode === 'note'} onClick={() => patchTools({ mode: 'note' })}>
              ♪ Notes
            </BigButton>
            <BigButton aria-pressed={tools.mode === 'chord'} onClick={() => patchTools({ mode: 'chord' })}>
              ♫ Chords
            </BigButton>
            {tools.mode === 'chord' && (
              <BigButton onClick={() => setDialog('chord')} aria-label={`Chord type: ${chordLabel(tools.chord)}. Change`}>
                Chord: {chordLabel(tools.chord)}
              </BigButton>
            )}
          </ScanGroup>

          <ScanGroup label="Note length">
            {LENGTHS.map((l) => (
              <BigButton key={l.steps} aria-pressed={tools.length === l.steps} onClick={() => patchTools({ length: l.steps })}>
                {l.name}
              </BigButton>
            ))}
          </ScanGroup>

          <ScanGroup label="Move around">
            <BigButton onClick={() => goBar(shownBar - 1)} disabled={shownBar === 0}>
              ◀ Bar
            </BigButton>
            <BigButton onClick={() => goBar(shownBar + 1)} disabled={shownBar >= bars - 1}>
              Bar ▶
            </BigButton>
            <BigButton onClick={() => setOctave(tools.octave + 1)} disabled={tools.octave >= MAX_OCTAVE}>
              ▲ Higher
            </BigButton>
            <BigButton onClick={() => setOctave(tools.octave - 1)} disabled={tools.octave <= MIN_OCTAVE}>
              ▼ Lower
            </BigButton>
          </ScanGroup>
        </section>

        <p className="music-where">
          Bar {shownBar + 1} of {bars} · Key of {NOTE_NAMES[song.tonic]} {SCALES[song.scale].name.toLowerCase()} ·{' '}
          {song.bpm} beats a minute
        </p>

        <div
          ref={gridRef}
          className="roll"
          role="grid"
          tabIndex={-1}
          aria-label={`Piano roll, bar ${shownBar + 1}. Rows are notes, columns are half beats.`}
          onKeyDown={onGridKey}
        >
          <div className="roll__row roll__row--head" role="row">
            <span role="columnheader" className="roll__label">
              <span className="visually-hidden">Note</span>
            </span>
            {cols.map((step) => {
              const inBar = step % STEPS_PER_BAR;
              return (
                <span key={step} role="columnheader" className="roll__beat">
                  {inBar % STEPS_PER_BEAT === 0 ? inBar / STEPS_PER_BEAT + 1 : <span aria-label="and">&amp;</span>}
                </span>
              );
            })}
          </div>
          {rows.map((pitch, r) => (
            <ScanGroup key={pitch} role="row" label={spokenPitch(pitch)} className="roll__row">
              <span role="rowheader" className="roll__label" aria-label={spokenPitch(pitch)}>
                {pitchName(pitch)}
              </span>
              {cols.map((step, c) => {
                const n = noteAt(song.notes, pitch, step);
                const starts = n?.start === step;
                const state = !n ? 'empty' : starts ? `${lengthName(n.length)} note starts` : 'note continues';
                return (
                  <span key={step} role="gridcell" className="roll__gridcell">
                    <button
                      type="button"
                      data-cell={`${r}:${c}`}
                      tabIndex={r === focusRow && c === focus.col ? 0 : -1}
                      onFocus={() => setFocus({ row: r, col: c })}
                      className={[
                        'roll__cell',
                        n ? (starts ? 'roll__cell--start' : 'roll__cell--held') : '',
                        step % STEPS_PER_BEAT === 0 ? 'roll__cell--beat' : '',
                        playhead === step ? 'roll__cell--now' : '',
                      ].join(' ')}
                      aria-label={`${spokenPitch(pitch)}, ${stepLabel(step)}: ${state}`}
                      onClick={() => onCell(pitch, step)}
                    >
                      <span aria-hidden="true">{n ? (starts ? '●' : '━') : ''}</span>
                    </button>
                  </span>
                );
              })}
            </ScanGroup>
          ))}
        </div>

        {hiddenInBar > 0 && (
          <p className="help">
            {hiddenInBar === 1 ? '1 note' : `${hiddenInBar} notes`} in this bar {hiddenInBar === 1 ? 'is' : 'are'} outside
            this view. Use Higher, Lower or Key to see {hiddenInBar === 1 ? 'it' : 'them'}.
          </p>
        )}

        <section className="music-song" aria-label="Song">
          <ScanGroup label="Song">
            <BigButton onClick={() => setDialog('key')}>
              Key: {NOTE_NAMES[song.tonic]} {SCALES[song.scale].name.toLowerCase()}
            </BigButton>
            <BigButton
              onClick={() => dispatch({ type: 'set', patch: { bpm: song.bpm - 5 } })}
              aria-label={`Slower. Now ${song.bpm} beats a minute`}
            >
              − Slower
            </BigButton>
            <BigButton
              onClick={() => dispatch({ type: 'set', patch: { bpm: song.bpm + 5 } })}
              aria-label={`Faster. Now ${song.bpm} beats a minute`}
            >
              + Faster
            </BigButton>
            <BigButton
              onClick={() => {
                dispatch({ type: 'addBar' });
                setBar(bars);
                say(`Added bar ${bars + 1}.`);
              }}
              disabled={bars >= MAX_BARS}
            >
              ＋ Add bar
            </BigButton>
            <BigButton onClick={saveMidi}>⤓ Save MIDI file</BigButton>
            <BigButton variant="quiet" onClick={() => setDialog('clear')} disabled={song.notes.length === 0}>
              Clear song…
            </BigButton>
          </ScanGroup>
        </section>

        <p className="visually-hidden" role="status" aria-live="polite">
          {announcement}
        </p>
      </main>

      <Dialog open={dialog === 'key'} title="Key" onClose={() => setDialog(null)}>
        <p className="help">Only notes in the key are shown, so there are fewer, bigger buttons. Your notes stay as they are.</p>
        <ScanGroup label="Key note" layout="grid">
          {NOTE_NAMES.map((name, i) => (
            <BigButton key={name} aria-pressed={song.tonic === i} onClick={() => dispatch({ type: 'set', patch: { tonic: i } })}>
              {name}
            </BigButton>
          ))}
        </ScanGroup>
        <ScanGroup label="Scale">
          {(Object.keys(SCALES) as ScaleId[]).map((id) => (
            <BigButton key={id} aria-pressed={song.scale === id} onClick={() => dispatch({ type: 'set', patch: { scale: id } })}>
              {SCALES[id].name}
            </BigButton>
          ))}
        </ScanGroup>
        <ScanGroup label="Done">
          <BigButton variant="primary" onClick={() => setDialog(null)}>
            Done
          </BigButton>
        </ScanGroup>
      </Dialog>

      <Dialog open={dialog === 'chord'} title="Chord type" onClose={() => setDialog(null)}>
        <ScanGroup label="Chord" layout="grid">
          {CHORDS.map((c) => (
            <BigButton
              key={c.id}
              aria-pressed={tools.chord.chord === c.id}
              aria-label={c.long}
              onClick={() =>
                patchTools({
                  chord: {
                    ...tools.chord,
                    chord: c.id,
                    inversion: Math.min(tools.chord.inversion, maxInversion({ ...tools.chord, chord: c.id })),
                  },
                })
              }
            >
              {c.name}
            </BigButton>
          ))}
        </ScanGroup>
        <p className="music-where">{inversionName(tools.chord.inversion)}</p>
        <ScanGroup label="Inversion and root">
          <BigButton
            onClick={() => patchTools({ chord: { ...tools.chord, inversion: tools.chord.inversion - 1 } })}
            disabled={tools.chord.inversion === 0}
          >
            ◀ Inversion
          </BigButton>
          <BigButton
            onClick={() => patchTools({ chord: { ...tools.chord, inversion: tools.chord.inversion + 1 } })}
            disabled={tools.chord.inversion >= maxInversion(tools.chord)}
          >
            Inversion ▶
          </BigButton>
          <BigButton
            aria-pressed={tools.chord.removeRoot}
            onClick={() => {
              const removeRoot = !tools.chord.removeRoot;
              patchTools({
                chord: {
                  ...tools.chord,
                  removeRoot,
                  inversion: Math.min(tools.chord.inversion, maxInversion({ ...tools.chord, removeRoot })),
                },
              });
            }}
          >
            Leave out root
          </BigButton>
        </ScanGroup>
        <ScanGroup label="Done">
          <BigButton variant="primary" onClick={() => setDialog(null)}>
            Done
          </BigButton>
        </ScanGroup>
      </Dialog>

      <Dialog open={dialog === 'clear'} title="Clear the song?" onClose={() => setDialog(null)}>
        <p>This removes all {song.notes.length} notes. You can bring them back with Undo.</p>
        <ScanGroup label="Clear the song?">
          <BigButton variant="quiet" onClick={() => setDialog(null)}>
            Keep my notes
          </BigButton>
          <BigButton
            variant="danger"
            onClick={() => {
              dispatch({ type: 'clear' });
              setDialog(null);
              say('Cleared. Undo brings the notes back.');
            }}
          >
            Clear all notes
          </BigButton>
        </ScanGroup>
      </Dialog>

      <Dialog open={dialog === 'settings'} title="Settings" onClose={() => setDialog(null)}>
        <SettingsPanel />
      </Dialog>
    </div>
  );
}

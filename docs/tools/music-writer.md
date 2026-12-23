# Music Writer

**Status:** MVP · grew out of `notion-access`

A piano roll for people who can't use a keyboard and mouse: write melodies and
chords by touch, one- or two-switch scanning, dwell (head pointer, eye gaze)
or keyboard, hear them played, and save a MIDI file that opens in Notion,
MuseScore, GarageBand or any notation program.

## What carried over from notion-access

| notion-access (Keyboard Maestro + Accessibility Keyboard) | Music Writer |
|---|---|
| Piano panels and note/octave pickers (octaves 0–7) | One octave of rows at a time; Higher / Lower move it |
| Scale-degree panels and key selection | Key + scale filter: only notes in the key are shown, so fewer, bigger targets |
| Chord builder (triads, 6ths, 7ths, 9ths, 13ths, diminished, augmented, sus4) | Chords mode with the same chord set |
| Inversions 1–4, Remove Root | Inversion ◀ ▶, Leave out root |
| Play, Stop, Rewind | Play song, Play bar, Stop (Escape also stops) |
| Calibration (screen coordinates) | Not needed: it's a web page |

## Design

- **Grid:** rows are pitches (highest first), columns are half beats; one bar
  (8 columns) on screen at a time. Each row is a scan group, so scanning is
  row, then cell. Arrow keys move a single tab stop around the grid.
- **Notes are never color alone:** a note cell is filled and shows ● where it
  starts and ━ where it is held. The playhead is a dashed frame.
- **Every change can be undone.** Clearing the song asks first.
- **Sound:** a built-in Web Audio synth at a capped volume. Nothing plays on
  page load; Stop is always in the first control group.
- **Storage:** the song lives in this browser (`access-suite:music-writer:*`)
  and is included in Settings → Your data backups. Saved data is validated on
  load, so a damaged backup can't break the page.
- **No network:** no AI, no analytics, no account. This page's Content
  Security Policy allows no connections at all (`connect-src 'self'`).

## Not yet

- Note durations longer than a bar, ties, rests as objects, dynamics.
- More than one part/track, other time signatures, MusicXML export.
- Importing a MIDI file.
- Sound samples (piano) instead of a simple synth.

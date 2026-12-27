import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { AccessInput, Scanner, SettingsProvider, type Settings } from '@access-suite/access-ui';
import { App, SONG_KEY } from './App';

function renderApp(initial?: Partial<Settings>) {
  return render(
    <SettingsProvider initial={initial}>
      <AccessInput>
        <App />
      </AccessInput>
    </SettingsProvider>,
  );
}

const cell = (name: RegExp) => screen.getByRole('button', { name });
const saved = () => JSON.parse(localStorage.getItem(SONG_KEY) ?? 'null');

/** Enough of the Web Audio API to run playback in jsdom, recording what plays. */
const played: number[] = [];
class FakeParam {
  value = 0;
  setValueAtTime() {}
  linearRampToValueAtTime() {}
  setTargetAtTime() {}
}
class FakeNode {
  gain = new FakeParam();
  frequency = new FakeParam();
  type = '';
  connect(n: FakeNode) {
    return n;
  }
  disconnect() {}
  start() {
    played.push(this.frequency.value);
  }
  stop() {}
}
class FakeAudioContext {
  currentTime = 0;
  destination = new FakeNode();
  createGain() {
    return new FakeNode();
  }
  createOscillator() {
    return new FakeNode();
  }
  resume() {
    return Promise.resolve();
  }
}

beforeEach(() => {
  played.length = 0;
  vi.stubGlobal('AudioContext', FakeAudioContext);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Music Writer', () => {
  it('writes and removes a note, and keeps the song on this device', async () => {
    const user = userEvent.setup();
    renderApp();
    await user.click(cell(/^C 4, bar 1, beat 1: empty$/));
    expect(cell(/^C 4, bar 1, beat 1: quarter note starts$/)).toBeInTheDocument();
    expect(cell(/^C 4, bar 1, beat 1 and a half: note continues$/)).toBeInTheDocument();
    expect(saved().notes).toEqual([{ pitch: 60, start: 0, length: 2 }]);
    expect(screen.getAllByRole('status').at(-1)).toHaveTextContent(/Added C 4, quarter note, at bar 1, beat 1/);

    await user.click(cell(/^C 4, bar 1, beat 1 and a half: note continues$/));
    expect(saved().notes).toEqual([]);
  });

  it('places a chord with the chosen inversion', async () => {
    const user = userEvent.setup();
    renderApp();
    await user.click(screen.getByRole('button', { name: '♫ Chords' }));
    await user.click(screen.getByRole('button', { name: /^Chord type: Major/ }));
    const dialog = screen.getByRole('dialog', { name: 'Chord type' });
    await user.click(within(dialog).getByRole('button', { name: 'Minor triad' }));
    await user.click(within(dialog).getByRole('button', { name: 'Inversion ▶' }));
    await user.click(within(dialog).getByRole('button', { name: 'Done' }));
    await user.click(cell(/^A 4, bar 1, beat 1: empty$/));
    // A minor, first inversion: C5 E5 A5
    expect(saved().notes.map((n: { pitch: number }) => n.pitch)).toEqual([72, 76, 81]);
  });

  it('undoes, and asks before clearing the whole song', async () => {
    const user = userEvent.setup();
    renderApp();
    await user.click(cell(/^E 4, bar 1, beat 2: empty$/));
    await user.click(screen.getByRole('button', { name: 'Clear song…' }));
    const dialog = screen.getByRole('dialog', { name: 'Clear the song?' });
    await user.click(within(dialog).getByRole('button', { name: 'Keep my notes' }));
    expect(saved().notes).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Clear song…' }));
    await user.click(screen.getByRole('button', { name: 'Clear all notes' }));
    expect(saved().notes).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: '↶ Undo' }));
    expect(saved().notes).toHaveLength(1);
  });

  it('moves around the grid with arrow keys, one tab stop', async () => {
    const user = userEvent.setup();
    renderApp();
    const cells = screen.getAllByRole('gridcell').map((g) => g.querySelector('button')!);
    expect(cells.filter((b) => b.tabIndex === 0)).toHaveLength(1);
    cells.find((b) => b.tabIndex === 0)!.focus();
    await user.keyboard('{ArrowDown}{ArrowRight}{ArrowRight}');
    expect(document.activeElement).toHaveAccessibleName(/^B 4, bar 1, beat 2: empty$/);
    await user.keyboard('{Enter}');
    expect(saved().notes).toEqual([{ pitch: 71, start: 2, length: 2 }]);
  });

  it('dwell writes a note when the pointer rests on a cell', () => {
    vi.useFakeTimers();
    renderApp({ inputMode: 'dwell', dwellMs: 800 });
    const target = cell(/^G 4, bar 1, beat 3: empty$/);
    fireEvent.pointerOver(target, { pointerType: 'mouse' });
    act(() => vi.advanceTimersByTime(799));
    expect(saved().notes).toEqual([]);
    act(() => vi.advanceTimersByTime(2));
    expect(saved().notes).toEqual([{ pitch: 67, start: 4, length: 2 }]);
  });

  it('previews a note when written, and Stop silences playback', async () => {
    const user = userEvent.setup();
    renderApp();
    await user.click(cell(/^A 4, bar 1, beat 1: empty$/));
    expect(played).toEqual([440]);
    await user.click(screen.getByRole('button', { name: '▶ Play song' }));
    expect(played).toEqual([440, 440]);
    await user.click(screen.getByRole('button', { name: '■ Stop' }));
    expect(screen.getByRole('button', { name: '▶ Play song' })).toBeInTheDocument();
  });

  it('still writes music and says so when the browser has no sound', async () => {
    vi.stubGlobal('AudioContext', undefined);
    const user = userEvent.setup();
    renderApp();
    expect(screen.getByText(/can’t play sound/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '▶ Play song' })).toBeDisabled();
    await user.click(cell(/^C 4, bar 1, beat 1: empty$/));
    expect(saved().notes).toHaveLength(1);
  });

  it('switch scanning reaches each note row as its own group', () => {
    renderApp();
    const groups = new Scanner(() => document).groups().map((g) => g.getAttribute('aria-label'));
    expect(groups).toEqual(expect.arrayContaining(['C 5', 'B 4', 'C 4', 'Play', 'Note length', 'Song']));
  });

  it('two-switch scanning writes a note: Space moves, Enter selects', async () => {
    const user = userEvent.setup();
    renderApp({ inputMode: 'scan-step', scanSpeak: false });
    const scanner = new Scanner(() => document);
    const order = scanner.groups().map((g) => g.getAttribute('aria-label'));
    const row = order.indexOf('C 4');
    for (let i = 0; i <= row; i++) await user.keyboard(' ');
    await user.keyboard('{Enter}'); // enter the C4 row; first cell highlighted
    await user.keyboard('{Enter}'); // write the note
    expect(saved().notes).toEqual([{ pitch: 60, start: 0, length: 2 }]);
  });

  it('has no automatically detectable accessibility problems (axe, WCAG 2.2 AA)', async () => {
    const { container } = renderApp();
    const results = await axe.run(container, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      // jsdom has no layout, so contrast is checked in the browser E2E scan instead.
      rules: { 'color-contrast': { enabled: false } },
    });
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`)).toEqual([]);
  });
});

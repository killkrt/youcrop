import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { type Shortcut, ShortcutList, useShortcuts } from './shortcuts.tsx';

afterEach(() => void vi.restoreAllMocks());

/** A page with a table of shortcuts, and things that can have the focus. */
function openPage() {
  const ran = { play: vi.fn(), mark: vi.fn(), step: vi.fn(), undo: vi.fn(), redo: vi.fn() };
  const pressed = vi.fn();
  const shortcuts: Shortcut[] = [
    { keys: ['Space'], does: 'Play', run: ran.play },
    { keys: ['I'], does: 'Mark', run: ran.mark },
    { keys: ['ArrowLeft'], does: 'Step', run: ran.step, repeats: true },
    { keys: ['Mod+Z'], does: 'Undo', run: ran.undo },
    { keys: ['Mod+Shift+Z', 'Ctrl+Y'], does: 'Redo', run: ran.redo },
  ];
  function Page() {
    useShortcuts(shortcuts);
    return (
      <>
        <button type="button" onClick={pressed}>
          Button
        </button>
        <input aria-label="Field" />
        <select aria-label="Choice">
          <option>Audio</option>
          <option>Video</option>
          <option>Zip</option>
        </select>
        <ShortcutList shortcuts={shortcuts} />
      </>
    );
  }
  const page = render(<Page />);
  return { ran, pressed, page };
}

/** Presses a key on what has the focus. Returns whether the browser is left to act on it too. */
function press(key: string, init: KeyboardEventInit = {}) {
  return fireEvent.keyDown(document.activeElement!, { key, ...init });
}

test('a key runs its action, and the browser does nothing more with it', () => {
  const { ran } = openPage();

  expect(press(' ')).toBe(false);
  expect(press('i')).toBe(false);

  expect(ran.play).toHaveBeenCalledOnce();
  expect(ran.mark).toHaveBeenCalledOnce();
});

test('a key does not reach what has the focus: a player would act on it too', () => {
  const { ran } = openPage();
  const reached = vi.fn();
  screen.getByRole('button').addEventListener('keydown', reached);
  screen.getByRole('button').focus();

  press('i');
  expect(ran.mark).toHaveBeenCalledOnce();
  expect(reached).not.toHaveBeenCalled();

  press('x');
  expect(reached).toHaveBeenCalledOnce();
});

test('a letter works with Caps Lock on', () => {
  const { ran } = openPage();
  press('I');
  expect(ran.mark).toHaveBeenCalledOnce();
});

test.each<[string, KeyboardEventInit]>([
  ['i', { ctrlKey: true }],
  ['i', { metaKey: true }],
  ['I', { shiftKey: true }],
  ['ArrowLeft', { altKey: true }],
  ['ArrowLeft', { metaKey: true }],
  ['z', {}],
  ['z', { altKey: true, ctrlKey: true }],
  ['z', { metaKey: true, ctrlKey: true }],
  // Opens the history in some browsers on a Mac.
  ['y', { metaKey: true }],
  ['x', {}],
])('%s with %o is left to the browser', (key, init) => {
  const { ran } = openPage();

  expect(press(key, init)).toBe(true);

  for (const run of Object.values(ran)) expect(run).not.toHaveBeenCalled();
});

test('Mod is either Ctrl or Command, and Ctrl is only Ctrl', () => {
  const { ran } = openPage();

  press('z', { ctrlKey: true });
  press('z', { metaKey: true });
  expect(ran.undo).toHaveBeenCalledTimes(2);
  expect(ran.redo).not.toHaveBeenCalled();

  press('Z', { ctrlKey: true, shiftKey: true });
  press('y', { ctrlKey: true });
  expect(ran.redo).toHaveBeenCalledTimes(2);
  expect(ran.undo).toHaveBeenCalledTimes(2);
});

test('a key held down repeats only the actions made for it', () => {
  const { ran } = openPage();

  expect(press(' ', { repeat: true })).toBe(false);
  press('ArrowLeft', { repeat: true });

  expect(ran.play).not.toHaveBeenCalled();
  expect(ran.step).toHaveBeenCalledOnce();
});

test('no shortcut runs while the focus is in a field', () => {
  const { ran } = openPage();
  screen.getByLabelText('Field').focus();

  expect(press('i')).toBe(true);
  expect(press(' ')).toBe(true);
  expect(press('z', { ctrlKey: true })).toBe(true);

  for (const run of Object.values(ran)) expect(run).not.toHaveBeenCalled();
});

test('with the focus on a menu, the keys that choose from it are left to it', () => {
  vi.useFakeTimers({ toFake: ['performance'] });
  onTestFinished(() => void vi.useRealTimers());
  const { ran } = openPage();
  screen.getByLabelText('Choice').focus();

  expect(press(' ')).toBe(true);
  expect(press('ArrowLeft')).toBe(true);
  // A name can be typed whole, also when a letter inside it has a shortcut.
  for (const letter of 'audio') expect(press(letter)).toBe(true);
  vi.advanceTimersByTime(900);
  expect(press('i')).toBe(true);

  for (const run of Object.values(ran)) expect(run).not.toHaveBeenCalled();
});

test('with the focus on a menu, a key that chooses nothing from it is a shortcut', () => {
  vi.useFakeTimers({ toFake: ['performance'] });
  onTestFinished(() => void vi.useRealTimers());
  const { ran } = openPage();
  screen.getByLabelText('Choice').focus();

  expect(press('i')).toBe(false);
  expect(press('z', { ctrlKey: true })).toBe(false);
  expect(ran.mark).toHaveBeenCalledOnce();
  expect(ran.undo).toHaveBeenCalledOnce();

  // The browser forgets what was typed after a second.
  press('v');
  vi.advanceTimersByTime(1100);
  expect(press('i')).toBe(false);
  expect(ran.mark).toHaveBeenCalledTimes(2);
});

test('Space on a button reached with the keyboard presses the button, and nothing else', async () => {
  const { ran, pressed } = openPage();

  await userEvent.tab();
  expect(screen.getByRole('button')).toHaveFocus();
  await userEvent.keyboard(' ');

  expect(pressed).toHaveBeenCalledOnce();
  expect(ran.play).not.toHaveBeenCalled();
});

test('after a click on a button, Space is the shortcut again', async () => {
  const { ran, pressed } = openPage();

  await userEvent.click(screen.getByRole('button'));
  await userEvent.keyboard(' ');

  expect(pressed).toHaveBeenCalledOnce();
  expect(ran.play).toHaveBeenCalledOnce();
});

test.each([
  ['MacIntel', ['Space', 'I', '←', '⌘ Z', '⌘ ⇧ Z or Ctrl Y']],
  ['Win32', ['Space', 'I', '←', 'Ctrl Z', 'Ctrl Shift Z or Ctrl Y']],
])('the shortcuts are listed, with the names their keys have on %s', (platform, names) => {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
  openPage();
  expect(screen.getAllByRole('definition').map((item) => item.textContent)).toEqual(names);
});

test('no shortcut runs once the page is gone', () => {
  const { ran, page } = openPage();
  page.unmount();
  fireEvent.keyDown(document.body, { key: 'i' });
  expect(ran.mark).not.toHaveBeenCalled();
});

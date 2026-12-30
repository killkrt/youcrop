import { Fragment, useEffect, useEffectEvent, useRef } from 'react';
import { Icon } from './Icon.tsx';

/** One line of the page's table of shortcuts. */
export interface Shortcut {
  /**
   * The combinations that run it, such as "I", "ArrowLeft" or "Mod+Shift+Z".
   * "Mod" is Ctrl or Command, "Ctrl" is only Ctrl. A combination runs with
   * exactly these modifiers: the browser keeps all the others.
   */
  keys: string[];
  /** What it does, in words for the user. */
  does: string;
  run(): void;
  /** Whether it runs again and again while the key is held down. */
  repeats?: boolean;
}

/** Runs the shortcuts from anywhere in the page, except where the key already has a use. */
export function useShortcuts(shortcuts: readonly Shortcut[]): void {
  /** When a menu last got a key to choose by name, by the clock of `performance`. */
  const typedInMenu = useRef(-Infinity);

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const { target } = event;
    if (event.isComposing || hasOwnUse(event)) return;
    if (target instanceof HTMLSelectElement) {
      const typing = performance.now() - typedInMenu.current < TYPING_MS;
      if (choosesFrom(target, event, typing)) {
        if (isPrintable(event)) typedInMenu.current = performance.now();
        return;
      }
    }
    const shortcut = shortcuts.find(({ keys }) => keys.some((combo) => matches(event, combo)));
    if (shortcut === undefined) return;
    // Also when there is nothing to do: the browser has its own use for some of these keys.
    event.preventDefault();
    // Chrome's player acts on the keys it receives even so: do not let it have them.
    event.stopPropagation();
    if (!event.repeat || shortcut.repeats) shortcut.run();
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    document.addEventListener('keydown', listener, { capture: true });
    document.addEventListener('click', releaseButton);
    return () => {
      document.removeEventListener('keydown', listener, { capture: true });
      document.removeEventListener('click', releaseButton);
    };
  }, []);
}

/** What the user can press, always in sight. */
export function ShortcutList({ shortcuts }: { shortcuts: readonly Shortcut[] }) {
  return (
    <section className="panel">
      <h2 className="panel-title">
        <Icon name="keyboard" />
        Keyboard shortcuts
      </h2>
      <dl className="shortcuts">
        {shortcuts.map(({ keys, does }) => (
          <div key={does}>
            <dt>{does}</dt>
            <dd>
              {keys.map((combo, index) => (
                <Fragment key={combo}>
                  {index > 0 && ' or '}
                  <Combo combo={combo} />
                </Fragment>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Combo({ combo }: { combo: string }) {
  return combo.split('+').map((key, index) => (
    <Fragment key={key}>
      {index > 0 && ' '}
      <kbd>{keyName(key)}</kbd>
    </Fragment>
  ));
}

function keyName(key: string): string {
  const mac = navigator.platform.startsWith('Mac');
  switch (key) {
    case 'Mod':
      return mac ? '⌘' : 'Ctrl';
    case 'Shift':
      return mac ? '⇧' : 'Shift';
    case 'ArrowLeft':
      return '←';
    case 'ArrowRight':
      return '→';
    default:
      return key;
  }
}

function matches(event: KeyboardEvent, combo: string): boolean {
  const modifiers = combo.split('+');
  const name = modifiers.pop()!;
  const key = name === 'Space' ? ' ' : name;
  const { ctrlKey, metaKey } = event;
  const command = modifiers.includes('Mod')
    ? ctrlKey !== metaKey
    : ctrlKey === modifiers.includes('Ctrl') && !metaKey;
  return (
    command &&
    event.key.toLowerCase() === key.toLowerCase() &&
    event.shiftKey === modifiers.includes('Shift') &&
    !event.altKey
  );
}

/** What a browser's own player acts on. */
const PLAYER_KEYS = [' ', 'ArrowLeft', 'ArrowRight'];

/** Whether what has the focus needs the key for itself. */
function hasOwnUse({ target, key }: KeyboardEvent): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('input, textarea, [contenteditable]') !== null) return true;
  // A player other than the one of the Source.
  if (PLAYER_KEYS.includes(key) && target.closest('[data-own-keys]') !== null) return true;
  return key === ' ' && target.closest('button, summary') !== null;
}

/** For this long after a letter, a browser adds the next ones to the name being typed in a menu. */
const TYPING_MS = 1000;

/**
 * Whether a menu with the focus needs the key to choose one of its options: by
 * moving through them, or by typing a name. `typing`: a name has been begun.
 */
function choosesFrom(menu: HTMLSelectElement, event: KeyboardEvent, typing: boolean): boolean {
  if (event.ctrlKey || event.metaKey) return false;
  if (!isPrintable(event)) return true;
  const letter = event.key.toLowerCase();
  return typing || [...menu.options].some(({ text }) => text.toLowerCase().startsWith(letter));
}

/** Space opens a menu: it is not part of a name. */
function isPrintable({ key }: KeyboardEvent): boolean {
  return key.length === 1 && key !== ' ';
}

/**
 * Some browsers leave the focus on a button clicked with the mouse. Space would
 * then press it again, for example moving a mark just made, instead of playing.
 */
function releaseButton({ target, detail }: MouseEvent): void {
  const focused = document.activeElement;
  const withMouse = detail > 0;
  if (withMouse && focused instanceof HTMLButtonElement && focused.contains(target as Node)) {
    focused.blur();
  }
}

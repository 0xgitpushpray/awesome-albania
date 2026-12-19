// The signature move: a destination board re-lettered by hand. The new name is
// written on left to right, and the card swings a little on its hook.

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

// When the text is already legible (a typed query that has just settled), pass
// { wipe: false }: the card only swings, so the word never blanks out.
export function reletter(board: HTMLElement, text: HTMLElement, { wipe = true } = {}) {
  if (reduceMotion.matches) return;
  if (wipe) text.animate(
    [
      { clipPath: 'inset(-10% 100% -10% 0)', opacity: 0.4 },
      { clipPath: 'inset(-10% 0 -10% 0)', opacity: 1 },
    ],
    { duration: 380, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
  );
  const rest = getComputedStyle(board).rotate;
  const hang = rest === 'none' ? '0deg' : rest;
  board.animate([{ rotate: hang }, { rotate: '0.7deg', offset: 0.35 }, { rotate: hang }], {
    duration: 520,
    easing: 'cubic-bezier(0.33, 1, 0.68, 1)',
  });
}

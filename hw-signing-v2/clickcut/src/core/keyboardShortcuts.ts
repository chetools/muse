/**
 * Decision logic for the Delete/Backspace "delete selected pin"
 * shortcut (wired in App.tsx; the binding is listed in the shortcuts
 * help).
 *
 * The shortcut fires unless the keystroke belongs to a text-entry
 * context: a text-like input, a textarea, a select, or a
 * contentEditable element. Non-text controls (range sliders,
 * checkboxes, buttons, the canvas, the page body) do NOT block it —
 * adjusting a slider and then pressing Delete must still remove the
 * selected pin. An open dialog also blocks it: Delete must not reach
 * through a modal and delete a pin behind it.
 */

export interface ShortcutTargetLike {
  tagName?: string;
  type?: string;
  isContentEditable?: boolean;
}

const TEXT_INPUT_TYPES = new Set([
  '',
  'text',
  'search',
  'url',
  'tel',
  'email',
  'password',
  'number',
  'date',
  'time',
  'datetime-local',
  'month',
  'week',
]);

export function isTextEntryTarget(
  target: ShortcutTargetLike | null | undefined,
): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = (target.tagName ?? '').toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    return TEXT_INPUT_TYPES.has((target.type ?? 'text').toLowerCase());
  }
  return false;
}

export interface DeleteMarkerShortcutContext {
  key: string;
  target: ShortcutTargetLike | null | undefined;
  dialogOpen: boolean;
  hasActiveTake: boolean;
  selectedMarkerId: string | null;
}

export function shouldDeleteSelectedMarker(
  ctx: DeleteMarkerShortcutContext,
): boolean {
  if (ctx.key !== 'Delete' && ctx.key !== 'Backspace') return false;
  if (ctx.dialogOpen) return false;
  if (isTextEntryTarget(ctx.target)) return false;
  return ctx.hasActiveTake && Boolean(ctx.selectedMarkerId);
}

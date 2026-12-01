export type GlobalShortcutAction = 'open-search' | 'submit-active' | 'close-modal' | null;

export interface KeyboardShortcutEventLike {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}

export function matchGlobalShortcut(event: KeyboardShortcutEventLike): GlobalShortcutAction {
  const mod = Boolean(event.metaKey || event.ctrlKey);
  const key = (event.key || '').toLowerCase();

  if (mod && !event.altKey && key === 'k') {
    return 'open-search';
  }
  if (mod && !event.altKey && key === 'enter') {
    return 'submit-active';
  }
  if (key === 'escape') {
    return 'close-modal';
  }
  return null;
}

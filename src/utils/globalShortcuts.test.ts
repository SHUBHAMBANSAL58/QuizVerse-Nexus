import test from 'node:test';
import assert from 'node:assert/strict';
import { matchGlobalShortcut } from './globalShortcuts';

test('matchGlobalShortcut detects Cmd/Ctrl+K, Cmd/Ctrl+Enter, and Escape', () => {
  assert.equal(matchGlobalShortcut({ key: 'k', metaKey: true }), 'open-search');
  assert.equal(matchGlobalShortcut({ key: 'K', ctrlKey: true }), 'open-search');
  assert.equal(matchGlobalShortcut({ key: 'Enter', metaKey: true }), 'submit-active');
  assert.equal(matchGlobalShortcut({ key: 'Enter', ctrlKey: true }), 'submit-active');
  assert.equal(matchGlobalShortcut({ key: 'Escape' }), 'close-modal');
  assert.equal(matchGlobalShortcut({ key: 'k' }), null);
  assert.equal(matchGlobalShortcut({ key: 'k', altKey: true, ctrlKey: true }), null);
});

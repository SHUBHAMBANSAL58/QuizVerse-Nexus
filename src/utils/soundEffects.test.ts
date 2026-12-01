import test from 'node:test';
import assert from 'node:assert/strict';
import { CHIME_PRESETS, getSoundEnabled, playChime, setSoundEnabled } from './soundEffects';

test('CHIME_PRESETS defines pleasant ascending harmonic envelopes for milestone, achievement, and daily_challenge', () => {
  for (const kind of ['milestone', 'achievement', 'daily_challenge'] as const) {
    const notes = CHIME_PRESETS[kind];
    assert.ok(notes.length >= 2, `Expected >=2 notes for ${kind}`);
    for (let i = 0; i < notes.length; i++) {
      assert.ok(notes[i].freqHz > 200 && notes[i].freqHz < 2000);
      assert.ok(notes[i].gain > 0 && notes[i].gain <= 0.1);
      if (i > 0) {
        assert.ok(notes[i].delaySec > notes[i - 1].delaySec);
        assert.ok(notes[i].freqHz >= notes[i - 1].freqHz);
      }
    }
  }
});

test('playChime and preference helpers degrade cleanly in non-browser Node runtime', () => {
  assert.equal(getSoundEnabled(), true);
  assert.doesNotThrow(() => setSoundEnabled(false));
  assert.equal(playChime('achievement'), false);
});

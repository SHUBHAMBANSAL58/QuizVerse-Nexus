import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatSpeechErrorMessage,
  getSpeechRecognitionConstructor,
  isVoiceDictationEligible,
  mergeDictatedTranscript,
} from './speechDictation';

test('isVoiceDictationEligible enables dictation for short-form and long-form question types', () => {
  assert.equal(isVoiceDictationEligible('short_answer'), true);
  assert.equal(isVoiceDictationEligible('long_answer'), true);
  assert.equal(isVoiceDictationEligible('fill_blank'), true);
  assert.equal(isVoiceDictationEligible('multiple_choice'), false);
  assert.equal(isVoiceDictationEligible('numeric'), false);
});

test('getSpeechRecognitionConstructor detects standard and webkit SpeechRecognition safely', () => {
  class FakeSpeechRecognition {}
  assert.equal(getSpeechRecognitionConstructor(undefined), null);
  assert.equal(getSpeechRecognitionConstructor({}), null);
  assert.equal(
    getSpeechRecognitionConstructor({ SpeechRecognition: FakeSpeechRecognition }),
    FakeSpeechRecognition,
  );
  assert.equal(
    getSpeechRecognitionConstructor({ webkitSpeechRecognition: FakeSpeechRecognition }),
    FakeSpeechRecognition,
  );
});

test('mergeDictatedTranscript appends cleanly and capitalizes initial spoken input', () => {
  assert.equal(mergeDictatedTranscript('', 'quorum intersection guarantees safety'), 'Quorum intersection guarantees safety');
  assert.equal(mergeDictatedTranscript('Raft ensures ', '  leader election  '), 'Raft ensures leader election');
  assert.equal(mergeDictatedTranscript('Existing answer', '   '), 'Existing answer');
});

test('formatSpeechErrorMessage maps browser error codes cleanly', () => {
  assert.ok(formatSpeechErrorMessage('not-allowed').includes('Microphone permission'));
  assert.ok(formatSpeechErrorMessage('no-speech').includes('No speech'));
  assert.equal(formatSpeechErrorMessage('aborted'), '');
});

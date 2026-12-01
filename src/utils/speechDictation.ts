import type { QuestionType } from '../types/quiz';

export interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence?: number;
}

export interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

export interface SpeechRecognitionResultEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

export interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

export interface SpeechRecognitionInstanceLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export type SpeechRecognitionConstructorLike = new () => SpeechRecognitionInstanceLike;

export function isVoiceDictationEligible(questionType: QuestionType): boolean {
  return (
    questionType === 'short_answer' ||
    questionType === 'long_answer' ||
    questionType === 'fill_blank'
  );
}

export function getSpeechRecognitionConstructor(
  win: unknown = typeof window !== 'undefined' ? window : undefined,
): SpeechRecognitionConstructorLike | null {
  if (!win || typeof win !== 'object') return null;
  const w = win as Record<string, unknown>;
  const ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return typeof ctor === 'function' ? (ctor as SpeechRecognitionConstructorLike) : null;
}

export function mergeDictatedTranscript(existingValue: string, incomingTranscript: string): string {
  const cleanIncoming = incomingTranscript.replace(/\s+/g, ' ').trim();
  if (!cleanIncoming) return existingValue;

  const trimmedExisting = existingValue.replace(/\s+$/, '');
  if (!trimmedExisting) {
    return cleanIncoming.charAt(0).toUpperCase() + cleanIncoming.slice(1);
  }

  return `${trimmedExisting} ${cleanIncoming}`;
}

export function formatSpeechErrorMessage(errorCode: string): string {
  switch (errorCode) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission was denied. Allow microphone access in your browser settings to dictate answers.';
    case 'no-speech':
      return 'No speech was detected. Try speaking closer to your microphone.';
    case 'audio-capture':
      return 'No active microphone was found on this device.';
    case 'network':
      return 'Speech recognition requires an active network connection in this browser.';
    case 'aborted':
      return '';
    default:
      return 'Voice dictation paused unexpectedly. You can continue typing or restart dictation.';
  }
}

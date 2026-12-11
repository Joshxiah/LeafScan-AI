/**
 * Text-to-speech for the "Read Aloud" buttons (expo-speech).
 *
 * Works fully offline: it uses the phone's own speech engine and never
 * calls an online API. Network voices are skipped on purpose (see
 * pickVoice) because they go silent without a connection.
 *
 * Three jobs live here:
 *
 *  1. VOICE CHOICE - English: en-PH, else en-US, else any en-*. Cebuano:
 *     a "ceb" voice if the phone has one (almost none do), else Filipino
 *     (fil / tl - it says Cebuano words far more naturally than English
 *     does), else the phone's default voice. Chosen once per language
 *     and cached.
 *
 *  2. ONE SHARED READING STATE for the whole app. Every button has an id;
 *     the store knows which id is reading. Each reading also gets a
 *     session number, and the speech callbacks of a session that was
 *     stopped or replaced are ignored - a late onDone/onStopped from the
 *     old reading can never reset or interrupt the new one.
 *
 *  3. LONG TEXT - cleaned (see speechText.ts), cut into chunks of at most
 *     ~3000 characters (Android refuses longer speak() calls) and spoken
 *     one after another. The next chunk starts only if the session is
 *     still the current one, and the button goes back to normal only
 *     after the LAST chunk.
 */

import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import * as Speech from 'expo-speech';

import type { Language } from '../i18n/translations';
import { MAX_CHUNK_CHARS, cleanForSpeech, splitIntoChunks } from './speechText';

/** A little slower than normal (1.0) so it is easier to follow. */
const SPEECH_RATE = 0.9;

/** getAvailableVoicesAsync() never answers on a phone with no speech engine, so give up after this. */
const VOICE_LIST_TIMEOUT_MS = 5000;
/** Some Android phones return no voices on the first call: the engine is still starting. */
const VOICE_RETRY_DELAY_MS = 1000;

// ---------------------------------------------------------------------------
// Voice choice
// ---------------------------------------------------------------------------

/** The parts of a Speech.Voice that matter here (so this can be tested without the native module). */
export interface VoiceInfo {
  identifier: string;
  name: string;
  quality: string;
  language: string;
}

/** What to pass to Speech.speak(). An empty object means "the phone's default voice". */
export interface VoiceChoice {
  voice?: string;
  language?: string;
}

/** "fil_PH" / "fil-PH" -> "fil-ph". Phones are not consistent about this. */
function normalizeLanguage(voice: VoiceInfo): string {
  return voice.language.replace(/_/g, '-').toLowerCase();
}

/** Android names network voices like "en-us-x-tpf-network". They need a connection, so never pick one. */
function isNetworkVoice(voice: VoiceInfo): boolean {
  return /network/i.test(voice.identifier) || /network/i.test(voice.name);
}

/** Lower is better: the preferred language order first, then installed ("local") voices, then enhanced quality. */
function rank(voice: VoiceInfo, preferred: string[]): number {
  const index = preferred.indexOf(normalizeLanguage(voice));
  const languageScore = index === -1 ? preferred.length : index;
  const localScore = /local/i.test(voice.identifier) ? 0 : 1;
  const qualityScore = voice.quality === 'Enhanced' ? 0 : 1;
  return languageScore * 100 + localScore * 10 + qualityScore;
}

function best(
  voices: VoiceInfo[],
  matches: (language: string) => boolean,
  preferred: string[],
): VoiceInfo | undefined {
  return voices
    .filter((voice) => matches(normalizeLanguage(voice)))
    .sort((a, b) => rank(a, preferred) - rank(b, preferred))[0];
}

/**
 * Picks the voice for a language from the phone's voice list (see the
 * file comment for the order). Network voices are ignored. Language codes
 * are matched loosely: "fil" or "tl" for Filipino (some phones call it
 * Tagalog), "en" / "en-*" for English, with "_" or "-".
 */
export function pickVoice(voices: VoiceInfo[], language: Language): VoiceChoice {
  const offline = voices.filter((voice) => !isNetworkVoice(voice));

  const found =
    language === 'en'
      ? best(offline, (l) => l === 'en' || l.startsWith('en-'), ['en-ph', 'en-us'])
      : (best(offline, (l) => l === 'ceb' || l.startsWith('ceb-'), ['ceb']) ??
        best(offline, (l) => /^(?:fil|tl)(?:-|$)/.test(l), ['fil-ph', 'tl-ph', 'fil', 'tl']));

  if (found) return { voice: found.identifier };
  // No suitable installed voice: English still asks for en-US, Cebuano takes the phone's default.
  return language === 'en' ? { language: 'en-US' } : {};
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** One attempt at the voice list. Never throws; "no answer" and "error" both come back as []. */
async function fetchVoices(): Promise<VoiceInfo[]> {
  try {
    const voices = await Promise.race([
      Speech.getAvailableVoicesAsync(),
      delay(VOICE_LIST_TIMEOUT_MS).then(() => [] as Speech.Voice[]),
    ]);
    return voices ?? [];
  } catch {
    return [];
  }
}

let voiceList: VoiceInfo[] | null = null;
let voiceListLoading: Promise<VoiceInfo[]> | null = null;
const choices: Partial<Record<Language, VoiceChoice>> = {};

/**
 * The phone's voices. If the first answer is empty (engine still starting),
 * waits a second and asks once more. Only a non-empty list is remembered,
 * so a phone that was not ready is asked again on the next tap.
 */
function loadVoices(): Promise<VoiceInfo[]> {
  if (voiceList) return Promise.resolve(voiceList);
  if (!voiceListLoading) {
    voiceListLoading = (async () => {
      let voices = await fetchVoices();
      if (voices.length === 0) {
        await delay(VOICE_RETRY_DELAY_MS);
        voices = await fetchVoices();
      }
      if (voices.length > 0) voiceList = voices;
      return voices;
    })().finally(() => {
      voiceListLoading = null;
    });
  }
  return voiceListLoading;
}

/** The cached voice for a language, or null when the phone has no text-to-speech at all. */
async function chooseVoice(language: Language): Promise<VoiceChoice | null> {
  const cached = choices[language];
  if (cached) return cached;

  const voices = await loadVoices();
  if (voices.length === 0) return null;

  const choice = pickVoice(voices, language);
  choices[language] = choice;
  return choice;
}

/** Looks up the voice list ahead of time (call once when the app starts) so the first tap is instant. */
export async function prepareTts(): Promise<void> {
  await Promise.all([chooseVoice('en'), chooseVoice('ceb')]);
}

// ---------------------------------------------------------------------------
// Shared reading state
// ---------------------------------------------------------------------------

/** The button that is reading right now (null = nobody). */
let activeId: string | null = null;
/** Bumped whenever a reading starts, stops or ends; callbacks of an older number are ignored. */
let session = 0;
const listeners = new Set<() => void>();

function setActive(id: string | null): void {
  if (activeId === id) return;
  activeId = id;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** True while the button with this id is the one reading. Re-renders the button when that changes. */
export function useIsReading(id: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => activeId === id,
    () => false,
  );
}

/** Ends a reading that finished (or failed) on its own - but only if it is still the current one. */
function closeSession(mine: number): void {
  if (mine !== session) return;
  session += 1;
  setActive(null);
}

let watchingAppState = false;

/** Reading must not carry on once the app is no longer on screen. */
function watchAppState(): void {
  if (watchingAppState) return;
  watchingAppState = true;
  AppState.addEventListener('change', (state) => {
    if (state !== 'active') stopReading();
  });
}

/** Stops whatever is being read, whichever button started it. */
export function stopReading(): void {
  if (activeId === null) return;
  session += 1; // anything the old reading still reports is now ignored
  setActive(null);
  Speech.stop().catch(() => {});
}

/** Stops the reading only if it belongs to this button (a button leaving the screen must not silence another). */
export function stopReadingIf(id: string): void {
  if (activeId === id) stopReading();
}

export interface StartReadingOptions {
  /** The button's id (see useIsReading). */
  id: string;
  /** The text to read; markdown, bullets and emojis are removed first. */
  text: string;
  language: Language;
  /** Called when the phone cannot speak at all (no engine / no voice, or the very first chunk failed). */
  onUnavailable?: () => void;
}

/**
 * Starts reading, replacing whatever was being read. The button shows
 * "Stop" immediately; it goes back to normal when the last chunk is done,
 * when stopReading() runs, or when another button takes over.
 */
export async function startReading(options: StartReadingOptions): Promise<void> {
  const { id, text, language, onUnavailable } = options;

  const mine = (session += 1);
  setActive(id);
  watchAppState();

  const maxChunk = Math.min(MAX_CHUNK_CHARS, Speech.maxSpeechInputLength - 100);
  const chunks = splitIntoChunks(cleanForSpeech(text), maxChunk);
  if (chunks.length === 0) {
    closeSession(mine);
    return;
  }

  // Only one reading at a time: silence whatever was talking before.
  try {
    await Speech.stop();
  } catch {
    // Nothing was speaking.
  }
  if (mine !== session) return; // stopped, or another button took over, meanwhile

  const choice = await chooseVoice(language);
  if (mine !== session) return;
  if (!choice) {
    closeSession(mine);
    onUnavailable?.();
    return;
  }

  let spoke = false;

  const speakChunk = (index: number): void => {
    if (mine !== session) return; // cancelled or replaced: do not speak the next chunk
    if (index >= chunks.length) {
      closeSession(mine); // the LAST chunk is done
      return;
    }

    const failed = (): void => {
      if (mine !== session) return;
      closeSession(mine);
      // Nothing was ever heard: the phone cannot really speak (e.g. its voice needs a connection).
      if (!spoke) onUnavailable?.();
    };

    try {
      Speech.speak(chunks[index], {
        ...choice,
        rate: SPEECH_RATE,
        onStart: () => {
          if (mine === session) spoke = true;
        },
        onDone: () => speakChunk(index + 1),
        onStopped: () => closeSession(mine),
        onError: failed,
      });
    } catch {
      failed();
    }
  };

  speakChunk(0);
}

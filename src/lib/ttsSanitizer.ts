/**
 * Sanitizes plain speech text for SSML-based neural TTS providers (such as Edge TTS)
 * so product names containing "&", "<", ">", quotes, or control chars never break synthesis.
 */
export function sanitizeTtsTextForSsml(input: string): string {
  const cleaned = input
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return cleaned
    .replace(/&/g, ' and ')
    .replace(/[<>"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export type SupportedTtsLanguage = 'en' | 'ta' | 'hi' | 'te' | 'ml' | 'kn';

export interface LanguageOption {
  code: SupportedTtsLanguage;
  label: string;
  nativeLabel: string;
  edgeVoice: string;
  bcp47: string;
}

export const LANGUAGE_OPTIONS: ReadonlyArray<LanguageOption> = [
  { code: 'en', label: 'English', nativeLabel: 'English', edgeVoice: 'en-US-AriaNeural', bcp47: 'en-US' },
  { code: 'ta', label: 'Tamil', nativeLabel: 'தமிழ் (Tamil)', edgeVoice: 'ta-IN-PallaviNeural', bcp47: 'ta-IN' },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी (Hindi)', edgeVoice: 'hi-IN-SwaraNeural', bcp47: 'hi-IN' },
  { code: 'te', label: 'Telugu', nativeLabel: 'తెలుగు (Telugu)', edgeVoice: 'te-IN-ShrutiNeural', bcp47: 'te-IN' },
  { code: 'ml', label: 'Malayalam', nativeLabel: 'മലയാളം (Malayalam)', edgeVoice: 'ml-IN-SobhanaNeural', bcp47: 'ml-IN' },
  { code: 'kn', label: 'Kannada', nativeLabel: 'ಕನ್ನಡ (Kannada)', edgeVoice: 'kn-IN-SapnaNeural', bcp47: 'kn-IN' },
];

export function isSupportedLanguage(val: unknown): val is SupportedTtsLanguage {
  return LANGUAGE_OPTIONS.some((o) => o.code === val);
}

export function getLanguageOption(language: string): LanguageOption {
  return LANGUAGE_OPTIONS.find((o) => o.code === language) ?? LANGUAGE_OPTIONS[0];
}

export function selectEdgeVoiceForLanguage(language: string): string {
  return getLanguageOption(language).edgeVoice;
}

/**
 * Truncates speech text cleanly at a sentence or word boundary so TTS providers
 * never reject long nutrition explanations with HTTP 400.
 */
export function truncateForTts(input: string, maxChars = 580): string {
  const clean = input.replace(/\s+/g, ' ').trim();
  if (!clean || clean.length <= maxChars) return clean;
  const slice = clean.slice(0, maxChars);
  const lastSentenceEnd = Math.max(
    slice.lastIndexOf('. '),
    slice.lastIndexOf('! '),
    slice.lastIndexOf('? '),
    slice.lastIndexOf('। '),
  );
  if (lastSentenceEnd >= Math.floor(maxChars * 0.5)) {
    return slice.slice(0, lastSentenceEnd + 1).trim();
  }
  const lastSpace = slice.lastIndexOf(' ');
  if (lastSpace >= Math.floor(maxChars * 0.5)) {
    return slice.slice(0, lastSpace).trim();
  }
  return slice.trim();
}


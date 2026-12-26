import { useCallback, useEffect, useRef, useState } from 'react';
import { synthesizeSpeech } from '../lib/api';
import { getLanguageOption } from '../lib/ttsSanitizer';
import {
  loadAudioMuted,
  loadLanguage,
  loadVoiceTone,
  saveAudioMuted,
  saveLanguage,
  saveVoiceTone,
} from '../lib/storage';
import { AppLanguage, VoiceTone } from '../types/health';

// Valid tiny 44-byte silent WAV data URI used to unlock HTMLAudioElement fallback inside a user tap.
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export type AudioPlaybackStatus =
  | 'idle'
  | 'loading'
  | 'playing'
  | 'played'
  | 'blocked'
  | 'muted'
  | 'error';

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = window.atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function arrayBufferToBlobUrl(buffer: ArrayBuffer, mimeType: string): string {
  const blob = new Blob([buffer], { type: mimeType || 'audio/wav' });
  return URL.createObjectURL(blob);
}

function pickPreferredVoice(
  voices: SpeechSynthesisVoice[],
  language: AppLanguage,
): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null;
  if (language !== 'en') {
    const langRe = new RegExp(`^${language}(-|_|$)`, 'i');
    const bcpRe = new RegExp(`^${language}[-_]in$`, 'i');
    const matched = voices.filter((v) => langRe.test(v.lang));
    if (matched.length === 0) return null;
    return (
      matched.find((v) => v.default) ??
      matched.find((v) => bcpRe.test(v.lang)) ??
      matched.find((v) => v.localService) ??
      matched[0]
    );
  }
  const english = voices.filter((v) => /^en(-|_|$)/i.test(v.lang));
  const candidates = english.length > 0 ? english : voices;
  return (
    candidates.find((v) => v.localService && v.default) ??
    candidates.find((v) => v.localService) ??
    candidates.find((v) => v.default) ??
    candidates[0]
  );
}

function getAudioContextClass(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
    null
  );
}

export function useSpeechFeedback() {
  const hasWebSpeech =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined';

  const isSupported = typeof window !== 'undefined';

  const [language, setLanguageState] = useState<AppLanguage>(() =>
    typeof window !== 'undefined' ? loadLanguage() : 'en',
  );
  const [voiceTone, setVoiceToneState] = useState<VoiceTone>(() =>
    typeof window !== 'undefined' ? loadVoiceTone() : 'professional',
  );
  const [activeVoiceName, setActiveVoiceName] = useState<string | null>(null);
  const [muted, setMuted] = useState<boolean>(() =>
    typeof window !== 'undefined' ? loadAudioMuted() : false,
  );
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [audioStatus, setAudioStatus] = useState<AudioPlaybackStatus>(() =>
    typeof window !== 'undefined' && loadAudioMuted() ? 'muted' : 'idle',
  );
  const [audioError, setAudioError] = useState<string | null>(null);

  const lastMessageRef = useRef<string>('');
  const audioCtxRef = useRef<AudioContext | null>(null);
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const preferredVoiceRef = useRef<SpeechSynthesisVoice | null>(null);
  const requestSeqRef = useRef(0);
  const wavCacheRef = useRef<Map<string, { buffer: ArrayBuffer; mimeType: string }>>(new Map());
  const decodedCacheRef = useRef<Map<string, AudioBuffer>>(new Map());
  const unlockedElRef = useRef(false);
  const prewarmedRef = useRef(false);
  const mutedRef = useRef(muted);
  const loadingWatchdogRef = useRef<number | null>(null);
  const playingWatchdogRef = useRef<number | null>(null);
  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const clearWatchdogs = useCallback(() => {
    if (loadingWatchdogRef.current !== null) {
      window.clearTimeout(loadingWatchdogRef.current);
      loadingWatchdogRef.current = null;
    }
    if (playingWatchdogRef.current !== null) {
      window.clearTimeout(playingWatchdogRef.current);
      playingWatchdogRef.current = null;
    }
  }, []);

  // Safety watchdogs guarantee audioStatus can NEVER stay stuck at 'loading' or 'playing'
  // (e.g., if Chrome/Zoom switches audio devices and drops onended/onerror).
  useEffect(() => {
    clearWatchdogs();
    if (audioStatus === 'loading') {
      loadingWatchdogRef.current = window.setTimeout(() => {
        loadingWatchdogRef.current = null;
        setIsSpeaking(false);
        setAudioStatus((prev) => (prev === 'loading' ? 'error' : prev));
      }, 11_000);
    } else if (audioStatus === 'playing') {
      playingWatchdogRef.current = window.setTimeout(() => {
        playingWatchdogRef.current = null;
        setIsSpeaking(false);
        setAudioStatus((prev) => (prev === 'playing' ? 'played' : prev));
      }, 22_000);
    }
    return clearWatchdogs;
  }, [audioStatus, clearWatchdogs]);

  const getOrCreateAudioCtx = useCallback((): AudioContext | null => {
    const AudioCtx = getAudioContextClass();
    if (!AudioCtx) return null;
    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
      audioCtxRef.current = new AudioCtx();
    }
    return audioCtxRef.current;
  }, []);

  const getAudioEl = useCallback((): HTMLAudioElement | null => {
    if (typeof window === 'undefined') return null;
    if (!audioElRef.current) {
      const el = new Audio();
      el.preload = 'auto';
      el.volume = 1;
      el.setAttribute('playsinline', 'true');
      audioElRef.current = el;
    }
    return audioElRef.current;
  }, []);

  useEffect(() => {
    if (!hasWebSpeech) return;
    const loadVoices = () => {
      try {
        const picked = pickPreferredVoice(window.speechSynthesis.getVoices(), language);
        preferredVoiceRef.current = picked;
        setActiveVoiceName(`${getLanguageOption(language).edgeVoice} (Neural)`);
      } catch {
        preferredVoiceRef.current = null;
        setActiveVoiceName(`${getLanguageOption(language).edgeVoice} (Neural)`);
      }
    };
    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
    };
  }, [hasWebSpeech, language]);

  useEffect(() => {
    const cache = wavCacheRef.current;
    const decodedCache = decodedCacheRef.current;
    return () => {
      cache.clear();
      decodedCache.clear();
      try {
        activeSourceRef.current?.stop();
      } catch {
        // Ignore stop errors on unmount.
      }
      if (audioElRef.current) {
        audioElRef.current.pause();
        audioElRef.current.src = '';
      }
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close().catch(() => undefined);
      }
    };
  }, []);

  /**
   * Stops currently playing speech WITHOUT closing/suspending AudioContext so it stays
   * permanently unlocked for asynchronous live auto-interaction alerts.
   */
  const stop = useCallback(() => {
    requestSeqRef.current += 1;
    clearWatchdogs();
    if (activeSourceRef.current) {
      try {
        activeSourceRef.current.onended = null;
        activeSourceRef.current.stop();
      } catch {
        // Ignore already-stopped AudioBufferSourceNode.
      }
      activeSourceRef.current = null;
    }
    if (audioElRef.current) {
      try {
        audioElRef.current.onended = null;
        audioElRef.current.onerror = null;
        audioElRef.current.pause();
        audioElRef.current.currentTime = 0;
      } catch {
        // Ignore pause errors.
      }
    }
    if (hasWebSpeech) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore cancel errors.
      }
    }
    activeUtteranceRef.current = null;
    setIsSpeaking(false);
    // Crucial: never leave audioStatus trapped at 'loading' or 'playing' after stop() or language switch!
    setAudioStatus((prev) =>
      prev === 'loading' || prev === 'playing'
        ? mutedRef.current
          ? 'muted'
          : 'idle'
        : prev,
    );
  }, [clearWatchdogs, hasWebSpeech]);

  /**
   * Must be called inside user click/tap handlers (Start Auto Detection, Start live detection,
   * Manual override, Scan Food, Test audio). Unlocks AudioContext permanently so async post-Gemini
   * speech plays automatically seconds or minutes later without autoplay rejection.
   */
  const unlock = useCallback(() => {
    if (typeof window === 'undefined') return;
    try {
      const ctx = getOrCreateAudioCtx();
      if (ctx) {
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => undefined);
        }
        // Play a 1-sample silent buffer inside the gesture to fully unlock iOS Safari & Chrome.
        const silent = ctx.createBuffer(1, 1, ctx.sampleRate);
        const src = ctx.createBufferSource();
        src.buffer = silent;
        src.connect(ctx.destination);
        src.start(0);
      }
    } catch {
      // Ignore AudioContext unlock edge cases.
    }

    if (hasWebSpeech) {
      try {
        window.speechSynthesis.resume?.();
      } catch {
        // Ignore speechSynthesis resume edge cases.
      }
    }

    const el = getAudioEl();
    if (el && !unlockedElRef.current) {
      try {
        el.src = SILENT_WAV_DATA_URI;
        el.volume = 0;
        const p = el.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            el.pause();
            el.currentTime = 0;
            el.volume = 1;
            unlockedElRef.current = true;
            setAudioBlocked(false);
          }).catch(() => {
            el.volume = 1;
          });
        } else {
          el.volume = 1;
          unlockedElRef.current = true;
        }
      } catch {
        el.volume = 1;
      }
    }

    // Pre-fetch short neural cue phrases once after unlock so live grasp cues play instantaneously.
    if (!prewarmedRef.current) {
      prewarmedRef.current = true;
      const cuePhrases =
        language === 'ta'
          ? [
              'ஒரு நிமிடம், இதை சரிபார்க்கிறேன்.',
              'ஒரு நிமிடம், இந்த பழத்தை சரிபார்க்கிறேன்.',
              'ஒரு நிமிடம், இந்த பானத்தை சரிபார்க்கிறேன்.',
            ]
          : [
              'Hold on, checking that item.',
              'Hold on, checking that fruit.',
              'Hold on, checking that drink.',
            ];
      for (const phrase of cuePhrases) {
        const cacheKey = `${language}:${phrase}`;
        if (wavCacheRef.current.has(cacheKey)) continue;
        void synthesizeSpeech(phrase, language)
          .then(async ({ mimeType, audioBase64 }) => {
            const buffer = base64ToArrayBuffer(audioBase64);
            wavCacheRef.current.set(cacheKey, { buffer, mimeType });
            const ctx = getOrCreateAudioCtx();
            if (ctx) {
              try {
                const decoded = await ctx.decodeAudioData(buffer.slice(0));
                decodedCacheRef.current.set(cacheKey, decoded);
              } catch {
                // Keep raw WAV fallback cached even if decodeAudioData fails.
              }
            }
          })
          .catch(() => undefined);
      }
    }
  }, [getAudioEl, getOrCreateAudioCtx, hasWebSpeech, language]);

  /**
   * Instant gentle 2-note confirmation chime played the moment a grasp triggers.
   */
  const playChime = useCallback(() => {
    if (muted || typeof window === 'undefined') return;
    try {
      const ctx = getOrCreateAudioCtx();
      if (!ctx) return;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => undefined);
      }
      const now = ctx.currentTime;
      const playTone = (freq: number, offset: number, duration: number) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + offset);
        gain.gain.setValueAtTime(0.001, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.16, now + offset + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + duration + 0.02);
      };
      playTone(587.33, 0, 0.14); // D5
      playTone(880, 0.11, 0.18); // A5
    } catch {
      // Ignore chime errors gracefully.
    }
  }, [getOrCreateAudioCtx, muted]);

  const speakWithBrowserFallback = useCallback(
    (clean: string, seq: number, onUnavailable?: () => void) => {
      if (!hasWebSpeech || seq !== requestSeqRef.current) {
        if (onUnavailable && seq === requestSeqRef.current) {
          onUnavailable();
          return;
        }
        setIsSpeaking(false);
        setAudioStatus('error');
        return;
      }
      try {
        window.speechSynthesis.resume?.();
        const utterance = new SpeechSynthesisUtterance(clean);
        const voice =
          preferredVoiceRef.current ??
          pickPreferredVoice(window.speechSynthesis.getVoices(), language);
        if (voice) {
          utterance.voice = voice;
          utterance.lang = voice.lang;
        } else {
          utterance.lang = getLanguageOption(language).bcp47;
        }
        utterance.volume = 1;
        utterance.rate = 0.98;
        utterance.pitch = 1.0;
        activeUtteranceRef.current = utterance;
        utterance.onstart = () => {
          if (seq === requestSeqRef.current) {
            setIsSpeaking(true);
            setAudioBlocked(false);
            setAudioStatus('playing');
          }
        };
        utterance.onend = () => {
          if (seq === requestSeqRef.current) {
            setIsSpeaking(false);
            setAudioStatus('played');
            activeUtteranceRef.current = null;
          }
        };
        utterance.onerror = (event) => {
          if (seq === requestSeqRef.current) {
            activeUtteranceRef.current = null;
            if (onUnavailable && (event.error === 'not-allowed' || event.error === 'synthesis-failed' || event.error === 'audio-busy')) {
              onUnavailable();
              return;
            }
            setIsSpeaking(false);
            if (event.error === 'not-allowed' || event.error === 'audio-busy') {
              setAudioBlocked(true);
              setAudioStatus('blocked');
            } else {
              setAudioStatus('error');
            }
          }
        };
        window.speechSynthesis.speak(utterance);
      } catch {
        if (onUnavailable && seq === requestSeqRef.current) {
          onUnavailable();
          return;
        }
        setIsSpeaking(false);
        setAudioBlocked(true);
        setAudioStatus('blocked');
      }
    },
    [hasWebSpeech, language],
  );

  const playWithHtmlAudioFallback = useCallback(
    (buffer: ArrayBuffer, mimeType: string, clean: string, seq: number) => {
      const el = getAudioEl();
      if (!el || seq !== requestSeqRef.current) {
        speakWithBrowserFallback(clean, seq);
        return;
      }
      const blobUrl = arrayBufferToBlobUrl(buffer, mimeType);
      el.onended = () => {
        URL.revokeObjectURL(blobUrl);
        if (seq === requestSeqRef.current) {
          setIsSpeaking(false);
          setAudioStatus('played');
        }
      };
      el.onerror = () => {
        URL.revokeObjectURL(blobUrl);
        if (seq === requestSeqRef.current) {
          speakWithBrowserFallback(clean, seq);
        }
      };
      el.volume = 1;
      el.src = blobUrl;
      const playPromise = el.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            if (seq === requestSeqRef.current) {
              setIsSpeaking(true);
              setAudioBlocked(false);
              setAudioStatus('playing');
              unlockedElRef.current = true;
            }
          })
          .catch(() => {
            URL.revokeObjectURL(blobUrl);
            if (seq === requestSeqRef.current) {
              setIsSpeaking(false);
              setAudioBlocked(true);
              setAudioStatus('blocked');
            }
          });
      }
    },
    [getAudioEl, speakWithBrowserFallback],
  );

  const playDecodedBuffer = useCallback(
    async (rawBuffer: ArrayBuffer, mimeType: string, clean: string, seq: number) => {
      const ctx = getOrCreateAudioCtx();
      if (ctx) {
        try {
          if (ctx.state === 'suspended') {
            await Promise.race([
              ctx.resume().catch(() => undefined),
              new Promise<void>((resolve) => window.setTimeout(resolve, 250)),
            ]);
          }
          let audioBuffer = decodedCacheRef.current.get(clean);
          if (!audioBuffer) {
            // Clone buffer because decodeAudioData detaches its input ArrayBuffer.
            audioBuffer = await ctx.decodeAudioData(rawBuffer.slice(0));
            if (decodedCacheRef.current.size >= 16) {
              const firstKey = decodedCacheRef.current.keys().next().value;
              if (firstKey) decodedCacheRef.current.delete(firstKey);
            }
            decodedCacheRef.current.set(clean, audioBuffer);
          }
          if (seq !== requestSeqRef.current) return;

          if (ctx.state === 'running') {
            const source = ctx.createBufferSource();
            source.buffer = audioBuffer;
            source.connect(ctx.destination);
            source.onended = () => {
              if (seq === requestSeqRef.current) {
                activeSourceRef.current = null;
                setIsSpeaking(false);
                setAudioStatus('played');
              }
            };
            activeSourceRef.current = source;
            source.start(0);
            setIsSpeaking(true);
            setAudioBlocked(false);
            setAudioStatus('playing');
            return;
          }
        } catch {
          // Fall through cleanly to HTMLAudioElement playback.
        }
      }

      if (seq !== requestSeqRef.current) return;
      playWithHtmlAudioFallback(rawBuffer, mimeType, clean, seq);
    },
    [getOrCreateAudioCtx, playWithHtmlAudioFallback],
  );

  /**
   * Zero-delay spoken cue played immediately upon grasp detection (<10ms from pre-decoded buffer,
   * or instant local speechSynthesis fallback if still warming up). Never waits on network TTS.
   */
  const speakInstant = useCallback(
    (text: string) => {
      const clean = text.trim();
      if (!clean || typeof window === 'undefined') return;
      if (muted) {
        setAudioStatus('muted');
        return;
      }

      stop();
      const seq = requestSeqRef.current;
      const cacheKey = `${language}:${clean}`;

      const preDecoded = decodedCacheRef.current.get(cacheKey);
      const cachedWav = wavCacheRef.current.get(cacheKey);
      const ctx = getOrCreateAudioCtx();

      if (preDecoded && ctx) {
        const playBufferNow = () => {
          if (seq !== requestSeqRef.current) return false;
          try {
            const source = ctx.createBufferSource();
            source.buffer = preDecoded;
            source.connect(ctx.destination);
            source.onended = () => {
              if (seq === requestSeqRef.current) {
                activeSourceRef.current = null;
                setIsSpeaking(false);
                setAudioStatus('played');
              }
            };
            activeSourceRef.current = source;
            source.start(0);
            setIsSpeaking(true);
            setAudioBlocked(false);
            setAudioStatus('playing');
            return true;
          } catch {
            return false;
          }
        };

        if (ctx.state === 'running' && playBufferNow()) {
          return;
        }

        if (ctx.state === 'suspended') {
          void Promise.race([
            ctx.resume().catch(() => undefined),
            new Promise<void>((resolve) => window.setTimeout(resolve, 180)),
          ]).then(() => {
            if (seq !== requestSeqRef.current) return;
            if (ctx.state === 'running' && playBufferNow()) return;
            if (cachedWav) {
              playWithHtmlAudioFallback(cachedWav.buffer, cachedWav.mimeType, clean, seq);
            } else {
              speakWithBrowserFallback(clean, seq);
            }
          });
          return;
        }
      }

      if (cachedWav) {
        void playDecodedBuffer(cachedWav.buffer, cachedWav.mimeType, cacheKey, seq);
        return;
      }

      // Always prefer our crisp unlimited neural /api/tts voice for BOTH English and Tamil.
      // Only fall back to local browser speechSynthesis if the network request fails.
      setAudioStatus('loading');
      void synthesizeSpeech(clean, language)
        .then(({ mimeType, audioBase64 }) => {
          if (seq !== requestSeqRef.current) return;
          setAudioError(null);
          const buffer = base64ToArrayBuffer(audioBase64);
          wavCacheRef.current.set(cacheKey, { buffer, mimeType });
          void playDecodedBuffer(buffer, mimeType, cacheKey, seq);
        })
        .catch((err) => {
          if (seq !== requestSeqRef.current) return;
          const hasMatchingVoice =
            hasWebSpeech &&
            Boolean(
              preferredVoiceRef.current ??
                pickPreferredVoice(window.speechSynthesis.getVoices(), language),
            );
          if (hasMatchingVoice) {
            speakWithBrowserFallback(clean, seq);
            return;
          }
          setIsSpeaking(false);
          setAudioStatus('error');
          setAudioError(
            err instanceof Error
              ? err.message
              : language === 'ta'
                ? 'Tamil voice is unavailable right now.'
                : 'Audio playback is unavailable right now.',
          );
        });
    },
    [getOrCreateAudioCtx, hasWebSpeech, language, muted, playDecodedBuffer, playWithHtmlAudioFallback, speakWithBrowserFallback, stop],
  );

  const speak = useCallback(
    (text: string, options?: { force?: boolean; fastLive?: boolean }) => {
      const clean = text.trim();
      if (!clean) return;
      lastMessageRef.current = clean;

      if (typeof window === 'undefined') return;
      if (muted && !options?.force) {
        setAudioStatus('muted');
        return;
      }

      stop();
      const seq = requestSeqRef.current;
      const cacheKey = `${language}:${clean}`;

      const cached = wavCacheRef.current.get(cacheKey);
      if (cached) {
        void playDecodedBuffer(cached.buffer, cached.mimeType, cacheKey, seq);
        return;
      }

      const fetchServerTts = () => {
        if (seq !== requestSeqRef.current) return;
        setIsSpeaking(true);
        setAudioStatus('loading');
        setAudioError(null);
        void synthesizeSpeech(clean, language)
          .then(({ mimeType, audioBase64 }) => {
            if (seq !== requestSeqRef.current) return;
            setAudioError(null);
            const buffer = base64ToArrayBuffer(audioBase64);
            if (wavCacheRef.current.size >= 16) {
              const firstKey = wavCacheRef.current.keys().next().value;
              if (firstKey) wavCacheRef.current.delete(firstKey);
            }
            wavCacheRef.current.set(cacheKey, { buffer, mimeType });
            void playDecodedBuffer(buffer, mimeType, cacheKey, seq);
          })
          .catch((err) => {
            if (seq !== requestSeqRef.current) return;
            const hasMatchingVoice =
              hasWebSpeech &&
              Boolean(
                preferredVoiceRef.current ??
                  pickPreferredVoice(window.speechSynthesis.getVoices(), language),
              );
            if (hasMatchingVoice) {
              speakWithBrowserFallback(clean, seq);
            } else {
              setIsSpeaking(false);
              setAudioStatus('error');
              setAudioError(
                err instanceof Error
                  ? err.message
                  : language === 'ta'
                    ? 'No Tamil voice is installed on this device and server TTS is unavailable.'
                    : 'Could not synthesize spoken audio right now.',
              );
            }
          });
      };

      // Always prefer our crisp unlimited neural /api/tts voice (en-US-AriaNeural / ta-IN-PallaviNeural)
      // for BOTH English and Tamil. Fall back to device speechSynthesis only if /api/tts fails.
      fetchServerTts();
    },
    [hasWebSpeech, language, muted, playDecodedBuffer, speakWithBrowserFallback, stop],
  );

  const replay = useCallback(
    (text?: string) => {
      const target = (text ?? lastMessageRef.current).trim();
      if (!target) return;
      unlock();
      setAudioBlocked(false);
      if (muted) {
        setMuted(false);
        saveAudioMuted(false);
      }
      speak(target, { force: true, fastLive: true });
    },
    [muted, speak, unlock],
  );

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      saveAudioMuted(next);
      if (next) {
        stop();
        setAudioStatus('muted');
      } else {
        setAudioBlocked(false);
        setAudioStatus('idle');
        unlock();
      }
      return next;
    });
  }, [stop, unlock]);

  const setLanguage = useCallback(
    (next: AppLanguage) => {
      stop();
      prewarmedRef.current = false;
      setAudioError(null);
      setAudioBlocked(false);
      setAudioStatus(mutedRef.current ? 'muted' : 'idle');
      saveLanguage(next);
      setLanguageState(next);
    },
    [stop],
  );

  const setVoiceTone = useCallback(
    (next: VoiceTone) => {
      stop();
      setAudioError(null);
      setAudioStatus(mutedRef.current ? 'muted' : 'idle');
      saveVoiceTone(next);
      setVoiceToneState(next);
    },
    [stop],
  );

  return {
    isSupported,
    language,
    voiceTone,
    activeVoiceName,
    muted,
    isSpeaking,
    audioBlocked,
    audioStatus,
    audioError,
    setLanguage,
    setVoiceTone,
    unlock,
    playChime,
    speak,
    speakInstant,
    replay,
    stop,
    toggleMute,
  };
}

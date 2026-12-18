import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Hand,
  MessageSquareText,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  RotateCcw,
  Send,
  Settings2,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { LinoMascot } from './LinoMascot';
import { ApiError, transcribeAudioWav } from '../services/api';
import {
  checkMicrophoneSupport,
  getAvailableEnglishVoices,
  isSpeechSynthesisSupported,
  speakEnglish,
  stopSpeaking,
  VoiceWavRecorder,
} from '../services/speech';
import type {
  EngineStatus,
  LinoMood,
  VoiceSettings,
} from '../types/lingo';

type VoicePhase =
  | 'idle'
  | 'listening'
  | 'transcribing'
  | 'review_transcript'
  | 'thinking'
  | 'speaking';

interface VoiceCallModalProps {
  scenarioTitle: string;
  lastAssistantReply: string;
  engineStatus: EngineStatus;
  usingGuidedMode: boolean;
  voiceSettings: VoiceSettings;
  onUpdateVoiceSettings: (patch: Partial<VoiceSettings>) => void;
  onSendVoiceMessage: (text: string) => Promise<{ reply: string; hint?: string } | null>;
  onClose: () => void;
}

const SPEED_PRESETS = [
  { label: '0.75x Pelan', value: 0.75 },
  { label: '0.9x Santai', value: 0.9 },
  { label: '1.0x Normal', value: 1.0 },
  { label: '1.15x Cepat', value: 1.15 },
];

export function VoiceCallModal({
  scenarioTitle,
  lastAssistantReply,
  engineStatus,
  usingGuidedMode,
  voiceSettings,
  onUpdateVoiceSettings,
  onSendVoiceMessage,
  onClose,
}: VoiceCallModalProps) {
  const [callMode, setCallMode] = useState<'manual' | 'handsfree'>(
    voiceSettings.preferredCallMode,
  );
  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [isStartingMic, setIsStartingMic] = useState(false);
  const [muted, setMuted] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [speechDetected, setSpeechDetected] = useState(false);
  const [transcriptDraft, setTranscriptDraft] = useState('');
  const [lastSpokenReply, setLastSpokenReply] = useState(lastAssistantReply);
  const [lastHint, setLastHint] = useState<string | undefined>(undefined);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [canRetryTts, setCanRetryTts] = useState(false);
  const [showAudioControls, setShowAudioControls] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() =>
    getAvailableEnglishVoices(),
  );

  const recorderRef = useRef<VoiceWavRecorder | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef(true);
  const handsFreeActiveRef = useRef(false);
  const mutedRef = useRef(false);
  const isStartingRef = useRef(false);
  const mediaGenRef = useRef(0);
  const ttsTokenRef = useRef(0);
  const autoContinueTimerRef = useRef<number | null>(null);
  const ttsRetryTimerRef = useRef<number | null>(null);
  const lastSpeakOptsRef = useRef<{
    text: string;
    slow: boolean;
    autoContinueHandsFree: boolean;
  }>({
    text: lastAssistantReply,
    slow: false,
    autoContinueHandsFree: false,
  });

  // Always keep latest parent callbacks in refs so parent re-renders never trigger cleanup
  const onCloseRef = useRef(onClose);
  const onSendVoiceMessageRef = useRef(onSendVoiceMessage);
  const onUpdateVoiceSettingsRef = useRef(onUpdateVoiceSettings);
  const prevScenarioRef = useRef(scenarioTitle);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    onSendVoiceMessageRef.current = onSendVoiceMessage;
  }, [onSendVoiceMessage]);

  useEffect(() => {
    onUpdateVoiceSettingsRef.current = onUpdateVoiceSettings;
  }, [onUpdateVoiceSettings]);

  // Reset transcript draft if scenario changes while modal stays mounted, and sync latest reply
  useEffect(() => {
    if (prevScenarioRef.current !== scenarioTitle) {
      prevScenarioRef.current = scenarioTitle;
      setTranscriptDraft('');
      setLastHint(undefined);
      setErrorMsg(null);
      setStatusNotice(null);
      setCanRetryTts(false);
    }
    setLastSpokenReply(lastAssistantReply);
  }, [scenarioTitle, lastAssistantReply]);

  const micSupport = checkMicrophoneSupport();
  const ttsSupported = isSpeechSynthesisSupported();
  const sttReady = engineStatus.reachable && engineStatus.stt === 'ready';

  const clearScheduledTimers = useCallback(() => {
    if (autoContinueTimerRef.current !== null) {
      window.clearTimeout(autoContinueTimerRef.current);
      autoContinueTimerRef.current = null;
    }
    if (ttsRetryTimerRef.current !== null) {
      window.clearTimeout(ttsRetryTimerRef.current);
      ttsRetryTimerRef.current = null;
    }
  }, []);

  const cancelTts = useCallback(() => {
    ttsTokenRef.current += 1;
    clearScheduledTimers();
    stopSpeaking();
  }, [clearScheduledTimers]);

  const updateMuted = useCallback((nextMuted: boolean) => {
    mutedRef.current = nextMuted;
    if (isMountedRef.current) {
      setMuted(nextMuted);
    }
  }, []);

  const cleanupAllMedia = useCallback(() => {
    mediaGenRef.current += 1;
    ttsTokenRef.current += 1;
    isStartingRef.current = false;
    handsFreeActiveRef.current = false;
    mutedRef.current = false;
    clearScheduledTimers();
    abortRef.current?.abort();
    abortRef.current = null;
    recorderRef.current?.dispose();
    recorderRef.current = null;
    stopSpeaking();
    if (isMountedRef.current) {
      setIsStartingMic(false);
      setAudioLevel(0);
      setSpeechDetected(false);
      setMuted(false);
      setStatusNotice(null);
      setCanRetryTts(false);
    }
  }, [clearScheduledTimers]);

  // Sync voices list (browsers often populate speechSynthesis voices asynchronously)
  useEffect(() => {
    if (!ttsSupported) return;
    const loadVoices = () => setVoices(getAvailableEnglishVoices());
    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
    };
  }, [ttsSupported]);

  // Mandatory cleanup ONLY on actual unmount, pagehide, beforeunload, or Escape
  useEffect(() => {
    isMountedRef.current = true;
    const handlePageHide = () => cleanupAllMedia();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        cleanupAllMedia();
        setTranscriptDraft('');
        onCloseRef.current();
      }
    };
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handlePageHide);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      isMountedRef.current = false;
      cleanupAllMedia();
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handlePageHide);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [cleanupAllMedia]);

  const startListeningRef = useRef<
    ((modeOverride?: 'manual' | 'handsfree') => Promise<void>) | null
  >(null);

  const speakReply = useCallback(
    (
      text: string,
      opts?: {
        slow?: boolean;
        autoContinueHandsFree?: boolean;
        retryCount?: number;
        preferLocalOnly?: boolean;
        expectedGen?: number;
      },
    ) => {
      const cleaned = text.trim();
      if (!cleaned) {
        setPhase('idle');
        return;
      }

      const slow = Boolean(opts?.slow);
      const autoContinueHandsFree = Boolean(opts?.autoContinueHandsFree);
      const retryCount = opts?.retryCount ?? 0;
      const myGen = opts?.expectedGen ?? mediaGenRef.current;

      if (myGen !== mediaGenRef.current || !isMountedRef.current) return;

      setLastSpokenReply(cleaned);
      setCanRetryTts(false);
      if (retryCount === 0) {
        setErrorMsg(null);
        setStatusNotice(null);
      }

      lastSpeakOptsRef.current = {
        text: cleaned,
        slow,
        autoContinueHandsFree,
      };

      if (!ttsSupported) {
        setPhase('idle');
        if (autoContinueHandsFree && handsFreeActiveRef.current) {
          setErrorMsg(
            'Browser tidak mendukung suara keluar (TTS), tapi kamu bisa membaca balasan Lino di layar.',
          );
        }
        return;
      }

      clearScheduledTimers();
      ttsTokenRef.current += 1;
      const myTtsToken = ttsTokenRef.current;

      setPhase('speaking');
      speakEnglish(cleaned, {
        rate: slow ? 0.72 : voiceSettings.rate,
        voiceURI: opts?.preferLocalOnly ? '' : voiceSettings.voiceURI,
        preferLocalOnly: opts?.preferLocalOnly,
        onStart: () => {
          if (
            !isMountedRef.current ||
            myTtsToken !== ttsTokenRef.current ||
            myGen !== mediaGenRef.current
          ) {
            return;
          }
          setPhase('speaking');
        },
        onCancel: () => {
          if (
            !isMountedRef.current ||
            myTtsToken !== ttsTokenRef.current ||
            myGen !== mediaGenRef.current
          ) {
            return;
          }
          setPhase('idle');
        },
        onEnd: () => {
          if (
            !isMountedRef.current ||
            myTtsToken !== ttsTokenRef.current ||
            myGen !== mediaGenRef.current
          ) {
            return;
          }
          setPhase('idle');
          if (autoContinueHandsFree && handsFreeActiveRef.current && !mutedRef.current) {
            autoContinueTimerRef.current = window.setTimeout(() => {
              autoContinueTimerRef.current = null;
              if (
                !isMountedRef.current ||
                myTtsToken !== ttsTokenRef.current ||
                myGen !== mediaGenRef.current ||
                !handsFreeActiveRef.current ||
                mutedRef.current
              ) {
                return;
              }
              void startListeningRef.current?.('handsfree');
            }, 350);
          }
        },
        onError: (reason) => {
          if (
            !isMountedRef.current ||
            myTtsToken !== ttsTokenRef.current ||
            myGen !== mediaGenRef.current
          ) {
            return;
          }
          if (retryCount < 1) {
            ttsRetryTimerRef.current = window.setTimeout(() => {
              ttsRetryTimerRef.current = null;
              if (
                !isMountedRef.current ||
                myTtsToken !== ttsTokenRef.current ||
                myGen !== mediaGenRef.current
              ) {
                return;
              }
              speakReply(cleaned, {
                slow,
                autoContinueHandsFree,
                retryCount: retryCount + 1,
                preferLocalOnly: true,
                expectedGen: myGen,
              });
            }, 120);
            return;
          }
          setPhase('idle');
          setCanRetryTts(true);
          setErrorMsg(
            `${reason} Coba putar suara lagi, pilih suara lokal lain, atau baca balasan Lino di layar.`,
          );
        },
      });
    },
    [clearScheduledTimers, ttsSupported, voiceSettings.rate, voiceSettings.voiceURI],
  );

  const submitTranscriptToLino = useCallback(
    async (text: string, autoContinueHandsFree: boolean, expectedGen?: number) => {
      const myGen = expectedGen ?? mediaGenRef.current;
      if (!isMountedRef.current || myGen !== mediaGenRef.current || mutedRef.current) return;

      const cleaned = text.trim();
      if (!cleaned) {
        setErrorMsg('Transkrip kosong. Coba ucapkan lagi lebih dekat ke mikrofon.');
        setPhase('idle');
        return;
      }

      setErrorMsg(null);
      setStatusNotice(null);
      setCanRetryTts(false);
      setPhase('thinking');

      try {
        const res = await onSendVoiceMessageRef.current(cleaned);
        if (!isMountedRef.current || myGen !== mediaGenRef.current || mutedRef.current) return;
        if (!res) {
          handsFreeActiveRef.current = false;
          setPhase('idle');
          return;
        }
        setTranscriptDraft('');
        setLastHint(res.hint);
        speakReply(res.reply, {
          autoContinueHandsFree:
            autoContinueHandsFree && handsFreeActiveRef.current && !mutedRef.current,
          expectedGen: myGen,
        });
      } catch (err) {
        if (!isMountedRef.current || myGen !== mediaGenRef.current) return;
        handsFreeActiveRef.current = false;
        setErrorMsg(
          err instanceof Error ? err.message : 'Gagal mengirim pesan suara ke Lino.',
        );
        setPhase('idle');
      }
    },
    [speakReply],
  );

  const processWavBuffer = useCallback(
    async (wavBuffer: ArrayBuffer, modeUsed: 'manual' | 'handsfree', expectedGen: number) => {
      if (!isMountedRef.current || expectedGen !== mediaGenRef.current || mutedRef.current) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setPhase('transcribing');
      setErrorMsg(null);
      setStatusNotice(null);
      setCanRetryTts(false);

      try {
        const sttRes = await transcribeAudioWav(wavBuffer, controller.signal);
        if (!isMountedRef.current || expectedGen !== mediaGenRef.current || mutedRef.current) return;

        const text = sttRes.text.trim();
        if (!text) {
          setErrorMsg(
            'Suara belum tertangkap jelas menjadi teks bahasa Inggris. Coba bicara lebih jelas dalam bahasa Inggris atau lanjut lewat teks.',
          );
          if (modeUsed === 'handsfree' && handsFreeActiveRef.current && !mutedRef.current) {
            setPhase('idle');
            autoContinueTimerRef.current = window.setTimeout(() => {
              autoContinueTimerRef.current = null;
              if (
                !isMountedRef.current ||
                expectedGen !== mediaGenRef.current ||
                !handsFreeActiveRef.current ||
                mutedRef.current
              ) {
                return;
              }
              void startListeningRef.current?.('handsfree');
            }, 900);
          } else {
            setPhase('review_transcript');
          }
          return;
        }

        setTranscriptDraft(text);
        if (modeUsed === 'handsfree') {
          await submitTranscriptToLino(text, true, expectedGen);
        } else {
          // Manual mode lets the user edit the transcript before sending
          setPhase('review_transcript');
        }
      } catch (err) {
        if (!isMountedRef.current || expectedGen !== mediaGenRef.current) return;
        if (err instanceof ApiError && err.isAborted) return;
        handsFreeActiveRef.current = false;
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Gagal mengenali suara lewat /api/stt. Kamu bisa menyunting atau lanjut lewat teks.',
        );
        setPhase('idle');
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }
    },
    [submitTranscriptToLino],
  );

  const startListening = useCallback(
    async (modeOverride?: 'manual' | 'handsfree') => {
      // Prevent concurrent start (e.g. double-tap while permission is pending or already recording)
      if (isStartingRef.current || recorderRef.current?.getActive()) {
        return;
      }

      const activeMode = modeOverride ?? callMode;
      setErrorMsg(null);
      setStatusNotice(null);
      setCanRetryTts(false);

      if (!micSupport.supported) {
        setErrorMsg(micSupport.reason ?? 'Mikrofon tidak didukung di browser ini.');
        return;
      }

      if (!sttReady) {
        setErrorMsg(
          !engineStatus.reachable
            ? 'Server lokal LINGO belum berjalan, sehingga transkripsi suara (/api/stt) belum aktif. Kamu masih bisa memutar suara balasan Lino atau lanjut lewat obrolan teks.'
            : `Mesin pengenal suara (STT) berstatus "${engineStatus.stt}". Jalankan "npm run setup" lalu "npm start" untuk mengaktifkan STT lokal, atau lanjut lewat teks.`,
        );
        return;
      }

      // Invalidate any stale TTS / STT / timers and dispose any old recorder before creating a new one
      cancelTts();
      abortRef.current?.abort();
      abortRef.current = null;
      if (recorderRef.current) {
        recorderRef.current.dispose();
        recorderRef.current = null;
      }

      mediaGenRef.current += 1;
      const myGen = mediaGenRef.current;

      isStartingRef.current = true;
      setIsStartingMic(true);
      setTranscriptDraft('');
      updateMuted(false);
      setAudioLevel(0);
      setSpeechDetected(false);
      handsFreeActiveRef.current = activeMode === 'handsfree';

      const recorder = new VoiceWavRecorder();
      recorderRef.current = recorder;

      try {
        await recorder.start(
          {
            onLevel: (lvl) => {
              if (isMountedRef.current && myGen === mediaGenRef.current) {
                setAudioLevel(mutedRef.current ? 0 : lvl);
              }
            },
            onSpeechDetected: () => {
              if (isMountedRef.current && myGen === mediaGenRef.current && !mutedRef.current) {
                setSpeechDetected(true);
              }
            },
            onAutoStop: (wavBuffer) => {
              if (!isMountedRef.current || myGen !== mediaGenRef.current) return;
              if (recorderRef.current === recorder) {
                recorderRef.current = null;
              }
              if (mutedRef.current) {
                mediaGenRef.current += 1;
                handsFreeActiveRef.current = false;
                clearScheduledTimers();
                recorder.dispose();
                setAudioLevel(0);
                setSpeechDetected(false);
                updateMuted(false);
                setPhase('idle');
                setStatusNotice(
                  activeMode === 'handsfree'
                    ? 'Mikrofon dilepaskan saat di-mute dan rekaman dibuang tanpa dikirim. Mode otomatis dihentikan—tekan Mulai Otomatis saat siap berbicara lagi.'
                    : 'Mikrofon dilepaskan saat di-mute dan rekaman dibuang tanpa dikirim. Tekan Tekan & Bicara saat siap mulai lagi.',
                );
                return;
              }
              setAudioLevel(0);
              setSpeechDetected(false);
              updateMuted(false);
              void processWavBuffer(wavBuffer, activeMode, myGen);
            },
            onAutoDiscard: (reason) => {
              if (!isMountedRef.current || myGen !== mediaGenRef.current) return;
              mediaGenRef.current += 1;
              handsFreeActiveRef.current = false;
              clearScheduledTimers();
              if (recorderRef.current === recorder) {
                recorderRef.current = null;
              }
              setAudioLevel(0);
              setSpeechDetected(false);
              updateMuted(false);
              setPhase('idle');
              if (reason === 'muted_timeout') {
                setStatusNotice(
                  activeMode === 'handsfree'
                    ? 'Batas waktu rekam tercapai saat mikrofon di-mute. Mikrofon dilepaskan, rekaman dibuang tanpa dikirim, dan mode otomatis dihentikan. Tekan Mulai Otomatis saat siap mulai lagi.'
                    : 'Batas waktu rekam tercapai saat mikrofon di-mute. Mikrofon dilepaskan dan rekaman dibuang tanpa dikirim. Tekan Tekan & Bicara saat siap mulai lagi.',
                );
              } else {
                setErrorMsg(
                  'Batas waktu rekam tercapai tanpa suara yang tertangkap. Mikrofon dilepaskan—mulai lagi saat siap berbicara.',
                );
              }
            },
          },
          {
            handsFree: activeMode === 'handsfree',
            silenceThreshold: 0.022,
            silenceDurationMs: 1650,
            maxDurationMs: 35000,
          },
        );

        // If cleaned up, unmounted, or superseded while permission/resume was pending, abort cleanly
        if (!isMountedRef.current || myGen !== mediaGenRef.current || !recorder.getActive()) {
          recorder.dispose();
          if (recorderRef.current === recorder) {
            recorderRef.current = null;
          }
          return;
        }

        setPhase('listening');
      } catch (err) {
        recorder.dispose();
        if (recorderRef.current === recorder) {
          recorderRef.current = null;
        }
        if (!isMountedRef.current || myGen !== mediaGenRef.current) {
          return;
        }
        handsFreeActiveRef.current = false;
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Tidak dapat memulai mikrofon. Lanjutkan latihan lewat teks.',
        );
        setPhase('idle');
      } finally {
        if (myGen === mediaGenRef.current) {
          isStartingRef.current = false;
          if (isMountedRef.current) {
            setIsStartingMic(false);
          }
        }
      }
    },
    [
      callMode,
      cancelTts,
      clearScheduledTimers,
      engineStatus.reachable,
      engineStatus.stt,
      micSupport.reason,
      micSupport.supported,
      processWavBuffer,
      sttReady,
      updateMuted,
    ],
  );

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  const handleStopRecordingAndTranscribe = () => {
    const rec = recorderRef.current;
    if (!rec) return;
    const myGen = mediaGenRef.current;
    const wasMuted = mutedRef.current || rec.getMuted();

    if (wasMuted) {
      mediaGenRef.current += 1;
      handsFreeActiveRef.current = false;
      clearScheduledTimers();
      rec.dispose();
      recorderRef.current = null;
      setAudioLevel(0);
      setSpeechDetected(false);
      updateMuted(false);
      setPhase('idle');
      setStatusNotice(
        callMode === 'handsfree'
          ? 'Perekaman dihentikan saat mikrofon di-mute tanpa mengirim suara. Mode otomatis dihentikan—tekan Mulai Otomatis saat siap berbicara lagi.'
          : 'Perekaman dihentikan saat mikrofon di-mute tanpa mengirim suara. Tekan Tekan & Bicara saat siap mulai lagi.',
      );
      return;
    }

    const encoded = rec.stopAndEncode();
    recorderRef.current = null;
    setAudioLevel(0);
    setSpeechDetected(false);
    updateMuted(false);
    if (!encoded) {
      handsFreeActiveRef.current = false;
      setErrorMsg('Belum ada suara terekam. Coba ulangi.');
      setPhase('idle');
      return;
    }
    void processWavBuffer(encoded.wavBuffer, callMode, myGen);
  };

  const handleToggleMute = () => {
    if (phase !== 'listening' || !recorderRef.current?.getActive()) return;
    const nextMuted = !mutedRef.current;
    updateMuted(nextMuted);
    recorderRef.current.setMuted(nextMuted);
    if (nextMuted) {
      setAudioLevel(0);
    }
  };

  const handleInterrupt = () => {
    const shouldResumeHandsFree =
      callMode === 'handsfree' && handsFreeActiveRef.current && sttReady && !mutedRef.current;
    cancelTts();
    setPhase('idle');
    if (shouldResumeHandsFree) {
      void startListening('handsfree');
    }
  };

  const handleEndCall = () => {
    cleanupAllMedia();
    setTranscriptDraft('');
    setPhase('idle');
    onCloseRef.current();
  };

  const handleModeSwitch = (nextMode: 'manual' | 'handsfree') => {
    if (nextMode === callMode) return;
    cleanupAllMedia();
    setTranscriptDraft('');
    setErrorMsg(null);
    setPhase('idle');
    setCallMode(nextMode);
    onUpdateVoiceSettingsRef.current({ preferredCallMode: nextMode });
  };

  const isBusyForReplay =
    isStartingMic ||
    phase === 'listening' ||
    phase === 'transcribing' ||
    phase === 'thinking';

  const handleReplay = (slow: boolean) => {
    if (isBusyForReplay || !ttsSupported || !lastSpokenReply) return;
    speakReply(lastSpokenReply, { slow, autoContinueHandsFree: false });
  };

  const handleRetryTts = () => {
    if (isBusyForReplay || !ttsSupported || !lastSpokenReply) return;
    const opts = lastSpeakOptsRef.current;
    speakReply(opts.text || lastSpokenReply, {
      slow: opts.slow,
      autoContinueHandsFree:
        opts.autoContinueHandsFree && handsFreeActiveRef.current && !mutedRef.current,
      retryCount: 0,
      preferLocalOnly: true,
    });
  };

  const linoMood: LinoMood =
    phase === 'listening'
      ? 'listening'
      : phase === 'transcribing' || phase === 'thinking'
        ? 'thinking'
        : phase === 'speaking'
          ? 'speaking'
          : usingGuidedMode
            ? 'guided'
            : 'happy';

  const statusText = (() => {
    if (isStartingMic) return 'Menyiapkan mikrofon...';
    if (phase === 'listening') {
      if (muted) return 'Mikrofon sedang di-mute';
      if (callMode === 'handsfree') {
        return speechDetected
          ? 'Mendengarkan... berhenti sejenak untuk kirim otomatis'
          : 'Mendengarkan (Mode Otomatis)... silakan mulai bicara';
      }
      return 'Mendengarkan... tekan Selesai Rekam saat sudah cukup';
    }
    if (phase === 'transcribing') return 'Mengubah suara Inggris menjadi teks (lokal)...';
    if (phase === 'review_transcript') return 'Periksa atau sunting transkrip sebelum kirim';
    if (phase === 'thinking') return 'Lino sedang menyiapkan balasan...';
    if (phase === 'speaking') return 'Lino sedang berbicara...';
    return 'Siap mulai panggilan suara';
  })();

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0f2428]/60 p-0 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Panggilan suara dua arah bersama Lino"
    >
      <div className="flex max-h-[95dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl border-2 border-[#b6d4cf] bg-[#f7fbfa] shadow-2xl">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-2 border-b border-[#d7e7e4] bg-white px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-2.5 w-2.5 rounded-full bg-teal-500" />
              <h2 className="font-display text-base font-bold text-[#142c30] truncate">
                Panggilan Suara · {scenarioTitle}
              </h2>
            </div>
            <p className="text-[11px] font-semibold text-[#5b767b]">
              Input suara (Whisper tiny.en lokal) khusus bahasa Inggris & tidak disimpan; ketik teks mendukung bahasa Indonesia.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowAudioControls((prev) => !prev)}
            aria-label="Pengaturan kecepatan dan pilihan suara"
            aria-expanded={showAudioControls}
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[#d7e7e4] bg-white text-[#2f4d52] hover:bg-[#ebf7f5]"
          >
            <Settings2 size={18} />
          </button>
        </div>

        {/* Mode toggle: Manual vs Hands-Free */}
        <div className="bg-white px-4 py-2.5 border-b border-[#e4f0ee]">
          <div
            className="grid grid-cols-2 gap-2 rounded-2xl bg-[#edf6f4] p-1"
            role="tablist"
            aria-label="Mode panggilan suara"
          >
            <button
              type="button"
              role="tab"
              aria-selected={callMode === 'manual'}
              onClick={() => handleModeSwitch('manual')}
              className={`min-h-[44px] rounded-xl px-3 text-xs sm:text-sm font-bold transition flex items-center justify-center gap-1.5 ${
                callMode === 'manual'
                  ? 'bg-white text-teal-900 shadow-xs border border-[#c5e0db]'
                  : 'text-[#486469] hover:text-[#142c30]'
              }`}
            >
              <Hand size={15} />
              <span>Manual (Sunting)</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={callMode === 'handsfree'}
              onClick={() => handleModeSwitch('handsfree')}
              className={`min-h-[44px] rounded-xl px-3 text-xs sm:text-sm font-bold transition flex items-center justify-center gap-1.5 ${
                callMode === 'handsfree'
                  ? 'bg-white text-teal-900 shadow-xs border border-[#c5e0db]'
                  : 'text-[#486469] hover:text-[#142c30]'
              }`}
            >
              <Radio size={15} />
              <span>Otomatis (Hands-Free)</span>
            </button>
          </div>
        </div>

        {/* Collapsible Voice & Speed Settings */}
        {showAudioControls && (
          <div className="border-b border-[#d7e7e4] bg-[#fefdf7] px-4 py-3 space-y-3">
            <div>
              <p className="text-xs font-extrabold text-[#142c30] mb-1.5">Kecepatan Suara Lino</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {SPEED_PRESETS.map((preset) => (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => onUpdateVoiceSettingsRef.current({ rate: preset.value })}
                    className={`min-h-[40px] rounded-xl border-2 px-2 text-xs font-bold transition ${
                      Math.abs(voiceSettings.rate - preset.value) < 0.04
                        ? 'border-teal-600 bg-teal-50 text-teal-900'
                        : 'border-[#d7e7e4] bg-white text-[#486469]'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="voice-select"
                className="block text-xs font-extrabold text-[#142c30] mb-1"
              >
                Pilihan Suara Bahasa Inggris ({voices.length} tersedia)
              </label>
              {ttsSupported && voices.length > 0 ? (
                <select
                  id="voice-select"
                  value={voiceSettings.voiceURI}
                  onChange={(e) =>
                    onUpdateVoiceSettingsRef.current({ voiceURI: e.target.value })
                  }
                  className="w-full min-h-[44px] rounded-xl border-2 border-[#d7e7e4] bg-white px-3 text-xs font-semibold text-[#142c30]"
                >
                  <option value="">Otomatis (Utamakan Suara Inggris Lokal)</option>
                  {voices.map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name} ({v.lang} · {v.localService ? 'Lokal' : 'Layanan browser/online'})
                    </option>
                  ))}
                </select>
              ) : (
                <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                  {ttsSupported
                    ? 'Browser belum melaporkan daftar suara bahasa Inggris khusus; sistem akan memakai suara bawaan.'
                    : 'Browser ini belum mendukung Web Speech Synthesis.'}
                </p>
              )}
              <p className="mt-1.5 text-[11px] font-semibold text-[#5b767b]">
                Suara lokal perangkat diprioritaskan. Tidak semua suara TTS bawaan browser berjalan lokal—beberapa pilihan bertanda layanan browser/online dapat membutuhkan koneksi.
              </p>
            </div>
          </div>
        )}

        {/* Main Scrollable Stage */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
          {/* Honest capability banners */}
          {!sttReady && (
            <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 flex gap-2.5">
              <AlertTriangle size={18} className="shrink-0 text-amber-700 mt-0.5" />
              <div className="space-y-1">
                <p className="font-extrabold">
                  Pengenalan suara lokal (/api/stt) belum aktif
                </p>
                <p className="leading-relaxed">
                  {!engineStatus.reachable
                    ? 'Server lokal belum berjalan. Jalankan "npm start" di laptop untuk mengaktifkan mikrofon -> teks.'
                    : `Status STT saat ini: ${engineStatus.stt}. Jalankan "npm run setup" lalu "npm start" untuk memasang pengenal suara lokal.`}
                </p>
                <p className="font-semibold text-teal-900">
                  Kamu tetap bisa memutar suara Lino di bawah atau kembali ke obrolan teks.
                </p>
              </div>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-2xl border-2 border-rose-300 bg-rose-50 p-3 text-xs font-semibold text-rose-900 flex items-start gap-2.5"
            >
              <AlertTriangle size={17} className="shrink-0 text-rose-600 mt-0.5" />
              <div className="space-y-1.5">
                <p>{errorMsg}</p>
                <div className="flex flex-wrap items-center gap-2">
                  {canRetryTts && ttsSupported && lastSpokenReply && (
                    <button
                      type="button"
                      onClick={handleRetryTts}
                      disabled={isBusyForReplay}
                      className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50"
                    >
                      <RotateCcw size={13} />
                      <span>Coba Putar Lagi</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleEndCall}
                    className="inline-flex items-center gap-1 rounded-lg bg-white border border-rose-300 px-2.5 py-1 text-xs font-bold text-rose-900 hover:bg-rose-100"
                  >
                    <MessageSquareText size={13} />
                    <span>Kembali ke Obrolan Teks</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {statusNotice && !errorMsg && (
            <div
              role="status"
              className="rounded-2xl border-2 border-teal-300 bg-teal-50 p-3 text-xs font-semibold text-teal-950 flex items-start gap-2.5"
            >
              <MicOff size={17} className="shrink-0 text-teal-700 mt-0.5" />
              <p className="leading-relaxed">{statusNotice}</p>
            </div>
          )}

          {/* Lino Mascot & Live Status */}
          <div className="flex flex-col items-center text-center pt-1">
            <div className="relative flex items-center justify-center">
              <LinoMascot mood={linoMood} size={118} label={`Lino sedang ${statusText}`} />
            </div>

            <div
              aria-live="polite"
              className={`mt-2 inline-flex items-center gap-2 rounded-full border-2 px-3.5 py-1.5 text-xs font-extrabold ${
                phase === 'listening'
                  ? 'border-teal-400 bg-teal-50 text-teal-900'
                  : phase === 'speaking'
                    ? 'border-amber-400 bg-amber-50 text-amber-900'
                    : phase === 'thinking' || phase === 'transcribing' || isStartingMic
                      ? 'border-sky-300 bg-sky-50 text-sky-900'
                      : 'border-[#d7e7e4] bg-white text-[#294c52]'
              }`}
            >
              <span>{statusText}</span>
            </div>

            {/* Live audio level meter while listening */}
            {phase === 'listening' && (
              <div
                className="mt-3 flex h-3 w-48 overflow-hidden rounded-full bg-[#dcebe8] p-0.5"
                aria-label="Level suara mikrofon"
              >
                <div
                  className="h-full rounded-full bg-teal-500 transition-[width] duration-75"
                  style={{ width: `${Math.max(6, Math.round(audioLevel * 100))}%` }}
                />
              </div>
            )}
          </div>

          {/* Last Lino Reply Card + Replay / Slow */}
          <div className="rounded-2xl border-2 border-[#d7e7e4] bg-white p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold uppercase tracking-wide text-teal-800">
                Ucapan Terakhir Lino
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleReplay(false)}
                  disabled={!ttsSupported || !lastSpokenReply || isBusyForReplay}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-[#cde2de] bg-[#f3fbf9] px-2.5 text-xs font-bold text-teal-900 hover:bg-teal-100 disabled:opacity-50"
                >
                  <RotateCcw size={13} />
                  <span>Ulang</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleReplay(true)}
                  disabled={!ttsSupported || !lastSpokenReply || isBusyForReplay}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-2.5 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                >
                  <Volume2 size={13} />
                  <span>Pelan</span>
                </button>
              </div>
            </div>
            <p className="text-sm sm:text-base font-bold text-[#142c30] leading-relaxed">
              “{lastSpokenReply}”
            </p>
            {lastHint && (
              <p className="text-xs text-[#486469] bg-[#f5f9f8] rounded-xl px-2.5 py-1.5">
                <span className="font-bold text-teal-800">Petunjuk: </span>
                {lastHint}
              </p>
            )}
          </div>

          {/* Transcript Box (Editable in Manual Mode) */}
          {(phase === 'review_transcript' || transcriptDraft) && (
            <div className="rounded-2xl border-2 border-teal-300 bg-[#f0fbf8] p-3.5 space-y-2.5">
              <label
                htmlFor="voice-transcript-edit"
                className="block text-xs font-extrabold text-teal-900"
              >
                {phase === 'review_transcript'
                  ? 'Transkrip Suaramu (bisa disunting sebelum kirim)'
                  : 'Transkrip Terakhir'}
              </label>
              <textarea
                id="voice-transcript-edit"
                rows={2}
                value={transcriptDraft}
                onChange={(e) => setTranscriptDraft(e.target.value)}
                readOnly={phase !== 'review_transcript'}
                placeholder="Hasil transkrip akan muncul di sini..."
                className="w-full rounded-xl border-2 border-[#c6e2dd] bg-white px-3 py-2 text-sm font-semibold text-[#142c30]"
              />
              {phase === 'review_transcript' && (
                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setTranscriptDraft('');
                      void startListening('manual');
                    }}
                    disabled={isStartingMic}
                    className="btn-3d btn-surface px-3.5 text-xs"
                  >
                    <Mic size={15} />
                    <span>Rekam Ulang</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void submitTranscriptToLino(transcriptDraft, false, mediaGenRef.current)
                    }
                    disabled={!transcriptDraft.trim() || isStartingMic}
                    className="btn-3d btn-teal px-4 text-xs"
                  >
                    <Send size={15} />
                    <span>Kirim ke Lino</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom Primary Call Controls */}
        <div className="border-t border-[#d7e7e4] bg-white px-4 py-3 pb-safe">
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {/* Mute button while listening */}
            {phase === 'listening' && (
              <button
                type="button"
                onClick={handleToggleMute}
                className={`btn-3d px-3.5 text-sm ${muted ? 'btn-yellow' : 'btn-surface'}`}
                aria-pressed={muted}
              >
                {muted ? <MicOff size={18} /> : <Mic size={18} />}
                <span>{muted ? 'Unmute' : 'Mute'}</span>
              </button>
            )}

            {/* Interrupt Lino while speaking */}
            {phase === 'speaking' && (
              <button
                type="button"
                onClick={handleInterrupt}
                className="btn-3d btn-yellow px-4 text-sm"
              >
                <VolumeX size={18} />
                <span>Interupsi Lino</span>
              </button>
            )}

            {/* Main Record / Stop button */}
            {phase === 'listening' ? (
              <button
                type="button"
                onClick={handleStopRecordingAndTranscribe}
                className="btn-3d btn-teal px-5 text-sm"
              >
                <Square size={16} />
                <span>
                  {muted
                    ? 'Hentikan Rekam'
                    : callMode === 'handsfree'
                      ? 'Kirim Sekarang'
                      : 'Selesai Rekam'}
                </span>
              </button>
            ) : phase === 'idle' || phase === 'review_transcript' ? (
              <button
                type="button"
                onClick={() => void startListening(callMode)}
                disabled={!micSupport.supported || !sttReady || isStartingMic}
                className="btn-3d btn-teal px-5 text-sm"
              >
                <Mic size={18} />
                <span>
                  {isStartingMic
                    ? 'Menyiapkan...'
                    : callMode === 'handsfree'
                      ? 'Mulai Otomatis'
                      : 'Tekan & Bicara'}
                </span>
              </button>
            ) : null}

            {/* End Call button */}
            <button
              type="button"
              onClick={handleEndCall}
              className="btn-3d btn-coral px-4 text-sm"
            >
              <PhoneOff size={17} />
              <span>Selesai</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

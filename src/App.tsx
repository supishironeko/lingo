import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Compass,
  Flame,
  History,
  MessageCircle,
  Settings,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { ChatView } from './components/ChatView';
import { HistoryView } from './components/HistoryView';
import { ProgressView } from './components/ProgressView';
import { getScenarioAccentClasses, ScenarioIcon } from './components/ScenarioIcon';
import { ScenariosView } from './components/ScenariosView';
import { SettingsView } from './components/SettingsView';
import { StatusPill } from './components/StatusPill';
import { VocabView } from './components/VocabView';
import { VoiceCallModal } from './components/VoiceCallModal';
import { getScenarioById, SCENARIOS } from './data/scenarios';
import { ApiError, fetchEngineStatus, sendChatMessage } from './services/api';
import { advanceGuidedPractice } from './services/guidedEngine';
import { stopSpeaking } from './services/speech';
import {
  calculateStreak,
  clearAllLingoData,
  createFreshSession,
  createId,
  DAILY_MISSIONS,
  getLocalDateKey,
  getLastStorageIssue,
  getOrCreateDailyProgress,
  loadAppState,
  recordLearningEvent,
  saveAppState,
  subscribeStorageIssue,
  updateVocabReviewResult,
  upsertVocabItem,
} from './services/storage';
import type {
  ChatMessage,
  ChatTurnApi,
  EngineStatus,
  LingoAppState,
  NavTab,
  ScenarioId,
  UserProfile,
  VoiceSettings,
} from './types/lingo';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface ActiveChatRequest {
  id: number;
  controller: AbortController;
  source: 'text' | 'voice';
  sessionId: string;
  userMsgId: string;
}

const INITIAL_ENGINE_STATUS: EngineStatus = {
  llm: 'loading',
  stt: 'loading',
  model: '',
  detail: 'Memeriksa server lokal...',
  reachable: true,
  checkedAt: new Date().toISOString(),
};

const STATUS_POLL_INTERVAL_MS = 10_000;
const INITIAL_STATUS_WAIT_ERROR =
  'Sedang memeriksa status mesin AI lokal. Tunggu sebentar lalu kirim ulang.';

const NAV_ITEMS: {
  id: NavTab;
  label: string;
  mobileLabel: string;
  Icon: typeof MessageCircle;
}[] = [
  { id: 'chat', label: 'Obrolan', mobileLabel: 'Chat', Icon: MessageCircle },
  { id: 'scenarios', label: 'Skenario', mobileLabel: 'Skenario', Icon: Compass },
  { id: 'history', label: 'Riwayat', mobileLabel: 'Riwayat', Icon: History },
  { id: 'vocab', label: 'Kosakata', mobileLabel: 'Kata', Icon: BookOpen },
  { id: 'progress', label: 'Progres', mobileLabel: 'Progres', Icon: Trophy },
  { id: 'settings', label: 'Pengaturan', mobileLabel: 'Atur', Icon: Settings },
];

export function App() {
  const [state, setState] = useState<LingoAppState>(() => loadAppState());
  const [storageIssue, setStorageIssue] = useState(getLastStorageIssue);
  useEffect(() => subscribeStorageIssue(setStorageIssue), []);
  const [activeTab, setActiveTab] = useState<NavTab>('chat');
  const [engineStatus, setEngineStatus] = useState<EngineStatus>(INITIAL_ENGINE_STATUS);
  const [checkingStatus, setCheckingStatus] = useState(true);
  const [initialStatusChecked, setInitialStatusChecked] = useState(false);
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);

  const stateRef = useRef(state);
  stateRef.current = state;
  const activeSessionIdRef = useRef(state.activeSessionId);
  activeSessionIdRef.current = state.activeSessionId;
  const voiceModalOpenRef = useRef(voiceModalOpen);
  voiceModalOpenRef.current = voiceModalOpen;
  const prevVoiceModalOpenRef = useRef(voiceModalOpen);
  const initialStatusCheckedRef = useRef(false);
  const isMountedRef = useRef(true);
  const statusAbortRef = useRef<AbortController | null>(null);
  const statusRequestIdRef = useRef(0);
  const activeChatRequestRef = useRef<ActiveChatRequest | null>(null);
  const nextChatRequestIdRef = useRef(0);
  const sendingRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);

  // Persist local state whenever it changes
  useEffect(() => {
    saveAppState(state);
  }, [state]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3200);
  }, []);

  const refreshEngineStatus = useCallback(async (opts?: { silent?: boolean }) => {
    statusAbortRef.current?.abort();
    const controller = new AbortController();
    statusAbortRef.current = controller;
    const reqId = ++statusRequestIdRef.current;

    if (!opts?.silent) {
      setCheckingStatus(true);
    }

    try {
      const next = await fetchEngineStatus(controller.signal);
      if (
        !isMountedRef.current ||
        controller.signal.aborted ||
        statusRequestIdRef.current !== reqId
      ) {
        return;
      }
      initialStatusCheckedRef.current = true;
      setInitialStatusChecked(true);
      setEngineStatus(next);
      setChatError((prev) => (prev === INITIAL_STATUS_WAIT_ERROR ? null : prev));
    } catch {
      // Aborted
    } finally {
      if (statusAbortRef.current === controller) {
        statusAbortRef.current = null;
      }
      if (isMountedRef.current && statusRequestIdRef.current === reqId) {
        setCheckingStatus(false);
      }
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    void refreshEngineStatus();
    const handleOnline = () => {
      void refreshEngineStatus({ silent: true });
    };
    window.addEventListener('online', handleOnline);
    return () => {
      isMountedRef.current = false;
      window.removeEventListener('online', handleOnline);
      statusAbortRef.current?.abort();
      statusAbortRef.current = null;
      activeChatRequestRef.current?.controller.abort();
      activeChatRequestRef.current = null;
      stopSpeaking();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [refreshEngineStatus]);

  const needsStatusRecovery =
    !engineStatus.reachable ||
    engineStatus.llm !== 'ready' ||
    engineStatus.stt !== 'ready';

  // Auto-recover status after loading/missing/error every 10s while visible, and re-check on return to active
  useEffect(() => {
    if (!initialStatusChecked || !needsStatusRecovery) {
      return;
    }

    let intervalId: number | null = null;

    const stopPolling = () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
    };

    const startPolling = () => {
      if (intervalId !== null || document.visibilityState === 'hidden') return;
      intervalId = window.setInterval(() => {
        if (document.visibilityState === 'hidden') {
          stopPolling();
          return;
        }
        if (!statusAbortRef.current) {
          void refreshEngineStatus({ silent: true });
        }
      }, STATUS_POLL_INTERVAL_MS);
    };

    const checkWhenActive = () => {
      if (document.visibilityState === 'hidden') return;
      if (!statusAbortRef.current) {
        void refreshEngineStatus({ silent: true });
      }
      startPolling();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkWhenActive();
      } else {
        stopPolling();
      }
    };

    const handleFocus = () => {
      checkWhenActive();
    };

    if (document.visibilityState !== 'hidden') {
      startPolling();
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleFocus);

    return () => {
      stopPolling();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleFocus);
    };
  }, [initialStatusChecked, needsStatusRecovery, refreshEngineStatus]);

  // Capture PWA beforeinstallprompt event
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const usingGuidedMode =
    state.forceGuidedMode ||
    (initialStatusChecked && (!engineStatus.reachable || engineStatus.llm !== 'ready'));

  const activeSession = useMemo(() => {
    return (
      state.sessions.find((s) => s.id === state.activeSessionId) ?? state.sessions[0]
    );
  }, [state.activeSessionId, state.sessions]);

  const todayKey = getLocalDateKey();
  const todayProgress = getOrCreateDailyProgress(state.progress, todayKey);
  const streak = calculateStreak(state.progress.activeDates, todayKey);

  const rollbackPendingUserMessage = useCallback((sessionId: string, userMsgId: string) => {
    setState((prev) => {
      let changed = false;
      const sessions = prev.sessions.map((ses) => {
        if (ses.id !== sessionId) return ses;
        const filtered = ses.messages.filter((m) => m.id !== userMsgId);
        if (filtered.length === ses.messages.length) return ses;
        changed = true;
        return {
          ...ses,
          messages: filtered,
        };
      });
      return changed ? { ...prev, sessions } : prev;
    });
  }, []);

  const abortInFlightChat = useCallback(
    (onlySource?: 'text' | 'voice') => {
      const activeReq = activeChatRequestRef.current;
      if (!activeReq) return;
      if (onlySource && activeReq.source !== onlySource) return;

      activeChatRequestRef.current = null;
      sendingRef.current = false;
      setSending(false);
      activeReq.controller.abort();
      rollbackPendingUserMessage(activeReq.sessionId, activeReq.userMsgId);
    },
    [rollbackPendingUserMessage],
  );

  // Cancel only in-flight voice requests when the Voice Call modal closes, preserving valid text sends
  useEffect(() => {
    if (prevVoiceModalOpenRef.current && !voiceModalOpen) {
      abortInFlightChat('voice');
    }
    prevVoiceModalOpenRef.current = voiceModalOpen;
  }, [voiceModalOpen, abortInFlightChat]);

  const handleStartNewSession = useCallback(
    (scenarioId: ScenarioId = 'bebas') => {
      abortInFlightChat();
      stopSpeaking();
      setChatError(null);
      setVoiceModalOpen(false);

      const modeUsed = usingGuidedMode ? 'guided' : 'ai';
      const fresh = createFreshSession(scenarioId, modeUsed, state.profile.name);

      setState((prev) => ({
        ...prev,
        sessions: [fresh, ...prev.sessions].slice(0, 40),
        activeSessionId: fresh.id,
      }));
      setActiveTab('chat');
    },
    [abortInFlightChat, state.profile.name, usingGuidedMode],
  );

  const handleSelectSession = useCallback(
    (sessionId: string) => {
      if (sessionId !== activeSessionIdRef.current) {
        abortInFlightChat();
        stopSpeaking();
        setChatError(null);
      }
      setState((prev) => ({
        ...prev,
        activeSessionId: sessionId,
      }));
      setActiveTab('chat');
    },
    [abortInFlightChat],
  );

  const handleDeleteSession = useCallback(
    (sessionId: string) => {
      if (sessionId === activeSessionIdRef.current) {
        abortInFlightChat();
        stopSpeaking();
      }
      setState((prev) => {
        const remaining = prev.sessions.filter((s) => s.id !== sessionId);
        if (remaining.length === 0) {
          const fresh = createFreshSession(
            'bebas',
            usingGuidedMode ? 'guided' : 'ai',
            prev.profile.name,
          );
          return {
            ...prev,
            sessions: [fresh],
            activeSessionId: fresh.id,
          };
        }
        const nextActive =
          prev.activeSessionId === sessionId ? remaining[0].id : prev.activeSessionId;
        return {
          ...prev,
          sessions: remaining,
          activeSessionId: nextActive,
        };
      });
    },
    [abortInFlightChat, usingGuidedMode],
  );

  const handleSendMessage = useCallback(
    async (
      rawText: string,
      source: 'text' | 'voice' = 'text',
    ): Promise<{ reply: string; hint?: string } | null> => {
      const cleaned = rawText.trim();
      if (!cleaned || sendingRef.current) return null;

      const currentState = stateRef.current;
      const currentSession =
        currentState.sessions.find((s) => s.id === currentState.activeSessionId) ??
        currentState.sessions[0];
      if (!currentSession) return null;

      // Do not call /api/chat or silently turn free chat into guided script before initial status check completes
      if (!initialStatusCheckedRef.current && !currentState.forceGuidedMode) {
        setChatError(INITIAL_STATUS_WAIT_ERROR);
        if (source === 'voice') {
          throw new Error(INITIAL_STATUS_WAIT_ERROR);
        }
        return null;
      }

      const targetSessionId = currentSession.id;
      const scenarioDef = getScenarioById(currentSession.scenarioId);
      const priorHistory: ChatTurnApi[] = currentSession.messages.map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const userMsg: ChatMessage = {
        id: createId('msg'),
        role: 'user',
        content: cleaned,
        timestamp: new Date().toISOString(),
        source,
      };

      const xpInput = {
        eventId: `turn:${targetSessionId}:${userMsg.id}`,
        kind: source === 'voice' ? ('voice_turn' as const) : ('chat_message' as const),
        xpAmount: source === 'voice' ? 15 : 10,
        label:
          source === 'voice'
            ? `Giliran suara (${scenarioDef.shortTitle})`
            : `Pesan latihan (${scenarioDef.shortTitle})`,
      };

      setChatError(null);

      // Guided Mode path (honest, offline-capable, never masquerades as AI)
      if (usingGuidedMode) {
        const guidedRes = advanceGuidedPractice(
          currentSession.scenarioId,
          currentSession.guidedStepIndex,
          cleaned,
        );

        const assistantMsg: ChatMessage = {
          id: createId('msg'),
          role: 'assistant',
          content: guidedRes.reply,
          timestamp: new Date().toISOString(),
          hint: guidedRes.hint,
          isGuided: true,
          starterChips: guidedRes.starterChips,
        };

        const previewXp = recordLearningEvent(currentState.progress, xpInput);

        setState((prev) => {
          const xpOutcome = recordLearningEvent(prev.progress, xpInput);
          return {
            ...prev,
            progress: xpOutcome.progress,
            sessions: prev.sessions.map((ses) => {
              if (ses.id !== targetSessionId) return ses;
              const autoTitle =
                ses.scenarioId === 'bebas' &&
                ses.messages.filter((m) => m.role === 'user').length === 0
                  ? cleaned.slice(0, 38) + (cleaned.length > 38 ? '…' : '')
                  : ses.title;
              return {
                ...ses,
                title: autoTitle,
                updatedAt: assistantMsg.timestamp,
                modeUsed: 'guided',
                guidedStepIndex: guidedRes.nextStepIndex,
                messages: [...ses.messages, userMsg, assistantMsg],
              };
            }),
          };
        });

        if (previewXp.completedMissionTitles.length > 0) {
          showToast(`Misi selesai! +${previewXp.xpGained} XP`);
        } else if (previewXp.xpGained > 0) {
          showToast(`+${previewXp.xpGained} XP tercatat`);
        }

        return { reply: assistantMsg.content, hint: assistantMsg.hint };
      }

      // Live Local AI path via POST /api/chat
      // Optimistically render user message without awarding XP; roll back if request fails or aborts
      const requestId = ++nextChatRequestIdRef.current;
      const controller = new AbortController();
      activeChatRequestRef.current = {
        id: requestId,
        controller,
        source,
        sessionId: targetSessionId,
        userMsgId: userMsg.id,
      };
      sendingRef.current = true;
      setSending(true);

      setState((prev) => ({
        ...prev,
        sessions: prev.sessions.map((ses) =>
          ses.id === targetSessionId
            ? {
                ...ses,
                messages: [...ses.messages, userMsg],
              }
            : ses,
        ),
      }));

      const isStillCurrent = () =>
        isMountedRef.current &&
        activeChatRequestRef.current?.id === requestId &&
        !controller.signal.aborted &&
        activeSessionIdRef.current === targetSessionId &&
        (source !== 'voice' || voiceModalOpenRef.current);

      try {
        const res = await sendChatMessage(
          {
            text: cleaned,
            history: priorHistory,
            profile: {
              name: currentState.profile.name.trim() || undefined,
              level: currentState.profile.level,
              interests:
                currentState.profile.interests.length > 0
                  ? currentState.profile.interests
                  : undefined,
              goal: currentState.profile.goal.trim() || undefined,
            },
            scenario: scenarioDef.apiScenario,
          },
          controller.signal,
        );

        // Discard & roll back stale response if aborted, session switched/deleted, or voice modal closed
        if (!isStillCurrent()) {
          rollbackPendingUserMessage(targetSessionId, userMsg.id);
          return null;
        }

        const assistantMsg: ChatMessage = {
          id: createId('msg'),
          role: 'assistant',
          content: res.reply,
          timestamp: new Date().toISOString(),
          hint: res.hint,
          correction: res.correction ?? null,
          isGuided: false,
        };

        const previewXp = recordLearningEvent(stateRef.current.progress, xpInput);

        setState((prev) => {
          const targetExists = prev.sessions.some((ses) => ses.id === targetSessionId);
          if (!targetExists) return prev;
          const xpOutcome = recordLearningEvent(prev.progress, xpInput);
          return {
            ...prev,
            progress: xpOutcome.progress,
            sessions: prev.sessions.map((ses) => {
              if (ses.id !== targetSessionId) return ses;
              const hasUserMsg = ses.messages.some((m) => m.id === userMsg.id);
              const priorUserCount = ses.messages.filter(
                (m) => m.role === 'user' && m.id !== userMsg.id,
              ).length;
              const autoTitle =
                ses.scenarioId === 'bebas' && priorUserCount === 0
                  ? cleaned.slice(0, 38) + (cleaned.length > 38 ? '…' : '')
                  : ses.title;
              return {
                ...ses,
                title: autoTitle,
                updatedAt: assistantMsg.timestamp,
                modeUsed: 'ai',
                correctionsCount: ses.correctionsCount + (res.correction ? 1 : 0),
                messages: hasUserMsg
                  ? [...ses.messages, assistantMsg]
                  : [...ses.messages, userMsg, assistantMsg],
              };
            }),
          };
        });

        if (previewXp.completedMissionTitles.length > 0) {
          showToast(`Misi selesai! +${previewXp.xpGained} XP`);
        } else if (previewXp.xpGained > 0) {
          showToast(`+${previewXp.xpGained} XP tercatat`);
        }

        return { reply: assistantMsg.content, hint: assistantMsg.hint };
      } catch (err) {
        rollbackPendingUserMessage(targetSessionId, userMsg.id);

        if (
          !isMountedRef.current ||
          controller.signal.aborted ||
          activeChatRequestRef.current?.id !== requestId ||
          (err instanceof ApiError && err.isAborted) ||
          activeSessionIdRef.current !== targetSessionId ||
          (source === 'voice' && !voiceModalOpenRef.current)
        ) {
          return null;
        }

        const errMessage =
          err instanceof Error
            ? err.message
            : 'Terjadi kendala saat menghubungi AI lokal.';
        setChatError(errMessage);

        // Refresh status if network/gateway failed so UI honestly reflects offline/missing/loading state
        if (
          err instanceof ApiError &&
          (err.isNetworkError || err.status === 502 || err.status === 503 || err.status === 504)
        ) {
          void refreshEngineStatus({ silent: true });
        }

        if (source === 'voice') {
          throw new Error(errMessage);
        }
        return null;
      } finally {
        if (activeChatRequestRef.current?.id === requestId) {
          activeChatRequestRef.current = null;
          sendingRef.current = false;
          if (isMountedRef.current) {
            setSending(false);
          }
        }
      }
    },
    [refreshEngineStatus, rollbackPendingUserMessage, showToast, usingGuidedMode],
  );

  const handleUpdateProfile = useCallback((patch: Partial<UserProfile>) => {
    setState((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        ...patch,
      },
    }));
  }, []);

  const handleUpdateVoiceSettings = useCallback((patch: Partial<VoiceSettings>) => {
    setState((prev) => ({
      ...prev,
      voiceSettings: {
        ...prev.voiceSettings,
        ...patch,
      },
    }));
  }, []);

  const handleSaveWord = useCallback(
    (entry: { word: string; meaning: string; example: string }) => {
      const normalizedKey = entry.word.trim().toLowerCase();
      if (!normalizedKey) return;

      const current = stateRef.current;
      const previewVocab = upsertVocabItem(current.vocab, {
        ...entry,
        sourceScenarioId: activeSession.scenarioId,
      });

      let toastMsg: string;
      if (previewVocab.isNew) {
        const previewXp = recordLearningEvent(current.progress, {
          eventId: `word_save:${normalizedKey}`,
          kind: 'word_saved',
          xpAmount: 5,
          label: `Simpan kosakata "${previewVocab.item.word}"`,
        });
        if (previewXp.completedMissionTitles.length > 0) {
          toastMsg = `Misi selesai! Kata "${previewVocab.item.word}" disimpan (+${previewXp.xpGained} XP)`;
        } else {
          toastMsg =
            previewXp.xpGained > 0
              ? `Kata "${previewVocab.item.word}" disimpan (+${previewXp.xpGained} XP)`
              : `Kata "${previewVocab.item.word}" disimpan`;
        }
      } else {
        toastMsg = `Kata "${previewVocab.item.word}" diperbarui`;
      }

      setState((prev) => {
        const res = upsertVocabItem(prev.vocab, {
          ...entry,
          sourceScenarioId: activeSession.scenarioId,
        });

        let nextProgress = prev.progress;
        if (res.isNew) {
          const xpRes = recordLearningEvent(prev.progress, {
            eventId: `word_save:${normalizedKey}`,
            kind: 'word_saved',
            xpAmount: 5,
            label: `Simpan kosakata "${res.item.word}"`,
          });
          nextProgress = xpRes.progress;
        }

        return {
          ...prev,
          vocab: res.vocab,
          progress: nextProgress,
        };
      });

      showToast(toastMsg);
    },
    [activeSession.scenarioId, showToast],
  );

  const handleDeleteWord = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      vocab: prev.vocab.filter((v) => v.id !== id),
    }));
  }, []);

  const handleRecordVocabReview = useCallback(
    (itemId: string, remembered: boolean) => {
      const reviewEventId = createId('rev');
      setState((prev) => {
        const wordItem = prev.vocab.find((v) => v.id === itemId);
        const nextVocab = updateVocabReviewResult(prev.vocab, itemId, remembered);
        const xpRes = recordLearningEvent(prev.progress, {
          eventId: `review:${itemId}:${reviewEventId}`,
          kind: 'vocab_review',
          xpAmount: remembered ? 5 : 2,
          label: `Latihan ulang "${wordItem?.word ?? 'kosakata'}"`,
        });

        return {
          ...prev,
          vocab: nextVocab,
          progress: xpRes.progress,
        };
      });
    },
    [],
  );

  const handleHelpUsed = useCallback(
    (idea: string) => {
      const normalized = idea.trim().toLowerCase().slice(0, 60);
      const helpKey = `help:${todayKey}:${normalized}`;
      const helpXpInput = {
        eventId: helpKey,
        kind: 'help_used' as const,
        xpAmount: 5,
        label: 'Gunakan Bantu Susun',
      };

      const previewXp = recordLearningEvent(stateRef.current.progress, helpXpInput);

      setState((prev) => {
        const xpRes = recordLearningEvent(prev.progress, helpXpInput);
        return {
          ...prev,
          progress: xpRes.progress,
        };
      });

      if (previewXp.completedMissionTitles.length > 0) {
        showToast(`Misi selesai! Bantu Susun siap dipakai (+${previewXp.xpGained} XP)`);
      } else if (previewXp.xpGained > 0) {
        showToast(`Bantu Susun siap dipakai (+${previewXp.xpGained} XP)`);
      }
    },
    [showToast, todayKey],
  );

  const handleResetAllData = useCallback(() => {
    abortInFlightChat();
    stopSpeaking();
    setVoiceModalOpen(false);
    const clean = clearAllLingoData();
    setState(clean);
    setChatError(null);
    setActiveTab('chat');
    showToast('Semua data lokal telah dihapus.');
  }, [abortInFlightChat, showToast]);

  const handleTriggerInstallPwa = useCallback(async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    await installEvent.userChoice;
    setInstallEvent(null);
  }, [installEvent]);

  const lastAssistantMessage =
    [...activeSession.messages].reverse().find((m) => m.role === 'assistant')?.content ??
    getScenarioById(activeSession.scenarioId).openingReply;

  const missionProgressMap = {
    send_3_messages: todayProgress.messagesSent,
    use_help_or_word: todayProgress.helpOrWordUsed,
    voice_or_review: todayProgress.voiceOrReviewCompleted,
  };

  return (
    <div className="h-dvh-app w-full flex flex-col lg:flex-row overflow-hidden bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      {/* Desktop Left Navigation Rail */}
      <aside className="hidden lg:flex w-[232px] shrink-0 flex-col border-r border-[#dcebe8] bg-white px-3.5 py-4 justify-between">
        <div className="space-y-5">
          {/* Brand Lockup (clean emblem so featured Lino stays the focal point) */}
          <div className="flex items-center gap-2.5 px-1.5">
            <div
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#2dd4bf] to-[#0f766e] shadow-xs"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                <path
                  d="M4.5 16.5C8.5 15.8 12.2 12.6 15.2 7.2C16.2 5.4 18.2 4.6 20 5C19.2 8.8 17.1 12.7 13.7 15.5C11.1 17.6 7.8 18.3 4.5 16.5Z"
                  fill="#FEF08A"
                />
                <path
                  d="M5.5 13C7.2 8.8 10.6 6 14.5 5.4C13.1 8.8 10.1 11.7 5.5 13Z"
                  fill="#FFFFFF"
                  fillOpacity="0.92"
                />
              </svg>
            </div>
            <div>
              <span className="font-display text-[22px] font-bold tracking-tight text-teal-800 block leading-none">
                LINGO
              </span>
              <span className="text-[11px] font-bold text-[#5f7d82]">
                Teman Inggris Lokal
              </span>
            </div>
          </div>

          {/* Primary Navigation */}
          <nav aria-label="Navigasi utama" className="space-y-1">
            {NAV_ITEMS.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex w-full min-h-[44px] items-center justify-between rounded-xl px-3 text-sm font-extrabold transition ${
                    active
                      ? 'bg-[#e6f7f4] text-teal-900'
                      : 'text-[#486469] hover:bg-[#f4faf9] hover:text-[#142c30]'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon size={18} className={active ? 'text-teal-700' : 'text-[#627e83]'} />
                    <span>{label}</span>
                  </span>
                  {id === 'vocab' && state.vocab.length > 0 && (
                    <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[11px] font-extrabold text-teal-900">
                      {state.vocab.length}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Desktop Engine Status (single source of truth on desktop) */}
        <div className="border-t border-[#e8f2f0] pt-3 px-1">
          <StatusPill
            status={engineStatus}
            usingGuidedMode={usingGuidedMode}
            onClick={() => setActiveTab('settings')}
          />
        </div>
      </aside>

      {/* Mobile Compact Top Header (hidden on Chat tab, which has its own unified single header) */}
      {activeTab !== 'chat' && (
        <div className="flex lg:hidden shrink-0 items-center justify-between gap-2 border-b border-[#dcebe8] bg-white px-3 py-2">
          <div className="flex items-center gap-2">
            <span className="font-display text-lg font-bold text-teal-800 leading-none">
              LINGO
            </span>
            <StatusPill
              status={engineStatus}
              usingGuidedMode={usingGuidedMode}
              onClick={() => setActiveTab('settings')}
              compact
            />
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('progress')}
            className="flex items-center gap-2 rounded-full border border-[#d7e7e4] bg-[#f7fbfa] px-2.5 py-1 text-xs font-extrabold min-h-[36px]"
            aria-label={`Streak ${streak} hari dan ${state.progress.totalXp} XP`}
          >
            <span className="inline-flex items-center gap-1 text-rose-600">
              <Flame size={14} /> {streak}
            </span>
            <span className="text-[#c5dcd8]">|</span>
            <span className="inline-flex items-center gap-1 text-amber-700">
              <Sparkles size={14} /> {state.progress.totalXp} XP
            </span>
          </button>
        </div>
      )}

      {/* Center Main Workspace */}
      <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
        {activeTab === 'chat' && (
          <ChatView
            session={activeSession}
            profile={state.profile}
            engineStatus={engineStatus}
            usingGuidedMode={usingGuidedMode}
            sending={sending}
            errorBanner={chatError}
            vocab={state.vocab}
            voiceSettings={state.voiceSettings}
            onSendMessage={handleSendMessage}
            onNewChat={() => handleStartNewSession('bebas')}
            onOpenScenarios={() => setActiveTab('scenarios')}
            onOpenVoiceCall={() => setVoiceModalOpen(true)}
            onOpenSettings={() => setActiveTab('settings')}
            onUpdateProfile={handleUpdateProfile}
            onSaveWord={handleSaveWord}
            onHelpUsed={handleHelpUsed}
            onDismissError={() => setChatError(null)}
          />
        )}

        {activeTab === 'scenarios' && (
          <ScenariosView
            activeScenarioId={activeSession.scenarioId}
            onStartScenario={(id) => handleStartNewSession(id)}
          />
        )}

        {activeTab === 'history' && (
          <HistoryView
            sessions={state.sessions}
            activeSessionId={activeSession.id}
            onSelectSession={handleSelectSession}
            onDeleteSession={handleDeleteSession}
            onNewChat={() => handleStartNewSession('bebas')}
          />
        )}

        {activeTab === 'vocab' && (
          <VocabView
            vocab={state.vocab}
            voiceSettings={state.voiceSettings}
            onAddWord={handleSaveWord}
            onDeleteWord={handleDeleteWord}
            onRecordReview={handleRecordVocabReview}
            onGoToChat={() => setActiveTab('chat')}
          />
        )}

        {activeTab === 'progress' && (
          <ProgressView
            progress={state.progress}
            sessions={state.sessions}
            vocab={state.vocab}
            onGoToChat={() => setActiveTab('chat')}
            onGoToScenarios={() => setActiveTab('scenarios')}
            onGoToVocab={() => setActiveTab('vocab')}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            state={state}
            engineStatus={engineStatus}
            checkingStatus={checkingStatus}
            usingGuidedMode={usingGuidedMode}
            canInstallPwa={Boolean(installEvent)}
            onRefreshStatus={() => void refreshEngineStatus()}
            onUpdateProfile={handleUpdateProfile}
            onToggleForceGuided={(force) =>
              setState((prev) => ({ ...prev, forceGuidedMode: force }))
            }
            onResetAllData={handleResetAllData}
            onTriggerInstallPwa={() => void handleTriggerInstallPwa()}
          />
        )}
      </main>

      {/* Desktop Right Context & Progress Rail */}
      <aside className="hidden xl:flex w-[304px] shrink-0 flex-col border-l border-[#dcebe8] bg-white px-4 py-4 space-y-5 overflow-y-auto">
        {/* Streak & XP Quick Summary */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-[15px] font-bold text-[#142c30]">Progres Hari Ini</h2>
            <button
              type="button"
              onClick={() => setActiveTab('progress')}
              className="text-xs font-extrabold text-teal-700 hover:underline"
            >
              Detail
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-2xl bg-[#fff3ef] border border-rose-200/80 px-3 py-2.5">
              <span className="text-[11px] font-extrabold text-rose-700 flex items-center gap-1">
                <Flame size={13} /> Streak
              </span>
              <p className="font-display text-xl font-bold text-[#142c30] mt-0.5 leading-tight">
                {streak} hari
              </p>
            </div>
            <div className="rounded-2xl bg-[#fef9e3] border border-amber-200/90 px-3 py-2.5">
              <span className="text-[11px] font-extrabold text-amber-800 flex items-center gap-1">
                <Sparkles size={13} /> Total XP
              </span>
              <p className="font-display text-xl font-bold text-[#142c30] mt-0.5 leading-tight">
                {state.progress.totalXp}
              </p>
            </div>
          </div>
        </section>

        {/* Daily Missions (full readable titles, no truncation) */}
        <section className="border-t border-[#e8f2f0] pt-4 space-y-3">
          <h2 className="font-display text-[15px] font-bold text-[#142c30]">Misi Harian</h2>
          <div className="space-y-3">
            {DAILY_MISSIONS.map((m) => {
              const cur = Math.min(m.target, missionProgressMap[m.id]);
              const done = cur >= m.target;
              return (
                <div key={m.id} className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2 text-xs">
                    <span
                      className={`font-bold flex items-start gap-1.5 leading-snug ${
                        done ? 'text-emerald-800' : 'text-[#24454a]'
                      }`}
                    >
                      {done && (
                        <CheckCircle2 size={14} className="text-emerald-600 shrink-0 mt-0.5" />
                      )}
                      <span>{m.title}</span>
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                        done
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-[#eef6f4] text-[#4b6a6f]'
                      }`}
                    >
                      {cur}/{m.target}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#e6f2ef]">
                    <div
                      className={`h-full rounded-full transition-all ${done ? 'bg-emerald-500' : 'bg-teal-500'}`}
                      style={{ width: `${Math.round((cur / m.target) * 100)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Quick Roleplay Launcher with Illustrative Scenario Icons & Accent Colors */}
        <section className="border-t border-[#e8f2f0] pt-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-[15px] font-bold text-[#142c30]">Coba Skenario</h2>
            <button
              type="button"
              onClick={() => setActiveTab('scenarios')}
              className="text-xs font-extrabold text-teal-700 hover:underline"
            >
              Semua (8)
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {SCENARIOS.filter((s) => s.id !== 'bebas')
              .slice(0, 6)
              .map((sc) => {
                const scAccent = getScenarioAccentClasses(sc.accent);
                const isActiveScenario =
                  activeTab === 'chat' && activeSession.scenarioId === sc.id;
                return (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => handleStartNewSession(sc.id)}
                    className={`group flex items-center gap-2 rounded-2xl border p-2 text-left transition hover:-translate-y-0.5 hover:shadow-xs ${
                      isActiveScenario
                        ? `${scAccent.bg} ${scAccent.border} ${scAccent.text}`
                        : 'border-[#dfeeeb] bg-[#f8fcfb] text-[#1c3d42] hover:border-teal-400 hover:bg-white'
                    }`}
                  >
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border ${scAccent.bg} ${scAccent.text} ${scAccent.border}`}
                    >
                      <ScenarioIcon name={sc.iconName} size={15} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-extrabold leading-tight truncate">
                        {sc.shortTitle}
                      </span>
                      <span className="block text-[10px] font-bold opacity-65">
                        {sc.difficulty}
                      </span>
                    </span>
                  </button>
                );
              })}
          </div>
        </section>
      </aside>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Navigasi bawah"
        className="flex lg:hidden shrink-0 border-t border-[#dcebe8] bg-white pb-safe"
      >
        <div className="grid w-full grid-cols-6">
          {NAV_ITEMS.map(({ id, mobileLabel, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-[52px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[10px] font-extrabold transition ${
                  active ? 'text-teal-700 bg-[#edf8f6]' : 'text-[#5b767b]'
                }`}
              >
                <Icon size={18} strokeWidth={active ? 2.5 : 2} />
                <span className="truncate max-w-full">{mobileLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Two-Way Voice Call Overlay */}
      {voiceModalOpen && (
        <VoiceCallModal
          scenarioTitle={getScenarioById(activeSession.scenarioId).title}
          lastAssistantReply={lastAssistantMessage}
          engineStatus={engineStatus}
          usingGuidedMode={usingGuidedMode}
          voiceSettings={state.voiceSettings}
          onUpdateVoiceSettings={handleUpdateVoiceSettings}
          onSendVoiceMessage={(text) => handleSendMessage(text, 'voice')}
          onClose={() => setVoiceModalOpen(false)}
        />
      )}

      {/* Non-intrusive XP / Action Toast */}
      {storageIssue && activeTab !== 'settings' && !voiceModalOpen && (
        <div role="alert" className="fixed inset-x-3 top-3 z-50 mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-bold text-amber-950 shadow-md">
          <span className="flex-1">
            {storageIssue.kind === 'corrupt'
              ? 'Data lama tidak terbaca. Periksa opsi pemulihan.'
              : 'Progres belum tersimpan. Ekspor data sebelum keluar.'}
          </span>
          <button type="button" className="min-h-11 underline" onClick={() => setActiveTab('settings')}>
            Pengaturan
          </button>
        </div>
      )}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-16 lg:bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-full border-2 border-teal-700 bg-[#142c30] px-4 py-2 text-xs font-extrabold text-white shadow-lg flex items-center gap-2 whitespace-nowrap"
        >
          <Sparkles size={14} className="text-amber-300" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}

export default App;

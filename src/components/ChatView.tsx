import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Compass,
  Lightbulb,
  Loader2,
  Phone,
  PlusCircle,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import { getScenarioById } from '../data/scenarios';
import { normalizeWordToken } from '../data/dictionary';
import { speakEnglish, stopSpeaking } from '../services/speech';
import { BantuSusunPanel } from './BantuSusunPanel';
import { LinoMascot } from './LinoMascot';
import { getScenarioAccentClasses, ScenarioIcon } from './ScenarioIcon';
import { StatusPill } from './StatusPill';
import { WordPopover } from './WordPopover';
import type {
  ApiProfilePayload,
  CefrLevel,
  ChatTurnApi,
  ConversationSession,
  EngineStatus,
  HelpLevel,
  LinoMood,
  UserProfile,
  VocabItem,
  VoiceSettings,
} from '../types/lingo';

interface ChatViewProps {
  session: ConversationSession;
  profile: UserProfile;
  engineStatus: EngineStatus;
  usingGuidedMode: boolean;
  sending: boolean;
  errorBanner: string | null;
  vocab: VocabItem[];
  voiceSettings: VoiceSettings;
  onSendMessage: (text: string, source?: 'text' | 'voice') => Promise<unknown>;
  onNewChat: () => void;
  onOpenScenarios: () => void;
  onOpenVoiceCall: () => void;
  onOpenSettings: () => void;
  onUpdateProfile: (patch: Partial<UserProfile>) => void;
  onSaveWord: (entry: { word: string; meaning: string; example: string }) => void;
  onHelpUsed: (idea: string) => void;
  onDismissError: () => void;
}

const INTEREST_OPTIONS = [
  'Karier & Kantor',
  'Traveling',
  'Kopi & Kuliner',
  'Film & Musik',
  'Teknologi',
  'Obrolan Harian',
];

function TappableEnglishText({
  text,
  onTapWord,
  large = false,
}: {
  text: string;
  onTapWord: (word: string) => void;
  large?: boolean;
}) {
  // Split preserving whitespace so natural layout stays intact
  const tokens = text.split(/(\s+)/);

  return (
    <p
      data-testid="lino-message-text"
      className={`${
        large ? 'text-[16px] sm:text-[18px] leading-[1.6]' : 'text-[15px] sm:text-base leading-relaxed'
      } font-bold text-[#142c30] break-words`}
    >
      {tokens.map((token, index) => {
        if (/^\s+$/.test(token)) return <span key={index}>{token}</span>;
        const clean = normalizeWordToken(token);
        if (!clean || clean.length < 2) {
          return <span key={index}>{token}</span>;
        }
        return (
          <button
            key={`${index}-${clean}`}
            type="button"
            onClick={() => onTapWord(clean)}
            className="inline rounded-md px-[2px] -mx-[2px] py-0.5 text-left font-bold text-[#142c30] transition-colors hover:bg-teal-100/80 hover:text-teal-950 active:bg-teal-200/70 focus-visible:bg-amber-100"
            title={`Lihat arti "${clean}"`}
          >
            {token}
          </button>
        );
      })}
    </p>
  );
}

export function ChatView({
  session,
  profile,
  engineStatus,
  usingGuidedMode,
  sending,
  errorBanner,
  vocab,
  voiceSettings,
  onSendMessage,
  onNewChat,
  onOpenScenarios,
  onOpenVoiceCall,
  onOpenSettings,
  onUpdateProfile,
  onSaveWord,
  onHelpUsed,
  onDismissError,
}: ChatViewProps) {
  const [draft, setDraftState] = useState('');
  const [showBantuSusun, setShowBantuSusun] = useState(false);
  const [activeWord, setActiveWord] = useState<{ word: string; history: ChatTurnApi[] } | null>(null);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [revealedHints, setRevealedHints] = useState<Record<string, boolean>>({});
  const [showPersonalizeForm, setShowPersonalizeForm] = useState(false);
  const [quickName, setQuickName] = useState(profile.name);
  const [quickGoal, setQuickGoal] = useState(profile.goal);
  const [quickInterests, setQuickInterests] = useState<string[]>(profile.interests);
  const [ttsWarning, setTtsWarning] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const isMountedRef = useRef(true);
  const sessionIdRef = useRef(session.id);
  sessionIdRef.current = session.id;
  const prevSessionIdRef = useRef(session.id);
  const draftEditVersionRef = useRef(0);

  const setDraft = useCallback((next: React.SetStateAction<string>) => {
    draftEditVersionRef.current += 1;
    setDraftState(next);
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setQuickName(profile.name);
    setQuickGoal(profile.goal);
    setQuickInterests(profile.interests);
  }, [profile.goal, profile.interests, profile.name]);

  const scenario = getScenarioById(session.scenarioId);
  const accent = getScenarioAccentClasses(scenario.accent);

  const apiProfile: ApiProfilePayload = useMemo(
    () => ({
      name: profile.name.trim() || undefined,
      level: profile.level,
      interests: profile.interests.length > 0 ? profile.interests : undefined,
      goal: profile.goal.trim() || undefined,
    }),
    [profile.goal, profile.interests, profile.level, profile.name],
  );

  const apiHistory: ChatTurnApi[] = useMemo(
    () =>
      session.messages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
    [session.messages],
  );

  // Clear the previous conversation's draft and dialogs before painting the next one.
  useLayoutEffect(() => {
    stopSpeaking();
    setSpeakingMessageId(null);
    if (prevSessionIdRef.current !== session.id) {
      prevSessionIdRef.current = session.id;
      draftEditVersionRef.current += 1;
      setDraftState('');
      setShowBantuSusun(false);
      setActiveWord(null);
      setRevealedHints({});
      setTtsWarning(null);
      setShowPersonalizeForm(false);
    }
    return () => {
      stopSpeaking();
    };
  }, [session.id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [session.messages.length, sending]);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned || sending) return;

    const submitSessionId = session.id;
    setDraftState('');
    const submitDraftVersion = draftEditVersionRef.current;
    setShowBantuSusun(false);

    const restoreDraftIfSafe = () => {
      if (
        isMountedRef.current &&
        sessionIdRef.current === submitSessionId &&
        draftEditVersionRef.current === submitDraftVersion
      ) {
        setDraftState((current) => (current.trim().length > 0 ? current : cleaned));
      }
    };

    try {
      const result = await onSendMessage(cleaned, 'text');
      if (!result) {
        restoreDraftIfSafe();
      }
    } catch {
      restoreDraftIfSafe();
    }
  };

  const handleInsertIntoDraft = (sentence: string) => {
    setDraft(sentence);
    setShowBantuSusun(false);
    window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 40);
  };

  const handleSpeakMessage = (msgId: string, text: string, slow = false) => {
    setTtsWarning(null);
    if (speakingMessageId === msgId && !slow) {
      stopSpeaking();
      setSpeakingMessageId(null);
      return;
    }

    const started = speakEnglish(text, {
      rate: slow ? 0.72 : voiceSettings.rate,
      voiceURI: voiceSettings.voiceURI,
      onStart: () => setSpeakingMessageId(msgId),
      onEnd: () => setSpeakingMessageId(null),
      onError: (msg) => {
        setSpeakingMessageId(null);
        setTtsWarning(msg);
      },
    });
    if (started) setSpeakingMessageId(msgId);
  };

  const latestAssistantMsg = [...session.messages]
    .reverse()
    .find((m) => m.role === 'assistant');

  const showWelcomePersonalizeBanner =
    !profile.onboardingDismissed && !profile.name.trim() && session.messages.length <= 2;

  const linoHeaderMood: LinoMood = sending
    ? 'thinking'
    : speakingMessageId
      ? 'speaking'
      : usingGuidedMode
        ? 'guided'
        : 'happy';

  const savedWordsLower = useMemo(
    () => new Set(vocab.map((v) => v.word.toLowerCase())),
    [vocab],
  );

  const isOpeningStage =
    session.messages.length === 1 && session.messages[0]?.role === 'assistant' && !sending;
  const openingMsg = isOpeningStage ? session.messages[0] : null;

  function openWord(word: string, index: number) {
    // The same word can have a different meaning in a later message.
    setActiveWord({ word, history: apiHistory.slice(Math.max(0, index - 3), index + 1) });
  }

  return (
    <div className="flex h-full min-h-0 flex-col chat-stage-bg">
      {/* Unified Single Top Header (Mobile: Brand + Status + Suara + Baru | Desktop: Scenario + Level + Suara + Baru) */}
      <header className="shrink-0 border-b border-[#dcebe8] bg-white/95 px-3 sm:px-5 py-2 backdrop-blur-xs">
        <div className="flex items-center justify-between gap-2">
          {/* Mobile Brand & Status (replaces stacked double header) */}
          <div className="flex lg:hidden items-center gap-2 min-w-0">
            <span className="font-display text-lg font-bold tracking-tight text-teal-800 leading-none">
              LINGO
            </span>
            <StatusPill
              status={engineStatus}
              usingGuidedMode={usingGuidedMode}
              onClick={onOpenSettings}
              compact
            />
          </div>

          {/* Desktop Active Scenario Context */}
          <div className="hidden lg:flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onOpenScenarios}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-extrabold transition hover:brightness-95 ${accent.bg} ${accent.text} ${accent.border}`}
              title="Ganti skenario roleplay"
            >
              <ScenarioIcon name={scenario.iconName} size={14} />
              <span>{scenario.title}</span>
            </button>
            <span className="inline-flex rounded-full bg-[#eef7f5] px-2.5 py-1 text-[11px] font-extrabold text-[#365a60]">
              Level {profile.level}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenVoiceCall}
              className="btn-3d btn-yellow min-h-[40px] px-3 sm:px-3.5 text-xs sm:text-sm"
              title="Mulai panggilan suara 2 arah dengan Lino"
            >
              <Phone size={15} />
              <span>Suara</span>
            </button>
            <button
              type="button"
              onClick={onNewChat}
              aria-label="Mulai obrolan baru"
              title="Mulai obrolan baru tanpa topik lama"
              className="btn-3d btn-surface min-h-[40px] px-2.5 sm:px-3 text-xs"
            >
              <PlusCircle size={16} className="text-teal-700" />
              <span className="hidden lg:inline">Baru</span>
            </button>
          </div>
        </div>
      </header>

      {/* Honest Guided Mode Banner */}
      {usingGuidedMode && (
        <div className="shrink-0 border-b border-amber-300 bg-amber-50 px-3.5 sm:px-5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
          <div className="flex items-center gap-2 min-w-0">
            <Compass size={15} className="shrink-0 text-amber-700" />
            <p className="font-bold leading-snug">
              Mode Latihan Terpandu aktif{' '}
              <span className="font-semibold text-amber-900">
                (bukan AI bebas — ikuti contoh kalimat di bawah)
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenSettings}
            className="rounded-lg border border-amber-400 bg-white px-2.5 py-1 text-[11px] font-extrabold text-amber-900 hover:bg-amber-100 shrink-0 min-h-[30px]"
          >
            Cara aktifkan AI
          </button>
        </div>
      )}

      {/* Scrollable Chat Thread */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-2 sm:py-3 flex flex-col">
        {/* Lightweight 1-Line Context & Optional Profile Offer */}
        {!showPersonalizeForm ? (
          <div
            className={`mx-auto w-full max-w-2xl shrink-0 ${
              showWelcomePersonalizeBanner ? 'mb-1 sm:mb-1.5' : 'mb-1 lg:mb-0'
            }`}
          >
            {/* Mobile single-row strip: Scenario pill + lightweight profile offer */}
            <div className="flex lg:hidden items-center justify-between gap-2">
              <button
                type="button"
                onClick={onOpenScenarios}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-extrabold transition hover:brightness-95 min-w-0 ${accent.bg} ${accent.text} ${accent.border}`}
                title="Ganti skenario roleplay"
              >
                <ScenarioIcon name={scenario.iconName} size={12} className="shrink-0" />
                <span className="truncate max-w-[128px]">{scenario.shortTitle}</span>
                <span className="opacity-70 shrink-0">· {profile.level}</span>
              </button>

              {showWelcomePersonalizeBanner && (
                <div className="inline-flex items-center gap-1 rounded-full border border-[#d2e7e2] bg-white/90 pl-2.5 pr-1 py-0.5 shadow-2xs shrink-0">
                  <Sparkles size={12} className="text-amber-500 shrink-0" />
                  <button
                    type="button"
                    onClick={() => setShowPersonalizeForm(true)}
                    className="text-[11px] font-extrabold text-teal-800 hover:text-teal-950 py-0.5 pr-0.5 whitespace-nowrap"
                  >
                    Isi profil
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateProfile({ onboardingDismissed: true })}
                    aria-label="Lewati kenalan"
                    title="Lewati"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[#6c878c] hover:bg-[#edf5f3] hover:text-[#142c30]"
                  >
                    <X size={13} />
                  </button>
                </div>
              )}
            </div>

            {/* Desktop single-line unobtrusive profile strip */}
            {showWelcomePersonalizeBanner && (
              <div className="hidden lg:flex mx-auto max-w-xl items-center justify-between gap-3 rounded-full border border-[#d6ebe6] bg-white/80 px-3.5 py-1.5 text-xs backdrop-blur-xs">
                <span className="flex items-center gap-1.5 font-semibold text-[#47666b] truncate">
                  <Sparkles size={13} className="shrink-0 text-amber-500" />
                  <span className="truncate">
                    Level <strong className="text-teal-800">{profile.level}</strong> aktif · Mau Lino kenal namamu?
                  </span>
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowPersonalizeForm(true)}
                    className="rounded-full bg-[#e6f7f4] px-3 py-1 text-[11px] font-extrabold text-teal-800 transition hover:bg-teal-100"
                  >
                    Isi singkat
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateProfile({ onboardingDismissed: true })}
                    className="rounded-full px-2 py-1 text-[11px] font-bold text-[#6c878c] transition hover:bg-[#edf5f3] hover:text-[#142c30]"
                  >
                    Lewati
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="mx-auto mb-3 w-full max-w-xl shrink-0 rounded-2xl border border-[#cce4df] bg-white p-3.5 sm:p-4 shadow-sm">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onUpdateProfile({
                  name: quickName.trim(),
                  goal: quickGoal.trim(),
                  interests: quickInterests,
                  onboardingDismissed: true,
                });
                setShowPersonalizeForm(false);
              }}
              className="space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-[#142c30]">
                  Kenalan singkat dengan Lino
                </h3>
                <button
                  type="button"
                  onClick={() => setShowPersonalizeForm(false)}
                  aria-label="Tutup form kenalan"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5b767b] hover:bg-[#f2f8f7]"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-bold text-[#142c30] mb-1">
                    Nama panggilan
                  </label>
                  <input
                    type="text"
                    value={quickName}
                    onChange={(e) => setQuickName(e.target.value)}
                    placeholder="Contoh: Dina, Sari, Raka..."
                    className="w-full min-h-[42px] rounded-xl border-2 border-[#d7e7e4] bg-white px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#142c30] mb-1">
                    Tujuan latihan
                  </label>
                  <input
                    type="text"
                    value={quickGoal}
                    onChange={(e) => setQuickGoal(e.target.value)}
                    placeholder="Contoh: berani ngomong saat meeting"
                    className="w-full min-h-[42px] rounded-xl border-2 border-[#d7e7e4] bg-white px-3 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <span className="block text-xs font-bold text-[#142c30] mb-1">Level</span>
                  <div className="flex gap-1.5">
                    {(['A1', 'A2', 'B1'] as CefrLevel[]).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => onUpdateProfile({ level: lvl })}
                        className={`flex-1 min-h-[38px] rounded-xl border-2 text-xs font-extrabold ${
                          profile.level === lvl
                            ? 'border-teal-600 bg-teal-50 text-teal-900'
                            : 'border-[#d7e7e4] bg-white text-[#486469]'
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <span className="block text-xs font-bold text-[#142c30] mb-1">
                    Tingkat bantuan
                  </span>
                  <div className="flex gap-1.5">
                    {(
                      [
                        { id: 'extra', label: 'Ekstra' },
                        { id: 'medium', label: 'Sedang' },
                        { id: 'minimal', label: 'Minimal' },
                      ] as { id: HelpLevel; label: string }[]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdateProfile({ helpLevel: opt.id })}
                        className={`flex-1 min-h-[38px] rounded-xl border-2 text-xs font-extrabold ${
                          profile.helpLevel === opt.id
                            ? 'border-teal-600 bg-teal-50 text-teal-900'
                            : 'border-[#d7e7e4] bg-white text-[#486469]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <span className="block text-xs font-bold text-[#142c30] mb-1.5">
                  Minat topik (pilih sesukamu)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {INTEREST_OPTIONS.map((tag) => {
                    const active = quickInterests.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() =>
                          setQuickInterests((prev) =>
                            prev.includes(tag)
                              ? prev.filter((item) => item !== tag)
                              : [...prev, tag],
                          )
                        }
                        className={`min-h-[34px] rounded-full border-2 px-3 text-xs font-bold transition ${
                          active
                            ? 'border-teal-600 bg-teal-600 text-white'
                            : 'border-[#d7e7e4] bg-white text-[#486469]'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onUpdateProfile({ onboardingDismissed: true });
                    setShowPersonalizeForm(false);
                  }}
                  className="min-h-[40px] rounded-xl px-3 text-xs font-bold text-[#5b767b] hover:bg-[#f2f8f7]"
                >
                  Lewati
                </button>
                <button type="submit" className="btn-3d btn-teal px-4 text-xs">
                  Simpan & Mulai
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Opening Focal Stage: Large Expressive Lino + Single Short Greeting Bubble + Starters */}
        {openingMsg ? (
          (() => {
            const isSpeakingThis = speakingMessageId === openingMsg.id;
            const showHintByDefault = profile.helpLevel === 'extra';
            const hintVisible = showHintByDefault || Boolean(revealedHints[openingMsg.id]);

            return (
              <div className="mx-auto my-auto flex w-full max-w-xl flex-col items-center py-0.5 sm:py-1">
                {/* One large expressive Lino illustration */}
                <LinoMascot
                  mood={linoHeaderMood}
                  size={136}
                  featured
                  className="h-[92px] w-[92px] sm:h-[136px] sm:w-[136px]"
                />

                {/* Clean Speech Bubble with soft top pointer */}
                <div className="relative mt-0.5 sm:mt-1.5 w-full rounded-3xl border border-[#cde4df] bg-white px-3.5 py-2.5 sm:px-6 sm:py-4 lino-hero-bubble">
                  <div
                    aria-hidden="true"
                    className="absolute -top-2 left-1/2 h-4 w-4 -translate-x-1/2 rotate-45 border-l border-t border-[#cde4df] bg-white"
                  />

                  <div className="relative">
                    <TappableEnglishText
                      text={openingMsg.content}
                      onTapWord={(w) => openWord(w, 0)}
                      large
                    />

                    {/* Audio Playback & Tap Cue */}
                    <div className="mt-2 sm:mt-2.5 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#edf5f3]">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            handleSpeakMessage(openingMsg.id, openingMsg.content, false)
                          }
                          className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition ${
                            isSpeakingThis
                              ? 'border-teal-500 bg-teal-50 text-teal-900'
                              : 'border-[#d3e6e2] bg-[#f5fbfa] text-[#24494f] hover:bg-teal-50'
                          }`}
                        >
                          {isSpeakingThis ? <VolumeX size={14} /> : <Volume2 size={14} />}
                          <span>{isSpeakingThis ? 'Hentikan' : 'Simak'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            handleSpeakMessage(openingMsg.id, openingMsg.content, true)
                          }
                          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50/80 px-3 text-xs font-bold text-amber-900 transition hover:bg-amber-100"
                        >
                          <Volume2 size={14} />
                          <span>Pelan</span>
                        </button>

                        {openingMsg.hint && !showHintByDefault && (
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedHints((prev) => ({
                                ...prev,
                                [openingMsg.id]: !prev[openingMsg.id],
                              }))
                            }
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-[#d7e7e4] bg-white px-2.5 text-xs font-bold text-[#486469] hover:bg-[#ebf7f5]"
                          >
                            <Lightbulb size={13} className="text-amber-600" />
                            <span>{hintVisible ? 'Tutup tip' : 'Tip'}</span>
                          </button>
                        )}
                      </div>

                      <span className="text-[11px] font-semibold text-[#6b878c]">
                        Ketuk kata untuk arti
                      </span>
                    </div>

                    {/* Concise, whisper-light Indonesian cue */}
                    {openingMsg.hint && hintVisible && (
                      <p className="mt-2 flex items-center gap-1.5 rounded-xl bg-[#fef9e7]/90 px-3 py-1.5 text-[11px] sm:text-xs font-semibold text-[#6a5205] leading-snug">
                        <Lightbulb size={13} className="shrink-0 text-amber-600" />
                        <span>{openingMsg.hint}</span>
                      </p>
                    )}
                  </div>
                </div>

                {/* Starter Suggestions directly visible below opening bubble */}
                {openingMsg.starterChips && openingMsg.starterChips.length > 0 && (
                  <div className="mt-2.5 sm:mt-3.5 w-full space-y-1.5 sm:space-y-2">
                    <p className="flex items-center gap-1.5 px-1 text-xs font-bold text-[#527075]">
                      <Sparkles size={13} className="text-amber-500 shrink-0" />
                      <span>Atau coba balas dengan:</span>
                    </p>
                    <div className="flex flex-wrap gap-1.5 sm:gap-2">
                      {openingMsg.starterChips.map((chip) => (
                        <button
                          key={chip}
                          type="button"
                          onClick={() => handleInsertIntoDraft(chip)}
                          className="starter-chip min-h-[36px] sm:min-h-[40px] rounded-2xl border border-[#cce3de] bg-white px-3 sm:px-3.5 py-1.5 sm:py-2 text-left text-[13px] sm:text-sm font-bold text-[#1b3d42] hover:border-teal-500 hover:bg-[#effaf8]"
                        >
                          {chip}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })()
        ) : (
          /* Active Multi-Turn Conversation Thread */
          <div className="mx-auto w-full max-w-2xl space-y-3.5">
            {session.messages.map((msg, idx) => {
              const isAssistant = msg.role === 'assistant';
              const isSpeakingThis = speakingMessageId === msg.id;
              const showHintByDefault = profile.helpLevel === 'extra';
              const hintVisible = showHintByDefault || Boolean(revealedHints[msg.id]);

              return (
                <div key={msg.id} className="space-y-2.5">
                  {/* Separate Correction Card (displayed cleanly outside the reply bubble) */}
                  {isAssistant && msg.correction && (
                    <div
                      aria-label="Koreksi kalimat singkat"
                      className="ml-0 sm:ml-11 max-w-xl rounded-2xl border border-[#f5c2b6] bg-[#fff6f3] p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#b83a26]">
                          <CheckCircle2 size={15} />
                          <span>Koreksi Ringkas</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => handleInsertIntoDraft(msg.correction!.right)}
                          className="rounded-lg bg-white border border-[#f4b6a8] px-2.5 py-1 text-[11px] font-bold text-[#9a3412] hover:bg-rose-50 min-h-[30px]"
                        >
                          Salin ke draf
                        </button>
                      </div>
                      <div className="space-y-1 text-xs sm:text-sm">
                        <p className="text-[#8a453a] line-through decoration-rose-400">
                          {msg.correction.wrong}
                        </p>
                        <p className="font-extrabold text-teal-900">
                          → {msg.correction.right}
                        </p>
                      </div>
                      <p className="text-xs font-semibold text-[#5b4743] bg-white/85 rounded-xl px-2.5 py-1.5 leading-relaxed">
                        {msg.correction.why}
                      </p>
                    </div>
                  )}

                  {/* Message Row */}
                  <div
                    className={`flex items-end gap-2.5 ${isAssistant ? 'justify-start' : 'justify-end'}`}
                  >
                    {isAssistant && (
                      <div className="hidden sm:block shrink-0 pb-1">
                        <LinoMascot
                          mood={isSpeakingThis ? 'speaking' : msg.isGuided ? 'guided' : 'idle'}
                          size={36}
                        />
                      </div>
                    )}

                    <div
                      className={`max-w-[92%] sm:max-w-[78%] rounded-2xl px-4 py-3 ${
                        isAssistant
                          ? 'rounded-bl-md border border-[#cde3de] bg-white shadow-2xs'
                          : 'rounded-br-md border border-teal-700 bg-teal-600 text-white shadow-2xs'
                      }`}
                    >
                      {isAssistant ? (
                        <>
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="text-[11px] font-extrabold text-teal-800">
                              Lino {msg.isGuided ? '· Terpandu' : ''}
                            </span>
                            {idx === 0 && (
                              <span className="text-[11px] font-semibold text-[#6c878c]">
                                Ketuk kata untuk arti
                              </span>
                            )}
                          </div>

                          <TappableEnglishText
                            text={msg.content}
                            onTapWord={(w) => openWord(w, idx)}
                          />

                          {/* Audio Playback & Hint Toggle */}
                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#ebf3f1]">
                            <button
                              type="button"
                              onClick={() => handleSpeakMessage(msg.id, msg.content, false)}
                              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full border px-2.5 text-xs font-bold transition ${
                                isSpeakingThis
                                  ? 'border-teal-500 bg-teal-50 text-teal-900'
                                  : 'border-[#d7e7e4] bg-[#f7fbfa] text-[#294c52] hover:bg-teal-50'
                              }`}
                            >
                              {isSpeakingThis ? <VolumeX size={14} /> : <Volume2 size={14} />}
                              <span>{isSpeakingThis ? 'Hentikan' : 'Simak'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleSpeakMessage(msg.id, msg.content, true)}
                              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50/70 px-2.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
                            >
                              <Volume2 size={14} />
                              <span>Pelan</span>
                            </button>

                            {msg.hint && !showHintByDefault && (
                              <button
                                type="button"
                                onClick={() =>
                                  setRevealedHints((prev) => ({
                                    ...prev,
                                    [msg.id]: !prev[msg.id],
                                  }))
                                }
                                className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-[#d7e7e4] bg-white px-2.5 text-xs font-bold text-[#486469] hover:bg-[#ebf7f5]"
                              >
                                <Lightbulb size={13} className="text-amber-600" />
                                <span>{hintVisible ? 'Tutup tip' : 'Tip'}</span>
                              </button>
                            )}
                          </div>

                          {/* Indonesian Hint */}
                          {msg.hint && hintVisible && (
                            <div className="mt-2 rounded-xl bg-[#fef9e7] px-3 py-1.5 text-xs font-semibold text-[#6a5205] flex items-start gap-1.5">
                              <Lightbulb size={13} className="shrink-0 text-amber-600 mt-0.5" />
                              <span className="leading-snug">{msg.hint}</span>
                            </div>
                          )}
                        </>
                      ) : (
                        <div>
                          <p className="text-[15px] sm:text-base font-bold leading-relaxed break-words">
                            {msg.content}
                          </p>
                          {msg.source === 'voice' && (
                            <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-teal-100">
                              <Phone size={11} /> Lewat suara
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Typing indicator while waiting for local LLM */}
            {sending && (
              <div className="flex items-center gap-2.5" aria-live="polite">
                <LinoMascot mood="thinking" size={40} />
                <div className="inline-flex items-center gap-2 rounded-2xl border border-[#cbe3de] bg-white px-4 py-3 text-sm font-bold text-[#3b5d63] shadow-2xs">
                  <Loader2 size={16} className="animate-spin text-teal-600" />
                  <span>Lino sedang menyusun balasan...</span>
                </div>
              </div>
            )}

            {/* Editable Starter Suggestion Chips */}
            {!sending &&
              latestAssistantMsg?.starterChips &&
              latestAssistantMsg.starterChips.length > 0 && (
                <div className="pt-1 space-y-1.5">
                  <p className="flex items-center gap-1.5 text-xs font-bold text-[#527075]">
                    <Sparkles size={13} className="text-amber-500" />
                    <span>Atau coba balas dengan:</span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {latestAssistantMsg.starterChips.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => handleInsertIntoDraft(chip)}
                        className="starter-chip min-h-[38px] sm:min-h-[42px] rounded-2xl border border-[#cce3de] bg-white px-3.5 py-2 text-left text-[13px] sm:text-sm font-bold text-[#1b3d42] hover:border-teal-500 hover:bg-[#effaf8]"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                </div>
              )}
          </div>
        )}

        {/* Error / TTS warning banners */}
        {(errorBanner || ttsWarning) && (
          <div
            role="alert"
            className="mx-auto mt-3 w-full max-w-2xl rounded-2xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-900 flex items-start justify-between gap-2"
          >
            <p className="leading-relaxed">{errorBanner || ttsWarning}</p>
            <button
              type="button"
              onClick={() => {
                onDismissError();
                setTtsWarning(null);
              }}
              aria-label="Tutup pemberitahuan"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg hover:bg-rose-100"
            >
              <X size={15} />
            </button>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Bottom Composer Area */}
      <div className="shrink-0 border-t border-[#dcebe8] bg-white px-3 sm:px-6 pt-2 pb-2.5 sm:pt-2.5 sm:pb-3">
        <div className="mx-auto w-full max-w-2xl">
          {showBantuSusun && (
            <BantuSusunPanel
              scenarioId={session.scenarioId}
              scenarioPrompt={scenario.apiScenario}
              history={apiHistory}
              profile={apiProfile}
              usingGuidedMode={usingGuidedMode}
              onInsertDraft={handleInsertIntoDraft}
              onHelpSuccess={onHelpUsed}
              onClose={() => setShowBantuSusun(false)}
            />
          )}

          <div className="mb-1.5 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowBantuSusun((prev) => !prev)}
              aria-expanded={showBantuSusun}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full border px-3 text-xs font-extrabold transition ${
                showBantuSusun
                  ? 'border-amber-400 bg-amber-100 text-amber-950'
                  : 'border-[#cfe3df] bg-[#f4fbf9] text-teal-900 hover:bg-teal-50'
              }`}
            >
              <Wand2 size={13} className="text-amber-700" />
              <span>Bantu Susun (ID → EN)</span>
            </button>

            <span className="text-[11px] font-semibold text-[#6c878c] hidden sm:inline">
              Campur ID & EN boleh
            </span>
          </div>

          <form onSubmit={handleSubmit} className="flex items-end gap-2">
            <label htmlFor="chat-draft-input" className="sr-only">
              Tulis pesan latihan bahasa Inggris
            </label>
            <textarea
              id="chat-draft-input"
              ref={textareaRef}
              rows={1}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSubmit();
                }
              }}
              placeholder="Tulis balasanmu di sini..."
              className="flex-1 min-h-[44px] max-h-28 resize-none rounded-2xl border-2 border-[#cde2de] bg-[#f7fbfa] px-3.5 py-2.5 text-sm sm:text-[15px] font-semibold text-[#142c30] placeholder:text-[#7a9499] focus:border-teal-500 focus:bg-white"
            />
            <button
              type="submit"
              disabled={sending || !draft.trim()}
              aria-label="Kirim pesan"
              className="btn-3d btn-teal px-3.5 sm:px-5 text-sm shrink-0"
            >
              {sending ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
              <span className="hidden sm:inline">Kirim</span>
            </button>
          </form>
        </div>
      </div>

      {/* Word Lookup Popover */}
      {activeWord && (
        <WordPopover
          word={activeWord.word}
          history={activeWord.history}
          profile={apiProfile}
          scenario={scenario.apiScenario}
          usingGuidedMode={usingGuidedMode}
          isAlreadySaved={savedWordsLower.has(activeWord.word.toLowerCase())}
          voiceSettings={voiceSettings}
          onSaveWord={onSaveWord}
          onClose={() => setActiveWord(null)}
        />
      )}
    </div>
  );
}

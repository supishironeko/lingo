import { getScenarioById } from '../data/scenarios';
import type {
  ConversationSession,
  DailyProgress,
  LingoAppState,
  ProgressState,
  ScenarioId,
  UserProfile,
  VocabItem,
  XpEvent,
} from '../types/lingo';

export const STORAGE_KEY = 'lingo_local_state_v1';
export const CORRUPT_BACKUP_KEY = 'lingo_local_state_corrupt_backup_v1';
export const LINGO_STORAGE_EVENT = 'lingo:storage-issue';

export type StorageIssueKind = 'quota' | 'corrupt' | 'write_error';

export interface StorageIssueDetail {
  kind: StorageIssueKind;
  message: string;
  timestamp: string;
  hasCorruptBackup?: boolean;
}

export interface SaveAppStateResult {
  ok: boolean;
  skipped?: boolean;
  reason?: 'corrupt_preserved' | 'quota' | 'write_error';
}

type StorageIssueListener = (issue: StorageIssueDetail | null) => void;

let lastStorageIssue: StorageIssueDetail | null = null;
let unbackedCorruptRaw: string | null = null;
const storageIssueListeners = new Set<StorageIssueListener>();
const corruptFallbackStates = new WeakSet<LingoAppState>();

function emitStorageIssue(detail: StorageIssueDetail | null): void {
  lastStorageIssue = detail;
  for (const listener of storageIssueListeners) {
    try {
      listener(detail);
    } catch {
      // ignore listener errors
    }
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try {
      window.dispatchEvent(
        new CustomEvent<StorageIssueDetail | null>(LINGO_STORAGE_EVENT, { detail }),
      );
    } catch {
      // ignore event dispatch errors in restricted environments
    }
  }
}

export function getLastStorageIssue(): StorageIssueDetail | null {
  return lastStorageIssue;
}

export function clearLastStorageIssue(): void {
  emitStorageIssue(null);
}

export function subscribeStorageIssue(listener: StorageIssueListener): () => void {
  storageIssueListeners.add(listener);
  return () => {
    storageIssueListeners.delete(listener);
  };
}

export function getCorruptStorageBackup(): string | null {
  try {
    return window.localStorage.getItem(CORRUPT_BACKUP_KEY);
  } catch {
    return null;
  }
}

export function clearCorruptStorageBackup(): void {
  unbackedCorruptRaw = null;
  try {
    window.localStorage.removeItem(CORRUPT_BACKUP_KEY);
  } catch {
    // ignore
  }
  if (lastStorageIssue?.kind === 'corrupt') {
    emitStorageIssue(null);
  }
}

function isQuotaExceededError(err: unknown): boolean {
  if (typeof DOMException !== 'undefined' && err instanceof DOMException) {
    return (
      err.name === 'QuotaExceededError' ||
      err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      err.code === 22 ||
      err.code === 1014
    );
  }
  if (err && typeof err === 'object') {
    const maybe = err as { name?: unknown; code?: unknown; message?: unknown };
    if (
      maybe.name === 'QuotaExceededError' ||
      maybe.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      maybe.code === 22 ||
      maybe.code === 1014
    ) {
      return true;
    }
    if (typeof maybe.message === 'string' && /quota/i.test(maybe.message)) {
      return true;
    }
  }
  return false;
}

export interface DailyMissionDefinition {
  id: 'send_3_messages' | 'use_help_or_word' | 'voice_or_review';
  title: string;
  description: string;
  target: number;
  xpReward: number;
}

export const DAILY_MISSIONS: DailyMissionDefinition[] = [
  {
    id: 'send_3_messages',
    title: 'Kirim 3 pesan latihan',
    description: 'Balas obrolan atau skenario dalam bahasa Inggris (campur bahasa Indonesia boleh).',
    target: 3,
    xpReward: 20,
  },
  {
    id: 'use_help_or_word',
    title: 'Gunakan Bantu Susun atau simpan kata',
    description: 'Susun ide Indonesia jadi bahasa Inggris atau ketuk kata untuk menyimpannya.',
    target: 1,
    xpReward: 15,
  },
  {
    id: 'voice_or_review',
    title: 'Latihan suara atau ulang kosakata',
    description: 'Selesaikan 1 giliran panggilan suara atau 1 kartu latihan ulang kosakata.',
    target: 1,
    xpReward: 25,
  },
];

export function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function getLocalDateKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getPreviousDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() - 1);
  return getLocalDateKey(dt);
}

export function getLast7DateKeys(todayKey = getLocalDateKey()): string[] {
  const keys: string[] = [];
  let cursor = todayKey;
  for (let i = 0; i < 7; i++) {
    keys.unshift(cursor);
    cursor = getPreviousDateKey(cursor);
  }
  return keys;
}

export function calculateStreak(activeDates: string[], todayKey = getLocalDateKey()): number {
  const set = new Set(activeDates);
  if (set.size === 0) return 0;

  let cursor = todayKey;
  if (!set.has(cursor)) {
    const yesterday = getPreviousDateKey(todayKey);
    if (!set.has(yesterday)) return 0;
    cursor = yesterday;
  }

  let streak = 0;
  while (set.has(cursor)) {
    streak += 1;
    cursor = getPreviousDateKey(cursor);
  }
  return streak;
}

export function createDefaultProfile(): UserProfile {
  return {
    name: '',
    level: 'A2',
    helpLevel: 'extra',
    goal: '',
    interests: [],
    onboardingDismissed: false,
  };
}

export function createDefaultProgress(): ProgressState {
  return {
    totalXp: 0,
    xpEvents: [],
    activeDates: [],
    daily: {},
    totalMessagesSent: 0,
    totalVoiceTurns: 0,
    totalReviewsCompleted: 0,
    totalHelpUsed: 0,
  };
}

export function createFreshSession(
  scenarioId: ScenarioId = 'bebas',
  modeUsed: 'ai' | 'guided' = 'ai',
  userName?: string,
): ConversationSession {
  const scenario = getScenarioById(scenarioId);
  const now = new Date().toISOString();
  const firstStep = scenario.guidedSteps[0];

  const greetingName = userName?.trim() ? `, ${userName.trim()}` : '';
  const openingText =
    scenarioId === 'bebas' && greetingName
      ? `Hi${greetingName}! I am Lino. Glad to practice with you today! How is your day going so far?`
      : modeUsed === 'guided' && firstStep
        ? firstStep.prompt
        : scenario.openingReply;

  const openingHint =
    modeUsed === 'guided' && firstStep
      ? `${firstStep.indonesianCue} ${firstStep.tip}`
      : scenario.openingHint;

  const starterChips =
    modeUsed === 'guided' && firstStep ? firstStep.templates : scenario.starters;

  return {
    id: createId('ses'),
    scenarioId,
    title: scenario.title,
    createdAt: now,
    updatedAt: now,
    modeUsed,
    guidedStepIndex: 0,
    correctionsCount: 0,
    messages: [
      {
        id: createId('msg'),
        role: 'assistant',
        content: openingText,
        timestamp: now,
        hint: openingHint,
        isGuided: modeUsed === 'guided',
        starterChips,
      },
    ],
  };
}

export function createDefaultAppState(): LingoAppState {
  const initialSession = createFreshSession('bebas', 'ai');
  return {
    version: 1,
    profile: createDefaultProfile(),
    sessions: [initialSession],
    activeSessionId: initialSession.id,
    vocab: [],
    progress: createDefaultProgress(),
    voiceSettings: {
      rate: 0.92,
      voiceURI: '',
      autoSpeakInVoiceCall: true,
      preferredCallMode: 'manual',
    },
    forceGuidedMode: false,
  };
}

const VALID_XP_CATEGORIES: ReadonlySet<XpEvent['category']> = new Set([
  'chat',
  'help',
  'word',
  'review',
  'voice',
  'mission',
]);

function sumXpEvents(xpEvents: readonly XpEvent[]): number {
  let total = 0;
  for (const evt of xpEvents) {
    if (typeof evt.amount === 'number' && Number.isFinite(evt.amount) && evt.amount > 0) {
      total += evt.amount;
    }
  }
  return total;
}

function toNonNegativeInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.floor(value);
}

function normalizeXpEvents(rawEvents: unknown): XpEvent[] {
  if (!Array.isArray(rawEvents)) return [];
  const seenIds = new Set<string>();
  const normalized: XpEvent[] = [];

  for (const item of rawEvents) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Partial<XpEvent>;
    if (typeof candidate.eventId !== 'string' || candidate.eventId.trim().length === 0) {
      continue;
    }
    if (seenIds.has(candidate.eventId)) continue;
    if (
      typeof candidate.amount !== 'number' ||
      !Number.isFinite(candidate.amount) ||
      candidate.amount <= 0
    ) {
      continue;
    }

    const timestamp =
      typeof candidate.timestamp === 'string' && candidate.timestamp.trim().length > 0
        ? candidate.timestamp
        : new Date(0).toISOString();
    const dateKey =
      typeof candidate.dateKey === 'string' && candidate.dateKey.trim().length > 0
        ? candidate.dateKey
        : timestamp.slice(0, 10) || getLocalDateKey();
    const category: XpEvent['category'] =
      typeof candidate.category === 'string' &&
      VALID_XP_CATEGORIES.has(candidate.category as XpEvent['category'])
        ? (candidate.category as XpEvent['category'])
        : 'chat';

    seenIds.add(candidate.eventId);
    normalized.push({
      eventId: candidate.eventId,
      amount: candidate.amount,
      label: typeof candidate.label === 'string' ? candidate.label : '',
      category,
      timestamp,
      dateKey,
    });
  }

  return normalized;
}

function normalizeDailyMap(
  rawDaily: unknown,
  xpEvents: readonly XpEvent[],
): Record<string, DailyProgress> {
  const normalized: Record<string, DailyProgress> = {};

  if (rawDaily && typeof rawDaily === 'object' && !Array.isArray(rawDaily)) {
    for (const [key, value] of Object.entries(rawDaily as Record<string, unknown>)) {
      if (!key || !value || typeof value !== 'object') continue;
      const entry = value as Partial<DailyProgress>;
      const dateKey =
        typeof entry.dateKey === 'string' && entry.dateKey.trim().length > 0 ? entry.dateKey : key;
      const claimed = Array.isArray(entry.missionsClaimed)
        ? Array.from(
            new Set(
              entry.missionsClaimed.filter(
                (id): id is string => typeof id === 'string' && id.trim().length > 0,
              ),
            ),
          )
        : [];

      normalized[key] = {
        dateKey,
        messagesSent: toNonNegativeInt(entry.messagesSent),
        helpOrWordUsed: toNonNegativeInt(entry.helpOrWordUsed),
        voiceOrReviewCompleted: toNonNegativeInt(entry.voiceOrReviewCompleted),
        missionsClaimed: claimed,
      };
    }
  }

  // Ensure mission events already present in xpEvents are reflected in daily.missionsClaimed
  for (const evt of xpEvents) {
    if (!evt.eventId.startsWith('mission:')) continue;
    const parts = evt.eventId.split(':');
    if (parts.length !== 3) continue;
    const [, dateKey, missionId] = parts;
    if (!dateKey || !missionId) continue;
    const existing = normalized[dateKey];
    if (existing && !existing.missionsClaimed.includes(missionId)) {
      normalized[dateKey] = {
        ...existing,
        missionsClaimed: [...existing.missionsClaimed, missionId],
      };
    }
  }

  return normalized;
}

function normalizeProgressState(rawProgress: Partial<ProgressState> | undefined): ProgressState {
  const fallback = createDefaultProgress();
  if (!rawProgress || typeof rawProgress !== 'object') {
    return fallback;
  }

  const xpEvents = normalizeXpEvents(rawProgress.xpEvents);
  const totalXp = sumXpEvents(xpEvents);

  const dateSet = new Set<string>();
  if (Array.isArray(rawProgress.activeDates)) {
    for (const d of rawProgress.activeDates) {
      if (typeof d === 'string' && d.trim().length > 0) {
        dateSet.add(d);
      }
    }
  }
  for (const evt of xpEvents) {
    if (evt.dateKey) {
      dateSet.add(evt.dateKey);
    }
  }

  return {
    totalXp,
    xpEvents,
    activeDates: Array.from(dateSet).sort(),
    daily: normalizeDailyMap(rawProgress.daily, xpEvents),
    totalMessagesSent: toNonNegativeInt(rawProgress.totalMessagesSent),
    totalVoiceTurns: toNonNegativeInt(rawProgress.totalVoiceTurns),
    totalReviewsCompleted: toNonNegativeInt(rawProgress.totalReviewsCompleted),
    totalHelpUsed: toNonNegativeInt(rawProgress.totalHelpUsed),
  };
}

function handleCorruptRawStorage(raw: string): LingoAppState {
  let backupSaved = false;
  try {
    window.localStorage.setItem(CORRUPT_BACKUP_KEY, raw);
    backupSaved = true;
    unbackedCorruptRaw = null;
  } catch {
    backupSaved = false;
    unbackedCorruptRaw = raw;
  }

  const fallback = createDefaultAppState();
  corruptFallbackStates.add(fallback);

  emitStorageIssue({
    kind: 'corrupt',
    message: backupSaved
      ? 'Data lokal sebelumnya terdeteksi rusak. Data mentah tidak ditimpa dan telah dicadangkan terpisah (bisa diunduh di Pengaturan, dan akan ikut terhapus saat Hapus Semua Data).'
      : 'Data lokal sebelumnya terdeteksi rusak, tetapi cadangan terpisah gagal ditulis karena ruang penyimpanan penuh. Data asli dibiarkan tidak tertimpa.',
    timestamp: new Date().toISOString(),
    hasCorruptBackup: backupSaved,
  });

  return fallback;
}

export function loadAppState(): LingoAppState {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return createDefaultAppState();
  }

  if (!raw) return createDefaultAppState();

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return handleCorruptRawStorage(raw);
    }

    const candidate = parsed as Partial<LingoAppState>;
    const fallback = createDefaultAppState();

    const sessions =
      Array.isArray(candidate.sessions) && candidate.sessions.length > 0
        ? candidate.sessions
        : fallback.sessions;

    const activeSessionId =
      typeof candidate.activeSessionId === 'string' &&
      sessions.some((s) => s.id === candidate.activeSessionId)
        ? candidate.activeSessionId
        : sessions[0].id;

    return {
      version: 1,
      profile: {
        ...fallback.profile,
        ...(candidate.profile ?? {}),
        interests: Array.isArray(candidate.profile?.interests) ? candidate.profile.interests : [],
      },
      sessions,
      activeSessionId,
      vocab: Array.isArray(candidate.vocab) ? candidate.vocab : [],
      progress: normalizeProgressState(candidate.progress),
      voiceSettings: {
        ...fallback.voiceSettings,
        ...(candidate.voiceSettings ?? {}),
      },
      forceGuidedMode: Boolean(candidate.forceGuidedMode),
    };
  } catch {
    return handleCorruptRawStorage(raw);
  }
}

export function saveAppState(state: LingoAppState): SaveAppStateResult {
  // Never blindly overwrite corrupted storage with the immediate fallback default state
  if (corruptFallbackStates.has(state)) {
    return { ok: false, skipped: true, reason: 'corrupt_preserved' };
  }

  // If an earlier corrupt raw string could not be backed up yet, try backing it up first before overwriting
  if (unbackedCorruptRaw !== null) {
    try {
      window.localStorage.setItem(CORRUPT_BACKUP_KEY, unbackedCorruptRaw);
      unbackedCorruptRaw = null;
    } catch (err) {
      const quota = isQuotaExceededError(err);
      emitStorageIssue({
        kind: quota ? 'quota' : 'write_error',
        message: quota
          ? 'Penyimpanan browser penuh sehingga cadangan data rusak dan perubahan terbaru tidak dapat disimpan. Ekspor data JSON lalu bersihkan sebagian data di Pengaturan.'
          : 'Gagal mencadangkan data lama sebelum menyimpan perubahan terbaru.',
        timestamp: new Date().toISOString(),
        hasCorruptBackup: false,
      });
      return { ok: false, reason: quota ? 'quota' : 'write_error' };
    }
  }

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    if (lastStorageIssue?.kind === 'quota' || lastStorageIssue?.kind === 'write_error') {
      emitStorageIssue(null);
    }
    return { ok: true };
  } catch (err) {
    const quota = isQuotaExceededError(err);
    emitStorageIssue({
      kind: quota ? 'quota' : 'write_error',
      message: quota
        ? 'Penyimpanan browser penuh (kuota localStorage terlampaui). Perubahan terbaru sementara hanya tersimpan di memori—ekspor data JSON lalu hapus sebagian riwayat di Pengaturan.'
        : 'Gagal menyimpan data ke penyimpanan lokal browser. Perubahan terbaru sementara hanya tersimpan di memori.',
      timestamp: new Date().toISOString(),
    });
    return { ok: false, reason: quota ? 'quota' : 'write_error' };
  }
}

export function clearAllLingoData(): LingoAppState {
  unbackedCorruptRaw = null;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem(CORRUPT_BACKUP_KEY);
  } catch {
    // ignore
  }
  clearLastStorageIssue();
  return createDefaultAppState();
}

export function getOrCreateDailyProgress(
  progress: ProgressState,
  dateKey = getLocalDateKey(),
): DailyProgress {
  return (
    progress.daily[dateKey] ?? {
      dateKey,
      messagesSent: 0,
      helpOrWordUsed: 0,
      voiceOrReviewCompleted: 0,
      missionsClaimed: [],
    }
  );
}

/**
 * Idempotent XP awarder: guarantees an eventId is recorded at most once.
 */
export function awardXpOnce(
  progress: ProgressState,
  params: {
    eventId: string;
    amount: number;
    label: string;
    category: XpEvent['category'];
    dateKey?: string;
  },
): { progress: ProgressState; awarded: boolean } {
  if (
    !params.eventId ||
    typeof params.amount !== 'number' ||
    !Number.isFinite(params.amount) ||
    params.amount <= 0
  ) {
    return { progress, awarded: false };
  }
  if (progress.xpEvents.some((evt) => evt.eventId === params.eventId)) {
    return { progress, awarded: false };
  }

  const dateKey = params.dateKey ?? getLocalDateKey();
  const nextEvent: XpEvent = {
    eventId: params.eventId,
    amount: params.amount,
    label: params.label,
    category: params.category,
    timestamp: new Date().toISOString(),
    dateKey,
  };

  const activeDates = progress.activeDates.includes(dateKey)
    ? progress.activeDates
    : [...progress.activeDates, dateKey].sort();

  const nextXpEvents = [nextEvent, ...progress.xpEvents];

  return {
    awarded: true,
    progress: {
      ...progress,
      totalXp: sumXpEvents(nextXpEvents),
      xpEvents: nextXpEvents,
      activeDates,
    },
  };
}

/**
 * Records a real user learning action, updates daily mission counters,
 * awards base XP once per eventId, and auto-awards completed daily missions once per day.
 */
export function recordLearningEvent(
  progress: ProgressState,
  event: {
    eventId: string;
    kind: 'chat_message' | 'voice_turn' | 'help_used' | 'word_saved' | 'vocab_review';
    xpAmount: number;
    label: string;
    dateKey?: string;
  },
): { progress: ProgressState; xpGained: number; completedMissionTitles: string[] } {
  const dateKey = event.dateKey ?? getLocalDateKey();
  if (!event.eventId || progress.xpEvents.some((e) => e.eventId === event.eventId)) {
    return { progress, xpGained: 0, completedMissionTitles: [] };
  }

  const categoryMap: Record<typeof event.kind, XpEvent['category']> = {
    chat_message: 'chat',
    voice_turn: 'voice',
    help_used: 'help',
    word_saved: 'word',
    vocab_review: 'review',
  };

  let next = progress;
  let xpGained = 0;

  const baseResult = awardXpOnce(next, {
    eventId: event.eventId,
    amount: event.xpAmount,
    label: event.label,
    category: categoryMap[event.kind],
    dateKey,
  });

  if (baseResult.awarded) {
    next = baseResult.progress;
    xpGained += event.xpAmount;
  }

  const prevDaily = getOrCreateDailyProgress(next, dateKey);
  const nextDaily: DailyProgress = {
    ...prevDaily,
    messagesSent:
      prevDaily.messagesSent +
      (event.kind === 'chat_message' || event.kind === 'voice_turn' ? 1 : 0),
    helpOrWordUsed:
      prevDaily.helpOrWordUsed +
      (event.kind === 'help_used' || event.kind === 'word_saved' ? 1 : 0),
    voiceOrReviewCompleted:
      prevDaily.voiceOrReviewCompleted +
      (event.kind === 'voice_turn' || event.kind === 'vocab_review' ? 1 : 0),
  };

  next = {
    ...next,
    totalMessagesSent:
      next.totalMessagesSent +
      (event.kind === 'chat_message' || event.kind === 'voice_turn' ? 1 : 0),
    totalVoiceTurns: next.totalVoiceTurns + (event.kind === 'voice_turn' ? 1 : 0),
    totalReviewsCompleted:
      next.totalReviewsCompleted + (event.kind === 'vocab_review' ? 1 : 0),
    totalHelpUsed: next.totalHelpUsed + (event.kind === 'help_used' ? 1 : 0),
    daily: {
      ...next.daily,
      [dateKey]: nextDaily,
    },
  };

  // Check daily missions and award idempotently
  const completedMissionTitles: string[] = [];
  const missionCounts: Record<DailyMissionDefinition['id'], number> = {
    send_3_messages: nextDaily.messagesSent,
    use_help_or_word: nextDaily.helpOrWordUsed,
    voice_or_review: nextDaily.voiceOrReviewCompleted,
  };

  let updatedDaily = nextDaily;
  for (const mission of DAILY_MISSIONS) {
    if (
      missionCounts[mission.id] >= mission.target &&
      !updatedDaily.missionsClaimed.includes(mission.id)
    ) {
      const missionEventId = `mission:${dateKey}:${mission.id}`;
      const missionRes = awardXpOnce(next, {
        eventId: missionEventId,
        amount: mission.xpReward,
        label: `Misi selesai: ${mission.title}`,
        category: 'mission',
        dateKey,
      });
      if (missionRes.awarded) {
        next = missionRes.progress;
        xpGained += mission.xpReward;
        completedMissionTitles.push(mission.title);
      }
      updatedDaily = {
        ...updatedDaily,
        missionsClaimed: [...updatedDaily.missionsClaimed, mission.id],
      };
      next = {
        ...next,
        daily: {
          ...next.daily,
          [dateKey]: updatedDaily,
        },
      };
    }
  }

  return { progress: next, xpGained, completedMissionTitles };
}

export function upsertVocabItem(
  vocab: VocabItem[],
  entry: { word: string; meaning: string; example: string; sourceScenarioId?: ScenarioId },
): { vocab: VocabItem[]; item: VocabItem; isNew: boolean } {
  const normalized = entry.word.trim().toLowerCase();
  const existing = vocab.find((v) => v.word.toLowerCase() === normalized);
  if (existing) {
    const updated: VocabItem = {
      ...existing,
      meaning: entry.meaning.trim() || existing.meaning,
      example: entry.example.trim() || existing.example,
    };
    return {
      vocab: vocab.map((v) => (v.id === existing.id ? updated : v)),
      item: updated,
      isNew: false,
    };
  }

  const newItem: VocabItem = {
    id: createId('voc'),
    word: entry.word.trim(),
    meaning: entry.meaning.trim(),
    example: entry.example.trim(),
    savedAt: new Date().toISOString(),
    reviewCount: 0,
    correctCount: 0,
    mastery: 'new',
    sourceScenarioId: entry.sourceScenarioId,
  };

  return {
    vocab: [newItem, ...vocab],
    item: newItem,
    isNew: true,
  };
}

export function updateVocabReviewResult(
  vocab: VocabItem[],
  itemId: string,
  remembered: boolean,
): VocabItem[] {
  const now = new Date().toISOString();
  return vocab.map((item) => {
    if (item.id !== itemId) return item;
    const reviewCount = item.reviewCount + 1;
    const correctCount = item.correctCount + (remembered ? 1 : 0);
    const mastery =
      remembered && correctCount >= 2 ? 'mastered' : reviewCount >= 1 ? 'learning' : 'new';
    return {
      ...item,
      reviewCount,
      correctCount,
      lastReviewedAt: now,
      mastery,
    };
  });
}

export function buildExportPayload(state: LingoAppState): string {
  const payload = {
    exportedAt: new Date().toISOString(),
    app: 'LINGO',
    version: state.version,
    note: 'Data belajar lokal perangkat ini. Audio suara tidak pernah disimpan.',
    data: {
      profile: state.profile,
      sessions: state.sessions,
      vocab: state.vocab,
      progress: state.progress,
      voiceSettings: state.voiceSettings,
    },
  };
  return JSON.stringify(payload, null, 2);
}

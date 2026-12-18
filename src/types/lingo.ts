export type EngineComponentState = 'ready' | 'missing' | 'loading' | 'error';

export interface EngineStatus {
  llm: EngineComponentState;
  stt: EngineComponentState;
  model: string;
  detail?: string;
  reachable: boolean;
  checkedAt: string;
}

export type CefrLevel = 'A1' | 'A2' | 'B1';
export type HelpLevel = 'extra' | 'medium' | 'minimal';

export interface UserProfile {
  name: string;
  level: CefrLevel;
  helpLevel: HelpLevel;
  goal: string;
  interests: string[];
  onboardingDismissed: boolean;
}

export interface ApiProfilePayload {
  name?: string;
  level?: string;
  interests?: string[];
  goal?: string;
}

export interface CorrectionItem {
  wrong: string;
  right: string;
  why: string;
}

export interface ChatTurnApi {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatRequestPayload {
  mode: 'chat' | 'help' | 'word';
  text: string;
  history: ChatTurnApi[];
  profile: ApiProfilePayload;
  scenario: string;
}

export interface ChatModeResponse {
  reply: string;
  hint?: string;
  correction?: CorrectionItem | null;
}

export interface HelpModeResponse {
  options: [string, string];
  pattern: string;
  isGuided?: boolean;
  note?: string;
}

export interface WordModeResponse {
  word: string;
  meaning: string;
  example: string;
  isGuided?: boolean;
  foundInLocalDict?: boolean;
}

export interface SttResponse {
  text: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  hint?: string;
  correction?: CorrectionItem | null;
  isGuided?: boolean;
  starterChips?: string[];
  source?: 'text' | 'voice';
}

export type ScenarioId =
  | 'bebas'
  | 'kafe'
  | 'wawancara'
  | 'bandara'
  | 'dokter'
  | 'perkenalan'
  | 'telepon'
  | 'berbelanja'
  | 'kantor';

export interface GuidedStep {
  prompt: string;
  indonesianCue: string;
  templates: string[];
  keyWords: string[];
  tip: string;
}

export interface ScenarioDefinition {
  id: ScenarioId;
  title: string;
  shortTitle: string;
  subtitle: string;
  difficulty: CefrLevel;
  goal: string;
  /** Passed to backend API as `scenario` (empty string for free chat). */
  apiScenario: string;
  openingReply: string;
  openingHint: string;
  starters: string[];
  accent: 'teal' | 'amber' | 'coral' | 'sky' | 'emerald' | 'violet';
  iconName:
    | 'MessageCircle'
    | 'Coffee'
    | 'Briefcase'
    | 'Plane'
    | 'Stethoscope'
    | 'HandHeart'
    | 'PhoneCall'
    | 'ShoppingBag'
    | 'Building2';
  guidedSteps: GuidedStep[];
}

export interface ConversationSession {
  id: string;
  scenarioId: ScenarioId;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
  modeUsed: 'ai' | 'guided';
  guidedStepIndex: number;
  correctionsCount: number;
}

export type MasteryStatus = 'new' | 'learning' | 'mastered';

export interface VocabItem {
  id: string;
  word: string;
  meaning: string;
  example: string;
  savedAt: string;
  reviewCount: number;
  correctCount: number;
  lastReviewedAt?: string;
  mastery: MasteryStatus;
  sourceScenarioId?: ScenarioId;
}

export interface XpEvent {
  eventId: string;
  amount: number;
  label: string;
  category: 'chat' | 'help' | 'word' | 'review' | 'voice' | 'mission';
  timestamp: string;
  dateKey: string;
}

export interface DailyProgress {
  dateKey: string; // YYYY-MM-DD local date
  messagesSent: number;
  helpOrWordUsed: number;
  voiceOrReviewCompleted: number;
  missionsClaimed: string[];
}

export interface ProgressState {
  totalXp: number;
  xpEvents: XpEvent[];
  activeDates: string[]; // unique YYYY-MM-DD dates with real activity
  daily: Record<string, DailyProgress>;
  totalMessagesSent: number;
  totalVoiceTurns: number;
  totalReviewsCompleted: number;
  totalHelpUsed: number;
}

export interface VoiceSettings {
  rate: number; // 0.7 | 0.85 | 1.0 | 1.15
  voiceURI: string;
  autoSpeakInVoiceCall: boolean;
  preferredCallMode: 'manual' | 'handsfree';
}

export interface LingoAppState {
  version: 1;
  profile: UserProfile;
  sessions: ConversationSession[];
  activeSessionId: string;
  vocab: VocabItem[];
  progress: ProgressState;
  voiceSettings: VoiceSettings;
  forceGuidedMode: boolean;
}

export type NavTab = 'chat' | 'scenarios' | 'history' | 'vocab' | 'progress' | 'settings';

export type LinoMood =
  | 'idle'
  | 'happy'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'celebrating'
  | 'guided';

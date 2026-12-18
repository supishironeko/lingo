import {
  ArrowRight,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  Flame,
  MessageSquare,
  Phone,
  Sparkles,
  Target,
} from 'lucide-react';
import {
  calculateStreak,
  DAILY_MISSIONS,
  getLast7DateKeys,
  getLocalDateKey,
  getOrCreateDailyProgress,
} from '../services/storage';
import { LinoMascot } from './LinoMascot';
import type { ConversationSession, ProgressState, VocabItem } from '../types/lingo';

interface ProgressViewProps {
  progress: ProgressState;
  sessions: ConversationSession[];
  vocab: VocabItem[];
  onGoToChat: () => void;
  onGoToScenarios: () => void;
  onGoToVocab: () => void;
}

const DAY_LABELS_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

function getShortDayLabel(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return DAY_LABELS_ID[dt.getDay()] ?? '';
}

export function ProgressView({
  progress,
  sessions,
  vocab,
  onGoToChat,
  onGoToScenarios,
  onGoToVocab,
}: ProgressViewProps) {
  const todayKey = getLocalDateKey();
  const today = getOrCreateDailyProgress(progress, todayKey);
  const streak = calculateStreak(progress.activeDates, todayKey);
  const last7 = getLast7DateKeys(todayKey);
  const activeSet = new Set(progress.activeDates);

  const realSessionsCount = sessions.filter((s) =>
    s.messages.some((m) => m.role === 'user'),
  ).length;
  const unmasteredVocab = vocab.filter((v) => v.mastery !== 'mastered').length;

  const missionProgressMap = {
    send_3_messages: today.messagesSent,
    use_help_or_word: today.helpOrWordUsed,
    voice_or_review: today.voiceOrReviewCompleted,
  };

  // Honest rule-based recommendation derived strictly from real user state
  const recommendation = (() => {
    if (progress.totalMessagesSent === 0) {
      return {
        title: 'Mulai obrolan pertamamu bareng Lino',
        body: 'Kirim 1 pesan singkat dalam bahasa Inggris (campur bahasa Indonesia boleh) untuk mulai mencatat streak hari ini.',
        cta: 'Mulai Chat Sekarang',
        action: onGoToChat,
      };
    }
    if (unmasteredVocab >= 2) {
      return {
        title: `Ada ${unmasteredVocab} kosakata siap diulang`,
        body: 'Mengulang kata yang baru disimpan membantu mengingatnya saat kamu butuh di percakapan nyata.',
        cta: 'Latihan Ulang Kosakata',
        action: onGoToVocab,
      };
    }
    if (realSessionsCount < 2) {
      return {
        title: 'Coba skenario situasi nyata',
        body: 'Latihan memesan di kafe, bandara, atau kantor melatih pola kalimat yang paling sering dipakai.',
        cta: 'Pilih Skenario',
        action: onGoToScenarios,
      };
    }
    return {
      title: 'Pertahankan ritme latihan singkat hari ini',
      body: 'Cukup 3–5 giliran percakapan atau satu panggilan suara singkat agar pola kalimat makin menempel.',
      cta: 'Lanjut Ngobrol',
      action: onGoToChat,
    };
  })();

  return (
    <div className="h-full overflow-y-auto px-3.5 sm:px-6 py-5 space-y-5">
      {/* Header Banner */}
      <div className="card-lingo bg-gradient-to-br from-[#effaf8] via-white to-[#fffdf3] p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <LinoMascot mood={streak > 0 ? 'celebrating' : 'happy'} size={76} />
          <div>
            <h1 className="font-display text-2xl font-bold text-[#142c30]">
              Progres Latihanmu
            </h1>
            <p className="text-xs sm:text-sm font-semibold text-[#486469] mt-0.5">
              Semua angka di bawah berasal dari aktivitas nyata di perangkat ini — tanpa skor buatan.
            </p>
          </div>
        </div>
      </div>

      {/* Core Metric Tiles */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="card-lingo p-3.5">
          <div className="flex items-center gap-2 text-amber-600">
            <Sparkles size={18} />
            <span className="text-xs font-extrabold uppercase tracking-wide text-[#5b767b]">
              Total XP
            </span>
          </div>
          <p className="font-display text-2xl font-bold text-[#142c30] mt-1.5">
            {progress.totalXp}
          </p>
        </div>

        <div className="card-lingo p-3.5">
          <div className="flex items-center gap-2 text-rose-500">
            <Flame size={18} />
            <span className="text-xs font-extrabold uppercase tracking-wide text-[#5b767b]">
              Streak
            </span>
          </div>
          <p className="font-display text-2xl font-bold text-[#142c30] mt-1.5">
            {streak} <span className="text-sm font-bold text-[#5b767b]">hari</span>
          </p>
        </div>

        <div className="card-lingo p-3.5">
          <div className="flex items-center gap-2 text-teal-600">
            <MessageSquare size={18} />
            <span className="text-xs font-extrabold uppercase tracking-wide text-[#5b767b]">
              Pesan
            </span>
          </div>
          <p className="font-display text-2xl font-bold text-[#142c30] mt-1.5">
            {progress.totalMessagesSent}
          </p>
        </div>

        <div className="card-lingo p-3.5">
          <div className="flex items-center gap-2 text-sky-600">
            <BookOpen size={18} />
            <span className="text-xs font-extrabold uppercase tracking-wide text-[#5b767b]">
              Kosakata
            </span>
          </div>
          <p className="font-display text-2xl font-bold text-[#142c30] mt-1.5">
            {vocab.length}
          </p>
        </div>
      </div>

      {/* 7-Day Streak Calendar */}
      <section className="card-lingo p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-[#142c30] flex items-center gap-2">
            <Calendar size={18} className="text-teal-700" />
            <span>Aktivitas 7 Hari Terakhir</span>
          </h2>
          <span className="text-xs font-bold text-[#5b767b]">
            {realSessionsCount} sesi aktif · {progress.totalVoiceTurns} giliran suara
          </span>
        </div>

        <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
          {last7.map((key) => {
            const active = activeSet.has(key);
            const isToday = key === todayKey;
            return (
              <div
                key={key}
                className={`flex flex-col items-center justify-center rounded-2xl border-2 py-2.5 px-1 ${
                  active
                    ? 'border-teal-500 bg-teal-50 text-teal-900'
                    : isToday
                      ? 'border-amber-300 bg-amber-50/60 text-[#486469]'
                      : 'border-[#e2efec] bg-[#f8fbfa] text-[#7a9499]'
                }`}
              >
                <span className="text-[11px] font-extrabold">{getShortDayLabel(key)}</span>
                <div
                  className={`mt-1.5 flex h-7 w-7 items-center justify-center rounded-full ${
                    active ? 'bg-teal-600 text-white' : 'bg-[#e3efec] text-[#7a9499]'
                  }`}
                >
                  {active ? <Flame size={14} /> : <span className="text-[10px] font-bold">{key.slice(-2)}</span>}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Daily Missions */}
      <section className="card-lingo p-4 space-y-3">
        <h2 className="font-display text-base font-bold text-[#142c30] flex items-center gap-2">
          <Target size={18} className="text-amber-600" />
          <span>Misi Harian ({todayKey})</span>
        </h2>

        <div className="space-y-3">
          {DAILY_MISSIONS.map((mission) => {
            const current = Math.min(mission.target, missionProgressMap[mission.id]);
            const pct = Math.round((current / mission.target) * 100);
            const done = today.missionsClaimed.includes(mission.id) || current >= mission.target;

            return (
              <div
                key={mission.id}
                className={`rounded-2xl border-2 p-3.5 ${
                  done ? 'border-emerald-300 bg-emerald-50/70' : 'border-[#ddece9] bg-[#f9fcfb]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-extrabold text-[#142c30] flex items-center gap-1.5">
                      {done && <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />}
                      <span>{mission.title}</span>
                    </p>
                    <p className="text-xs font-semibold text-[#5b767b] mt-0.5">
                      {mission.description}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-extrabold text-amber-900">
                    +{mission.xpReward} XP
                  </span>
                </div>

                <div className="mt-2.5 flex items-center gap-2.5">
                  <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[#dfece9]">
                    <div
                      className={`h-full rounded-full transition-[width] duration-300 ${
                        done ? 'bg-emerald-500' : 'bg-teal-500'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="text-xs font-extrabold text-[#365a60]">
                    {current}/{mission.target}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Honest Recommendation */}
      <section className="card-lingo border-teal-300 bg-[#effaf8] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <p className="text-[11px] font-extrabold uppercase tracking-wide text-teal-800">
            Rekomendasi Langkah Berikutnya
          </p>
          <h3 className="font-display text-base font-bold text-[#142c30]">
            {recommendation.title}
          </h3>
          <p className="text-xs sm:text-sm font-semibold text-[#3f5f64]">
            {recommendation.body}
          </p>
        </div>
        <button
          type="button"
          onClick={recommendation.action}
          className="btn-3d btn-teal px-4 text-sm shrink-0"
        >
          <span>{recommendation.cta}</span>
          <ArrowRight size={16} />
        </button>
      </section>

      {/* Checkable XP Activity Ledger */}
      <section className="card-lingo p-4 space-y-3 mb-6">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-[#142c30] flex items-center gap-2">
            <Award size={18} className="text-teal-700" />
            <span>Catatan XP (Bisa Dicek)</span>
          </h2>
          <span className="text-xs font-bold text-[#6c878c]">
            {progress.xpEvents.length} peristiwa tercatat
          </span>
        </div>

        {progress.xpEvents.length === 0 ? (
          <p className="text-xs sm:text-sm font-semibold text-[#5b767b] bg-[#f5f9f8] rounded-xl p-3.5">
            Belum ada catatan XP. Setiap pesan latihan, Bantu Susun, simpan kata, latihan ulang, dan misi harian akan tercatat di sini tepat satu kali per peristiwa.
          </p>
        ) : (
          <ul className="divide-y divide-[#e8f2f0]">
            {progress.xpEvents.slice(0, 20).map((evt) => (
              <li key={evt.eventId} className="flex items-center justify-between gap-3 py-2.5 text-xs sm:text-sm">
                <div className="min-w-0 flex items-center gap-2">
                  {evt.category === 'voice' ? (
                    <Phone size={14} className="text-teal-700 shrink-0" />
                  ) : (
                    <Sparkles size={14} className="text-amber-600 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="font-bold text-[#142c30] truncate">{evt.label}</p>
                    <p className="text-[11px] font-semibold text-[#6c878c]">{evt.dateKey}</p>
                  </div>
                </div>
                <span className="shrink-0 rounded-full bg-teal-50 border border-teal-200 px-2.5 py-0.5 text-xs font-extrabold text-teal-900">
                  +{evt.amount} XP
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

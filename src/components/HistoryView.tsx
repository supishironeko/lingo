import { Clock, MessageSquare, PlusCircle, Trash2 } from 'lucide-react';
import { getScenarioById } from '../data/scenarios';
import { getScenarioAccentClasses, ScenarioIcon } from './ScenarioIcon';
import type { ConversationSession } from '../types/lingo';

interface HistoryViewProps {
  sessions: ConversationSession[];
  activeSessionId: string;
  onSelectSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => void;
  onNewChat: () => void;
}

function formatDateTimeId(iso: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function HistoryView({
  sessions,
  activeSessionId,
  onSelectSession,
  onDeleteSession,
  onNewChat,
}: HistoryViewProps) {
  const sorted = [...sessions].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );

  return (
    <div className="h-full overflow-y-auto px-3.5 sm:px-6 py-5 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#142c30]">
            Riwayat Percakapan
          </h1>
          <p className="text-sm font-semibold text-[#486469] mt-1">
            Lanjutkan percakapan sebelumnya dengan konteks utuh, atau mulai sesi baru yang bersih.
          </p>
        </div>

        <button
          type="button"
          onClick={onNewChat}
          className="btn-3d btn-teal px-4 text-sm shrink-0"
        >
          <PlusCircle size={17} />
          <span>Obrolan Baru</span>
        </button>
      </div>

      <div className="space-y-3 pb-6">
        {sorted.map((session) => {
          const scenario = getScenarioById(session.scenarioId);
          const accent = getScenarioAccentClasses(scenario.accent);
          const isActive = session.id === activeSessionId;
          const userTurns = session.messages.filter((m) => m.role === 'user').length;
          const lastMsg = session.messages[session.messages.length - 1];

          return (
            <article
              key={session.id}
              className={`card-lingo p-4 transition ${
                isActive ? 'border-teal-500 bg-[#f4fbf9]' : ''
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <span
                    className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border-2 ${accent.bg} ${accent.text} ${accent.border}`}
                  >
                    <ScenarioIcon name={scenario.iconName} size={20} />
                  </span>
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="font-display text-base font-bold text-[#142c30] truncate">
                        {session.title}
                      </h2>
                      {isActive && (
                        <span className="rounded-full bg-teal-600 px-2 py-0.5 text-[11px] font-extrabold text-white">
                          Aktif
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                          session.modeUsed === 'guided'
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-emerald-100 text-emerald-900'
                        }`}
                      >
                        {session.modeUsed === 'guided' ? 'Terpandu' : 'AI Lokal'}
                      </span>
                    </div>

                    <p className="text-xs sm:text-sm font-semibold text-[#486469] line-clamp-2">
                      {lastMsg?.content || 'Belum ada pesan.'}
                    </p>

                    <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold text-[#6c878c]">
                      <span className="inline-flex items-center gap-1">
                        <MessageSquare size={12} />
                        {userTurns} balasan kamu
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock size={12} />
                        {formatDateTimeId(session.updatedAt)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSelectSession(session.id)}
                    className="btn-3d btn-surface px-4 text-xs sm:text-sm flex-1 sm:flex-initial"
                  >
                    {isActive ? 'Buka' : 'Lanjutkan'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteSession(session.id)}
                    aria-label={`Hapus percakapan ${session.title}`}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[#ebd6d2] bg-white text-rose-700 hover:bg-rose-50"
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

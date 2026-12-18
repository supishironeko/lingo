import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Loader2, Sparkles, Wand2, X } from 'lucide-react';
import { buildGuidedHelp } from '../data/dictionary';
import { ApiError, requestSentenceHelp } from '../services/api';
import type {
  ApiProfilePayload,
  ChatTurnApi,
  HelpModeResponse,
  ScenarioId,
} from '../types/lingo';

interface BantuSusunPanelProps {
  scenarioId: ScenarioId;
  scenarioPrompt: string;
  history: ChatTurnApi[];
  profile: ApiProfilePayload;
  usingGuidedMode: boolean;
  onInsertDraft: (englishSentence: string) => void;
  onHelpSuccess: (idea: string) => void;
  onClose: () => void;
}

const QUICK_IDEAS = [
  'Saya mau bilang maaf telat karena macet',
  'Saya mau pesan kopi dingin sedikit gula',
  'Saya sudah selesai bagian pertama',
];

export function BantuSusunPanel({
  scenarioId,
  scenarioPrompt,
  history,
  profile,
  usingGuidedMode,
  onInsertDraft,
  onHelpSuccess,
  onClose,
}: BantuSusunPanelProps) {
  const [idea, setIdea] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<HelpModeResponse | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      requestIdRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  const handleBuild = async (inputText?: string) => {
    const query = (inputText ?? idea).trim();
    if (!query || loading) return;

    abortRef.current?.abort();
    abortRef.current = null;
    const reqId = ++requestIdRef.current;

    setError(null);

    if (usingGuidedMode) {
      const guided = buildGuidedHelp(query, scenarioId);
      setResult(guided);
      onHelpSuccess(query);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    try {
      const res = await requestSentenceHelp(
        {
          text: query,
          history: history.slice(-6),
          profile,
          scenario: scenarioPrompt,
        },
        controller.signal,
      );
      if (
        !isMountedRef.current ||
        controller.signal.aborted ||
        requestIdRef.current !== reqId
      ) {
        return;
      }
      setResult(res);
      onHelpSuccess(query);
    } catch (err) {
      if (
        !isMountedRef.current ||
        controller.signal.aborted ||
        requestIdRef.current !== reqId ||
        (err instanceof ApiError && err.isAborted)
      ) {
        return;
      }
      // Provide honest fallback with clear note
      const fallback = buildGuidedHelp(query, scenarioId);
      setResult({
        ...fallback,
        note: `${err instanceof Error ? err.message : 'AI lokal tidak merespons.'} Sementara ditampilkan pola contoh terpandu yang bisa kamu edit.`,
      });
      setError(null);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      if (isMountedRef.current && requestIdRef.current === reqId) {
        setLoading(false);
      }
    }
  };

  return (
    <section
      aria-label="Bantu susun kalimat bahasa Inggris"
      className="mb-2.5 max-h-[min(30rem,calc(100dvh_-_20rem))] overflow-y-auto overscroll-contain rounded-2xl border-2 border-[#b6d4cf] bg-[#fefdf7] p-3.5 shadow-sm [@media(max-height:600px)]:fixed [@media(max-height:600px)]:inset-x-3 [@media(max-height:600px)]:top-2 [@media(max-height:600px)]:z-40 [@media(max-height:600px)]:max-h-[calc(100dvh_-_1rem)] [@media(max-height:600px)]:shadow-xl"
    >
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
            <Wand2 size={17} />
          </span>
          <div>
            <h3 className="font-display text-sm font-bold text-[#142c30] leading-tight">
              Bantu Susun Kalimat
            </h3>
            <p className="text-[11px] text-[#486469]">
              Tulis idemu dalam bahasa Indonesia, pilih opsi, lalu edit di draf sebelum kirim.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            requestIdRef.current += 1;
            abortRef.current?.abort();
            abortRef.current = null;
            onClose();
          }}
          aria-label="Tutup Bantu Susun"
          className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-[#486469] hover:bg-[#ebf7f5]"
        >
          <X size={18} />
        </button>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleBuild();
        }}
        className="flex flex-col sm:flex-row gap-2"
      >
        <input
          type="text"
          value={idea}
          onChange={(e) => setIdea(e.target.value)}
          placeholder="Contoh: Saya mau bilang besok saya bisa kirim laporannya..."
          className="flex-1 min-h-[44px] rounded-xl border-2 border-[#d7e7e4] bg-white px-3.5 py-2 text-sm text-[#142c30] placeholder:text-[#7c959a]"
        />
        <button
          type="submit"
          disabled={loading || !idea.trim()}
          className="btn-3d btn-yellow px-4 text-sm shrink-0"
        >
          {loading ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
          <span>{loading ? 'Menyusun...' : 'Buat 2 Opsi'}</span>
        </button>
      </form>

      {!result && !loading && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {QUICK_IDEAS.map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => {
                setIdea(sample);
                void handleBuild(sample);
              }}
              className="rounded-full border border-[#d7e7e4] bg-white px-3 py-1.5 text-xs font-semibold text-[#486469] hover:border-teal-400 hover:text-teal-800 transition min-h-[36px]"
            >
              “{sample}”
            </button>
          ))}
        </div>
      )}

      {error && (
        <p className="mt-2.5 rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-800">
          {error}
        </p>
      )}

      {result && (
        <div className="mt-3 space-y-2.5">
          {result.note && (
            <p className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs font-semibold text-amber-900">
              {result.note}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {result.options.map((opt, idx) => (
              <button
                key={`${idx}-${opt}`}
                type="button"
                onClick={() => onInsertDraft(opt)}
                className="group flex flex-col items-start justify-between gap-2 rounded-xl border-2 border-[#c6e2dd] bg-white p-3 text-left transition hover:border-teal-500 hover:bg-[#effaf8] min-h-[44px]"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[11px] font-extrabold text-teal-900">
                    Opsi {idx + 1}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-700 group-hover:translate-x-0.5 transition">
                    Masuk draf <ArrowUpRight size={13} />
                  </span>
                </div>
                <p className="text-sm font-bold text-[#142c30] leading-snug">{opt}</p>
              </button>
            ))}
          </div>

          <div className="rounded-xl bg-[#ebf7f5] px-3 py-2 text-xs text-[#234d52]">
            <span className="font-extrabold text-teal-900">Pola kalimat: </span>
            <span className="font-semibold">{result.pattern}</span>
          </div>
        </div>
      )}
    </section>
  );
}

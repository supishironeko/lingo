import { useEffect, useState } from 'react';
import { Bookmark, BookmarkCheck, Loader2, Volume2, X } from 'lucide-react';
import { lookupLocalWord } from '../data/dictionary';
import { lookupWordApi } from '../services/api';
import { speakEnglish } from '../services/speech';
import type {
  ApiProfilePayload,
  ChatTurnApi,
  VoiceSettings,
  WordModeResponse,
} from '../types/lingo';

interface WordPopoverProps {
  word: string;
  history: ChatTurnApi[];
  profile: ApiProfilePayload;
  scenario: string;
  usingGuidedMode: boolean;
  isAlreadySaved: boolean;
  voiceSettings: VoiceSettings;
  onSaveWord: (entry: { word: string; meaning: string; example: string }) => void;
  onClose: () => void;
}

export function WordPopover({
  word,
  history,
  profile,
  scenario,
  usingGuidedMode,
  isAlreadySaved,
  voiceSettings,
  onSaveWord,
  onClose,
}: WordPopoverProps) {
  const [loading, setLoading] = useState(!usingGuidedMode);
  const [result, setResult] = useState<WordModeResponse | null>(() =>
    usingGuidedMode ? lookupLocalWord(word) : null,
  );
  const [customMeaning, setCustomMeaning] = useState('');
  const [customExample, setCustomExample] = useState('');
  const [savedNow, setSavedNow] = useState(isAlreadySaved);
  const [speechNotice, setSpeechNotice] = useState<string | null>(null);

  useEffect(() => {
    setSavedNow(isAlreadySaved);
  }, [isAlreadySaved]);

  useEffect(() => {
    const controller = new AbortController();

    if (usingGuidedMode) {
      const local = lookupLocalWord(word);
      setResult(local);
      setCustomMeaning(local.foundInLocalDict ? local.meaning : '');
      setCustomExample(local.example);
      setLoading(false);
      return () => controller.abort();
    }

    setLoading(true);
    lookupWordApi(
      {
        text: word,
        history: history.slice(-4),
        profile,
        scenario,
      },
      controller.signal,
    )
      .then((res) => {
        setResult(res);
        setCustomMeaning(res.meaning);
        setCustomExample(res.example);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        const local = lookupLocalWord(word);
        setResult(local);
        setCustomMeaning(local.foundInLocalDict ? local.meaning : '');
        setCustomExample(local.example);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [word, usingGuidedMode, history, profile, scenario]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleListen = (slow = false) => {
    setSpeechNotice(null);
    speakEnglish(result?.word || word, {
      rate: slow ? 0.68 : voiceSettings.rate,
      voiceURI: voiceSettings.voiceURI,
      onError: (msg) => setSpeechNotice(msg),
    });
  };

  const handleSave = () => {
    const finalWord = (result?.word || word).trim();
    const finalMeaning =
      customMeaning.trim() ||
      (result?.foundInLocalDict !== false ? result?.meaning : '') ||
      'Arti dicatat sendiri';
    const finalExample = customExample.trim() || result?.example || '';

    onSaveWord({
      word: finalWord,
      meaning: finalMeaning,
      example: finalExample,
    });
    setSavedNow(true);
  };

  const needsManualInput = Boolean(result && result.isGuided && result.foundInLocalDict === false);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#142c30]/40 p-3 sm:p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Arti kata ${word}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="card-lingo w-full max-w-md p-5 shadow-xl animate-in fade-in duration-150">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-display text-2xl font-bold text-[#142c30] break-all">
                {result?.word || word}
              </h3>
              {result?.isGuided ? (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                  Kamus Lokal
                </span>
              ) : (
                !loading && (
                  <span className="rounded-full bg-teal-100 px-2.5 py-0.5 text-[11px] font-bold text-teal-900">
                    AI Lokal
                  </span>
                )
              )}
            </div>
            <p className="text-xs text-[#6c878c] mt-0.5">Ketuk dengarkan atau simpan untuk latihan ulang</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup jendela kata"
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[#d7e7e4] text-[#486469] hover:bg-[#ebf7f5]"
          >
            <X size={20} />
          </button>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => handleListen(false)}
            className="btn-3d btn-surface px-3.5 text-sm"
          >
            <Volume2 size={16} className="text-teal-700" />
            <span>Dengarkan</span>
          </button>
          <button
            type="button"
            onClick={() => handleListen(true)}
            className="btn-3d btn-surface px-3.5 text-sm"
          >
            <Volume2 size={16} className="text-amber-700" />
            <span>Pelan</span>
          </button>
        </div>

        {speechNotice && (
          <p className="mt-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900">
            {speechNotice}
          </p>
        )}

        <div className="mt-4 space-y-3">
          {loading ? (
            <div className="flex items-center gap-2 rounded-2xl bg-[#ebf7f5] p-4 text-sm text-[#486469]">
              <Loader2 size={18} className="animate-spin text-teal-700" />
              <span>Lino sedang mencari arti kata...</span>
            </div>
          ) : needsManualInput ? (
            <div className="space-y-3 rounded-2xl bg-amber-50 border border-amber-200 p-3.5">
              <p className="text-xs font-semibold text-amber-950 leading-relaxed">
                {result?.meaning}
              </p>
              <div>
                <label className="block text-xs font-bold text-[#142c30] mb-1">
                  Catat artinya sendiri (opsional)
                </label>
                <input
                  type="text"
                  value={customMeaning}
                  onChange={(e) => setCustomMeaning(e.target.value)}
                  placeholder="Contoh: memesan / tersedia..."
                  className="w-full rounded-xl border-2 border-[#d7e7e4] bg-white px-3 py-2.5 text-sm text-[#142c30]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#142c30] mb-1">
                  Contoh kalimat (opsional)
                </label>
                <input
                  type="text"
                  value={customExample}
                  onChange={(e) => setCustomExample(e.target.value)}
                  placeholder="Contoh kalimat bahasa Inggris..."
                  className="w-full rounded-xl border-2 border-[#d7e7e4] bg-white px-3 py-2.5 text-sm text-[#142c30]"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3 rounded-2xl bg-[#f5f9f8] border border-[#d7e7e4] p-4">
              <div>
                <p className="text-[11px] font-extrabold uppercase tracking-wide text-[#6c878c]">
                  Arti (Bahasa Indonesia)
                </p>
                <p className="mt-0.5 text-base font-bold text-[#142c30]">
                  {result?.meaning}
                </p>
              </div>
              {result?.example && (
                <div className="border-t border-[#d7e7e4] pt-2.5">
                  <p className="text-[11px] font-extrabold uppercase tracking-wide text-[#6c878c]">
                    Contoh Kalimat
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-[#294c52] italic">
                    “{result.example}”
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="btn-3d btn-surface px-4 text-sm"
          >
            Tutup
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={loading}
            className={`btn-3d px-4 text-sm ${savedNow ? 'btn-yellow' : 'btn-teal'}`}
          >
            {savedNow ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}
            <span>{savedNow ? 'Tersimpan di Kosakata' : 'Simpan ke Kosakata'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

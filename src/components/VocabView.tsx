import { useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  MessageSquare,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { LinoMascot } from './LinoMascot';
import { speakEnglish } from '../services/speech';
import type { MasteryStatus, VocabItem, VoiceSettings } from '../types/lingo';

interface VocabViewProps {
  vocab: VocabItem[];
  voiceSettings: VoiceSettings;
  onAddWord: (entry: { word: string; meaning: string; example: string }) => void;
  onDeleteWord: (id: string) => void;
  onRecordReview: (itemId: string, remembered: boolean) => void;
  onGoToChat: () => void;
}

export function VocabView({
  vocab,
  voiceSettings,
  onAddWord,
  onDeleteWord,
  onRecordReview,
  onGoToChat,
}: VocabViewProps) {
  const [search, setSearch] = useState('');
  const [filterMastery, setFilterMastery] = useState<'all' | MasteryStatus>('all');
  const [showAddForm, setShowAddForm] = useState(false);
  const [newWord, setNewWord] = useState('');
  const [newMeaning, setNewMeaning] = useState('');
  const [newExample, setNewExample] = useState('');

  // Flashcard Review state
  const [reviewQueue, setReviewQueue] = useState<string[] | null>(null);
  const [reviewIdx, setReviewIdx] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [sessionRemembered, setSessionRemembered] = useState(0);
  const [reviewDone, setReviewDone] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vocab.filter((item) => {
      if (filterMastery !== 'all' && item.mastery !== filterMastery) return false;
      if (!q) return true;
      return (
        item.word.toLowerCase().includes(q) ||
        item.meaning.toLowerCase().includes(q) ||
        item.example.toLowerCase().includes(q)
      );
    });
  }, [vocab, search, filterMastery]);

  const startReview = () => {
    if (vocab.length === 0) return;
    // Prioritize unmastered words first
    const prioritized = [...vocab]
      .sort((a, b) => {
        const score = (m: MasteryStatus) => (m === 'new' ? 0 : m === 'learning' ? 1 : 2);
        return score(a.mastery) - score(b.mastery);
      })
      .slice(0, 8)
      .map((item) => item.id);

    setReviewQueue(prioritized);
    setReviewIdx(0);
    setRevealed(false);
    setSessionRemembered(0);
    setReviewDone(false);
  };

  const handleReviewAnswer = (remembered: boolean) => {
    if (!reviewQueue) return;
    const currentId = reviewQueue[reviewIdx];
    if (currentId) {
      onRecordReview(currentId, remembered);
    }
    if (remembered) setSessionRemembered((c) => c + 1);

    if (reviewIdx + 1 < reviewQueue.length) {
      setReviewIdx((i) => i + 1);
      setRevealed(false);
    } else {
      setReviewDone(true);
    }
  };

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWord.trim() || !newMeaning.trim()) return;
    onAddWord({
      word: newWord.trim(),
      meaning: newMeaning.trim(),
      example: newExample.trim(),
    });
    setNewWord('');
    setNewMeaning('');
    setNewExample('');
    setShowAddForm(false);
  };

  const currentReviewItem =
    reviewQueue && !reviewDone
      ? vocab.find((v) => v.id === reviewQueue[reviewIdx]) ?? null
      : null;

  return (
    <div className="h-full overflow-y-auto px-3.5 sm:px-6 py-5 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#142c30]">
            Kosakata & Latihan Ulang
          </h1>
          <p className="text-sm font-semibold text-[#486469] mt-1">
            Kata yang kamu simpan dari obrolan tersimpan di sini untuk diulang sampai hafal.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="btn-3d btn-surface px-3.5 text-sm"
          >
            <Plus size={16} />
            <span>Tambah Kata</span>
          </button>
          <button
            type="button"
            onClick={startReview}
            disabled={vocab.length === 0}
            className="btn-3d btn-teal px-4 text-sm"
          >
            <Sparkles size={16} />
            <span>Latihan Ulang ({Math.min(vocab.length, 8)})</span>
          </button>
        </div>
      </div>

      {/* Add Word Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddSubmit}
          className="card-lingo p-4 bg-[#fefdf7] space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#142c30]">
              Tambah Kosakata Baru
            </h2>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              aria-label="Tutup form tambah kata"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[#486469] hover:bg-[#ebf7f5]"
            >
              <X size={18} />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-[#142c30] mb-1">
                Kata / Frasa Inggris *
              </label>
              <input
                type="text"
                required
                value={newWord}
                onChange={(e) => setNewWord(e.target.value)}
                placeholder="Contoh: reschedule"
                className="w-full min-h-[44px] rounded-xl border-2 border-[#d7e7e4] bg-white px-3 text-sm font-semibold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#142c30] mb-1">
                Arti Bahasa Indonesia *
              </label>
              <input
                type="text"
                required
                value={newMeaning}
                onChange={(e) => setNewMeaning(e.target.value)}
                placeholder="Contoh: menjadwalkan ulang"
                className="w-full min-h-[44px] rounded-xl border-2 border-[#d7e7e4] bg-white px-3 text-sm font-semibold"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-[#142c30] mb-1">
              Contoh Kalimat (opsional)
            </label>
            <input
              type="text"
              value={newExample}
              onChange={(e) => setNewExample(e.target.value)}
              placeholder="Contoh: Can we reschedule our meeting to Friday?"
              className="w-full min-h-[44px] rounded-xl border-2 border-[#d7e7e4] bg-white px-3 text-sm font-semibold"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="btn-3d btn-surface px-4 text-xs"
            >
              Batal
            </button>
            <button type="submit" className="btn-3d btn-teal px-4 text-xs">
              Simpan Kata
            </button>
          </div>
        </form>
      )}

      {/* Interactive Flashcard Review Session */}
      {reviewQueue && (
        <section
          aria-label="Sesi latihan ulang kosakata"
          className="card-lingo border-teal-400 bg-gradient-to-br from-[#effaf8] to-[#fffdf5] p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="rounded-full bg-teal-100 px-3 py-1 text-xs font-extrabold text-teal-900">
              {reviewDone
                ? 'Sesi Latihan Selesai'
                : `Kartu ${reviewIdx + 1} dari ${reviewQueue.length}`}
            </span>
            <button
              type="button"
              onClick={() => setReviewQueue(null)}
              className="inline-flex h-10 items-center gap-1 rounded-xl border border-[#cde2de] bg-white px-3 text-xs font-bold text-[#486469]"
            >
              <X size={15} />
              <span>Tutup</span>
            </button>
          </div>

          {reviewDone ? (
            <div className="flex flex-col items-center text-center py-3 space-y-3">
              <LinoMascot mood="celebrating" size={92} />
              <h2 className="font-display text-xl font-bold text-[#142c30]">
                Mantap! Latihan ulang selesai
              </h2>
              <p className="text-sm font-semibold text-[#486469]">
                Kamu mengingat{' '}
                <strong className="text-teal-800">
                  {sessionRemembered} dari {reviewQueue.length}
                </strong>{' '}
                kata di sesi ini. XP dan progres penguasaan sudah diperbarui!
              </p>
              <div className="flex gap-2">
                <button type="button" onClick={startReview} className="btn-3d btn-surface px-4 text-sm">
                  <RotateCcw size={16} />
                  <span>Ulangi Lagi</span>
                </button>
                <button
                  type="button"
                  onClick={() => setReviewQueue(null)}
                  className="btn-3d btn-teal px-4 text-sm"
                >
                  Selesai
                </button>
              </div>
            </div>
          ) : currentReviewItem ? (
            <div className="space-y-4 text-center py-2">
              <p className="text-xs font-bold text-[#5b767b]">
                Ingat arti kata ini dalam bahasa Indonesia?
              </p>
              <div className="flex items-center justify-center gap-2">
                <h2 className="font-display text-3xl font-bold text-[#142c30]">
                  {currentReviewItem.word}
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    speakEnglish(currentReviewItem.word, {
                      rate: voiceSettings.rate,
                      voiceURI: voiceSettings.voiceURI,
                    })
                  }
                  aria-label={`Dengarkan ${currentReviewItem.word}`}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border-2 border-[#cde2de] bg-white text-teal-800 hover:bg-teal-50"
                >
                  <Volume2 size={20} />
                </button>
              </div>

              {!revealed ? (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => setRevealed(true)}
                    className="btn-3d btn-yellow px-6 text-sm"
                  >
                    Tampilkan Arti & Contoh
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="mx-auto max-w-md rounded-2xl border-2 border-[#cde2de] bg-white p-4 space-y-1.5">
                    <p className="text-lg font-extrabold text-teal-900">
                      {currentReviewItem.meaning}
                    </p>
                    {currentReviewItem.example && (
                      <p className="text-xs sm:text-sm font-semibold text-[#486469] italic">
                        “{currentReviewItem.example}”
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleReviewAnswer(false)}
                      className="btn-3d btn-surface px-5 text-sm"
                    >
                      <RotateCcw size={16} className="text-amber-700" />
                      <span>Masih Ragu</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReviewAnswer(true)}
                      className="btn-3d btn-teal px-5 text-sm"
                    >
                      <Check size={17} />
                      <span>Sudah Ingat (+5 XP)</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </section>
      )}

      {/* Search & Mastery Filter */}
      {vocab.length > 0 && (
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search
              size={16}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6c878c]"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari kata atau arti..."
              className="w-full min-h-[44px] rounded-xl border-2 border-[#d7e7e4] bg-white pl-10 pr-3 text-sm font-semibold text-[#142c30]"
            />
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {(
              [
                { id: 'all', label: `Semua (${vocab.length})` },
                { id: 'new', label: 'Baru' },
                { id: 'learning', label: 'Belajar' },
                { id: 'mastered', label: 'Hafal' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMastery(tab.id)}
                className={`min-h-[42px] rounded-xl border-2 px-3 text-xs font-extrabold ${
                  filterMastery === tab.id
                    ? 'border-teal-600 bg-teal-600 text-white'
                    : 'border-[#d7e7e4] bg-white text-[#486469]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Empty State vs Vocab Cards */}
      {vocab.length === 0 ? (
        <div className="card-lingo p-6 text-center flex flex-col items-center space-y-3">
          <LinoMascot mood="happy" size={88} />
          <h2 className="font-display text-lg font-bold text-[#142c30]">
            Belum ada kosakata tersimpan
          </h2>
          <p className="max-w-md text-sm font-semibold text-[#486469] leading-relaxed">
            Saat mengobrol dengan Lino, ketuk kata bahasa Inggris mana saja untuk melihat artinya dan simpan ke sini. Kamu juga bisa menambahkan kata sendiri.
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            <button type="button" onClick={onGoToChat} className="btn-3d btn-teal px-4 text-sm">
              <MessageSquare size={16} />
              <span>Buka Obrolan</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAddForm(true)}
              className="btn-3d btn-surface px-4 text-sm"
            >
              <Plus size={16} />
              <span>Tambah Kata Pertama</span>
            </button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="card-lingo p-6 text-center text-sm font-semibold text-[#5b767b]">
          Tidak ada kata yang cocok dengan pencarianmu.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pb-6">
          {filtered.map((item) => {
            const masteryBadge =
              item.mastery === 'mastered'
                ? { label: 'Hafal', cls: 'bg-emerald-100 text-emerald-900' }
                : item.mastery === 'learning'
                  ? { label: 'Belajar', cls: 'bg-amber-100 text-amber-900' }
                  : { label: 'Baru', cls: 'bg-sky-100 text-sky-900' };

            return (
              <article key={item.id} className="card-lingo p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-display text-lg font-bold text-[#142c30]">
                        {item.word}
                      </h3>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${masteryBadge.cls}`}
                      >
                        {masteryBadge.label}
                      </span>
                    </div>
                    <p className="text-sm font-bold text-teal-900 mt-0.5">{item.meaning}</p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        speakEnglish(item.word, {
                          rate: voiceSettings.rate,
                          voiceURI: voiceSettings.voiceURI,
                        })
                      }
                      aria-label={`Dengarkan kata ${item.word}`}
                      className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#cde2de] bg-[#f4fbf9] text-teal-800 hover:bg-teal-100"
                    >
                      <Volume2 size={17} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteWord(item.id)}
                      aria-label={`Hapus kata ${item.word}`}
                      className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#eed7d3] bg-white text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>

                {item.example && (
                  <p className="rounded-xl bg-[#f5f9f8] px-3 py-2 text-xs font-semibold text-[#3f5f64] italic">
                    “{item.example}”
                  </p>
                )}

                <div className="flex items-center gap-2 text-[11px] font-bold text-[#6c878c]">
                  <BookOpen size={12} />
                  <span>
                    Diulang {item.reviewCount}x · Ingat {item.correctCount}x
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Compass,
  Cpu,
  Download,
  Mic,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Terminal,
  Trash2,
  User,
} from 'lucide-react';
import {
  buildExportPayload,
  clearLastStorageIssue,
  getCorruptStorageBackup,
  getLastStorageIssue,
  subscribeStorageIssue,
  type StorageIssueDetail,
} from '../services/storage';
import type {
  CefrLevel,
  EngineStatus,
  HelpLevel,
  LingoAppState,
  UserProfile,
} from '../types/lingo';

interface SettingsViewProps {
  state: LingoAppState;
  engineStatus: EngineStatus;
  checkingStatus: boolean;
  usingGuidedMode: boolean;
  canInstallPwa: boolean;
  onRefreshStatus: () => void;
  onUpdateProfile: (patch: Partial<UserProfile>) => void;
  onToggleForceGuided: (force: boolean) => void;
  onResetAllData: () => void;
  onTriggerInstallPwa: () => void;
}

const INTEREST_CHIPS = [
  'Karier & Kantor',
  'Traveling',
  'Kopi & Kuliner',
  'Film & Musik',
  'Teknologi',
  'Kesehatan',
  'Belanja & Gaya Hidup',
  'Obrolan Harian',
];

function stateBadge(s: EngineStatus['llm']): { label: string; cls: string } {
  switch (s) {
    case 'ready':
      return { label: 'Siap', cls: 'bg-emerald-100 text-emerald-900 border-emerald-300' };
    case 'loading':
      return { label: 'Memuat', cls: 'bg-sky-100 text-sky-900 border-sky-300' };
    case 'error':
      return { label: 'Galat', cls: 'bg-rose-100 text-rose-900 border-rose-300' };
    default:
      return { label: 'Belum terpasang', cls: 'bg-amber-100 text-amber-900 border-amber-300' };
  }
}

export function SettingsView({
  state,
  engineStatus,
  checkingStatus,
  usingGuidedMode,
  canInstallPwa,
  onRefreshStatus,
  onUpdateProfile,
  onToggleForceGuided,
  onResetAllData,
  onTriggerInstallPwa,
}: SettingsViewProps) {
  const [name, setName] = useState(state.profile.name);
  const [goal, setGoal] = useState(state.profile.goal);
  const [savedNotice, setSavedNotice] = useState(false);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [exportNotice, setExportNotice] = useState(false);
  const [storageIssue, setStorageIssue] = useState<StorageIssueDetail | null>(() =>
    getLastStorageIssue(),
  );
  const [corruptBackup, setCorruptBackup] = useState<string | null>(() =>
    getCorruptStorageBackup(),
  );

  useEffect(() => {
    setStorageIssue(getLastStorageIssue());
    setCorruptBackup(getCorruptStorageBackup());
    return subscribeStorageIssue((issue) => {
      setStorageIssue(issue);
      setCorruptBackup(getCorruptStorageBackup());
    });
  }, []);

  const llmBadge = stateBadge(engineStatus.llm);
  const sttBadge = stateBadge(engineStatus.stt);

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateProfile({
      name: name.trim(),
      goal: goal.trim(),
      onboardingDismissed: true,
    });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2200);
  };

  const handleToggleInterest = (tag: string) => {
    const exists = state.profile.interests.includes(tag);
    const next = exists
      ? state.profile.interests.filter((t) => t !== tag)
      : [...state.profile.interests, tag];
    onUpdateProfile({ interests: next });
  };

  const handleExport = () => {
    const json = buildExportPayload(state);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `lingo-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setExportNotice(true);
    window.setTimeout(() => setExportNotice(false), 2500);
  };

  const handleDownloadCorruptBackup = () => {
    const raw = getCorruptStorageBackup();
    if (!raw) return;
    const blob = new Blob([raw], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `lingo-corrupt-backup-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="h-full overflow-y-auto px-3.5 sm:px-6 py-5 space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#142c30]">
          Profil, Mesin Lokal & Data
        </h1>
        <p className="text-sm font-semibold text-[#486469] mt-1">
          Atur gaya belajar, cek status AI & pengenal suara lokal, dan kelola data pribadimu.
        </p>
      </div>

      {/* Storage Quota / Write Error Notification */}
      {storageIssue && (storageIssue.kind === 'quota' || storageIssue.kind === 'write_error') && (
        <div
          role="alert"
          className="rounded-2xl border-2 border-rose-300 bg-rose-50 p-4 text-xs sm:text-sm text-rose-950 flex items-start gap-3"
        >
          <AlertTriangle size={20} className="shrink-0 text-rose-600 mt-0.5" />
          <div className="space-y-2 flex-1">
            <p className="font-extrabold">
              {storageIssue.kind === 'quota'
                ? 'Penyimpanan Browser Penuh (Kuota Terlampaui)'
                : 'Gagal Menyimpan Data Lokal'}
            </p>
            <p className="font-semibold leading-relaxed">{storageIssue.message}</p>
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={handleExport}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-white border border-rose-300 px-3 text-xs font-extrabold text-rose-900 hover:bg-rose-100"
              >
                <Download size={14} />
                <span>Ekspor Data (JSON)</span>
              </button>
              <button
                type="button"
                onClick={() => clearLastStorageIssue()}
                className="inline-flex min-h-[36px] items-center rounded-xl px-3 text-xs font-bold text-rose-800 hover:bg-rose-100"
              >
                Tutup Peringatan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Corrupted Storage Raw Backup Notice */}
      {(storageIssue?.kind === 'corrupt' || corruptBackup !== null) && (
        <div
          role="alert"
          className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-xs sm:text-sm text-amber-950 flex items-start gap-3"
        >
          <AlertTriangle size={20} className="shrink-0 text-amber-700 mt-0.5" />
          <div className="space-y-2 flex-1">
            <p className="font-extrabold">
              Cadangan Data Rusak Tersimpan Terpisah
            </p>
            <p className="font-semibold leading-relaxed">
              {storageIssue?.kind === 'corrupt'
                ? storageIssue.message
                : 'LINGO menyimpan cadangan mentah dari data lokal sebelumnya yang rusak agar tidak hilang tertimpa. Kamu bisa mengunduhnya atau menghapusnya bersama semua data di bawah.'}
            </p>
            {corruptBackup !== null && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={handleDownloadCorruptBackup}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-white border border-amber-300 px-3 text-xs font-extrabold text-amber-950 hover:bg-amber-100"
                >
                  <Download size={14} />
                  <span>Unduh Cadangan Mentah</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 1. Local Engine Status & Setup Guide */}
      <section className="card-lingo p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold text-[#142c30] flex items-center gap-2">
            <Cpu size={20} className="text-teal-700" />
            <span>Status Mesin Lokal</span>
          </h2>
          <button
            type="button"
            onClick={onRefreshStatus}
            disabled={checkingStatus}
            className="btn-3d btn-surface px-3.5 text-xs"
          >
            <RefreshCw size={15} className={checkingStatus ? 'animate-spin' : ''} />
            <span>{checkingStatus ? 'Mengecek...' : 'Cek Ulang'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-2xl border-2 border-[#ddece9] bg-[#f7fbfa] p-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-[#365a60] flex items-center gap-1.5">
                <Cpu size={14} /> Model AI (LLM)
              </span>
              <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${llmBadge.cls}`}>
                {llmBadge.label}
              </span>
            </div>
            <p className="text-xs font-bold text-[#142c30] break-all">
              {engineStatus.model || 'Belum ada model aktif'}
            </p>
          </div>

          <div className="rounded-2xl border-2 border-[#ddece9] bg-[#f7fbfa] p-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-[#365a60] flex items-center gap-1.5">
                <Mic size={14} /> Pengenal Suara (STT)
              </span>
              <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${sttBadge.cls}`}>
                {sttBadge.label}
              </span>
            </div>
            <p className="text-xs font-semibold text-[#486469]">
              {engineStatus.stt === 'ready'
                ? 'Whisper tiny.en lokal siap di /api/stt (khusus input suara bahasa Inggris; ketik teks bisa bahasa Indonesia)'
                : 'Belum siap — obrolan teks (ID/EN) & TTS tetap bisa dipakai'}
            </p>
          </div>
        </div>

        {engineStatus.detail && (
          <p className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs font-semibold text-amber-950">
            {engineStatus.detail}
          </p>
        )}

        {/* Mode Switch */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border-2 border-[#ddece9] bg-white p-3.5">
          <div className="space-y-0.5">
            <p className="text-sm font-extrabold text-[#142c30] flex items-center gap-1.5">
              <Compass size={16} className="text-amber-700" />
              <span>Mode Latihan Terpandu</span>
            </p>
            <p className="text-xs font-semibold text-[#5b767b]">
              {engineStatus.llm !== 'ready'
                ? 'Aktif otomatis karena mesin AI lokal belum siap.'
                : 'Aktifkan jika ingin latihan berpola tanpa memakai model AI lokal.'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={usingGuidedMode}
            onClick={() => onToggleForceGuided(!state.forceGuidedMode)}
            disabled={engineStatus.llm !== 'ready'}
            className={`min-h-[44px] rounded-xl border-2 px-4 text-xs font-extrabold transition shrink-0 ${
              usingGuidedMode
                ? 'border-amber-400 bg-amber-100 text-amber-950'
                : 'border-[#cde2de] bg-[#f4fbf9] text-teal-900'
            } disabled:opacity-65`}
          >
            {engineStatus.llm !== 'ready'
              ? 'Aktif (AI Belum Siap)'
              : state.forceGuidedMode
                ? 'Aktif (Klik untuk AI)'
                : 'Nonaktif (Pakai AI)'}
          </button>
        </div>

        {/* Local setup instructions */}
        <div className="rounded-2xl bg-[#152d31] p-4 text-[#e7f6f4] space-y-2.5">
          <p className="text-xs font-extrabold uppercase tracking-wide text-teal-300 flex items-center gap-1.5">
            <Terminal size={14} />
            <span>Cara Mengaktifkan AI & Suara Lokal (Tanpa Akses Admin)</span>
          </p>
          <ol className="list-decimal list-inside space-y-1.5 text-xs font-semibold leading-relaxed text-[#d4ece9]">
            <li>
              Buka terminal di folder <code className="rounded bg-white/10 px-1.5 py-0.5">lingo</code> lalu jalankan{' '}
              <code className="rounded bg-white/10 px-1.5 py-0.5 text-amber-300">npm run setup</code> untuk memasang mesin & model lokal.
            </li>
            <li>
              Cek kesehatan pemasangan dengan{' '}
              <code className="rounded bg-white/10 px-1.5 py-0.5 text-amber-300">npm run doctor</code>.
            </li>
            <li>
              Jalankan LINGO lokal dengan{' '}
              <code className="rounded bg-white/10 px-1.5 py-0.5 text-amber-300">npm start</code> (buka di{' '}
              <code className="rounded bg-white/10 px-1.5 py-0.5">http://127.0.0.1:8787</code>), lalu tekan <strong>Cek Ulang</strong> di atas.
            </li>
          </ol>
        </div>
      </section>

      {/* 2. Profile & Learning Preferences */}
      <form onSubmit={handleSaveProfile} className="card-lingo p-4 sm:p-5 space-y-4">
        <h2 className="font-display text-lg font-bold text-[#142c30] flex items-center gap-2">
          <User size={20} className="text-teal-700" />
          <span>Profil Belajar (Opsional)</span>
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="profile-name" className="block text-xs font-extrabold text-[#142c30] mb-1">
              Nama panggilan
            </label>
            <input
              id="profile-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Boleh dikosongkan"
              className="w-full min-h-[44px] rounded-xl border-2 border-[#d7e7e4] bg-white px-3 text-sm font-semibold"
            />
          </div>
          <div>
            <label htmlFor="profile-goal" className="block text-xs font-extrabold text-[#142c30] mb-1">
              Tujuan belajar
            </label>
            <input
              id="profile-goal"
              type="text"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="Contoh: lancar ngobrol saat kerja remote"
              className="w-full min-h-[44px] rounded-xl border-2 border-[#d7e7e4] bg-white px-3 text-sm font-semibold"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <span className="block text-xs font-extrabold text-[#142c30] mb-1.5">
              Kesulitan Bahasa (Default A2)
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(['A1', 'A2', 'B1'] as CefrLevel[]).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => onUpdateProfile({ level: lvl })}
                  className={`min-h-[44px] rounded-xl border-2 text-xs font-extrabold transition ${
                    state.profile.level === lvl
                      ? 'border-teal-600 bg-teal-600 text-white'
                      : 'border-[#d7e7e4] bg-white text-[#486469]'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="block text-xs font-extrabold text-[#142c30] mb-1.5">
              Tingkat Bantuan (Default Ekstra)
            </span>
            <div className="grid grid-cols-3 gap-2">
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
                  className={`min-h-[44px] rounded-xl border-2 text-xs font-extrabold transition ${
                    state.profile.helpLevel === opt.id
                      ? 'border-teal-600 bg-teal-600 text-white'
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
          <span className="block text-xs font-extrabold text-[#142c30] mb-1.5">
            Minat Topik
          </span>
          <div className="flex flex-wrap gap-2">
            {INTEREST_CHIPS.map((tag) => {
              const selected = state.profile.interests.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => handleToggleInterest(tag)}
                  className={`min-h-[38px] rounded-full border-2 px-3 text-xs font-bold transition ${
                    selected
                      ? 'border-teal-600 bg-teal-50 text-teal-900'
                      : 'border-[#d7e7e4] bg-white text-[#486469]'
                  }`}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2">
          {savedNotice && (
            <span className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-700">
              <Check size={15} /> Tersimpan
            </span>
          )}
          <button type="submit" className="btn-3d btn-teal px-5 text-sm">
            Simpan Profil
          </button>
        </div>
      </form>

      {/* 3. Phone Access (Trusted HTTPS) & PWA */}
      <section className="card-lingo p-4 sm:p-5 space-y-3">
        <h2 className="font-display text-lg font-bold text-[#142c30] flex items-center gap-2">
          <Smartphone size={20} className="text-teal-700" />
          <span>Akses dari HP (HTTPS Tepercaya) & PWA</span>
        </h2>
        <p className="text-xs sm:text-sm font-semibold text-[#486469] leading-relaxed">
          Secara bawaan LINGO hanya berjalan di <code className="rounded bg-[#ebf7f5] px-1.5 py-0.5 text-teal-900">localhost</code> demi privasi. Untuk membuka dari HP dengan dukungan mikrofon &amp; PWA, browser HP membutuhkan <strong>HTTPS dengan sertifikat yang dipercaya (trusted HTTPS)</strong>. Jangan melewati peringatan keamanan sertifikat (bypass warning) karena tidak aman dan tetap bisa memblokir Service Worker/PWA maupun mikrofon.
        </p>
        <ol className="list-decimal list-inside space-y-1.5 text-xs sm:text-sm font-semibold text-[#294c52]">
          <li>
            Siapkan HTTPS tepercaya untuk perangkatmu sendiri (misalnya sertifikat lokal tepercaya dari CA lokal seperti <code className="rounded bg-[#ebf7f5] px-1.5 py-0.5 text-teal-900">mkcert</code> yang dipercaya perangkat, atau tunnel privat ber-HTTPS tepercaya seperti Tailscale HTTPS) bersama <code className="rounded bg-[#ebf7f5] px-1.5 py-0.5 text-teal-900">npm run lan</code>.
          </li>
          <li>
            Buka alamat HTTPS tepercaya di browser HP dan pastikan ikon gembok tampil normal tanpa peringatan sertifikat. Jika belum menyiapkan HTTPS tepercaya, gunakan LINGO langsung di <code className="rounded bg-[#ebf7f5] px-1.5 py-0.5 text-teal-900">http://127.0.0.1:8787</code> di komputer.
          </li>
          <li>
            Setelah terbuka lewat HTTPS tepercaya, pilih <strong>Tambahkan ke Layar Utama</strong> di menu browser HP agar LINGO tampil seperti aplikasi penuh.
          </li>
        </ol>

        {canInstallPwa && (
          <div className="pt-1">
            <button
              type="button"
              onClick={onTriggerInstallPwa}
              className="btn-3d btn-yellow px-4 text-sm"
            >
              <Download size={16} />
              <span>Pasang LINGO ke Perangkat (PWA)</span>
            </button>
          </div>
        )}
      </section>

      {/* 4. Privacy, Export & Wipe Local Data */}
      <section className="card-lingo p-4 sm:p-5 space-y-3 mb-6">
        <h2 className="font-display text-lg font-bold text-[#142c30] flex items-center gap-2">
          <ShieldCheck size={20} className="text-teal-700" />
          <span>Privasi & Data Lokal</span>
        </h2>
        <p className="text-xs sm:text-sm font-semibold text-[#486469] leading-relaxed">
          Profil, riwayat percakapan, kosakata, dan progresmu disimpan <strong>hanya di browser perangkat ini</strong>. Tidak ada akun, tidak ada cloud, tidak ada sinkronisasi otomatis, dan rekaman audio tidak pernah disimpan.
        </p>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button type="button" onClick={handleExport} className="btn-3d btn-surface px-4 text-sm">
            <Download size={16} className="text-teal-700" />
            <span>{exportNotice ? 'Berhasil Diunduh!' : 'Ekspor Data (JSON)'}</span>
          </button>

          {!confirmWipe ? (
            <button
              type="button"
              onClick={() => setConfirmWipe(true)}
              className="btn-3d btn-surface px-4 text-sm text-rose-700 border-rose-200 hover:bg-rose-50"
            >
              <Trash2 size={16} />
              <span>Hapus Semua Data</span>
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border-2 border-rose-300 bg-rose-50 px-3 py-2">
              <span className="text-xs font-extrabold text-rose-900">
                Yakin hapus semua riwayat, kosakata & XP?
              </span>
              <button
                type="button"
                onClick={() => {
                  onResetAllData();
                  setName('');
                  setGoal('');
                  setConfirmWipe(false);
                  setStorageIssue(null);
                  setCorruptBackup(null);
                }}
                className="btn-3d btn-coral px-3.5 text-xs"
              >
                Ya, Hapus Semua
              </button>
              <button
                type="button"
                onClick={() => setConfirmWipe(false)}
                className="min-h-[40px] rounded-xl px-3 text-xs font-bold text-[#486469]"
              >
                Batal
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

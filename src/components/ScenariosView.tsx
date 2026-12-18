import { useState } from 'react';
import { ArrowRight, Sparkles } from 'lucide-react';
import { SCENARIOS } from '../data/scenarios';
import { getScenarioAccentClasses, ScenarioIcon } from './ScenarioIcon';
import type { CefrLevel, ScenarioId } from '../types/lingo';

interface ScenariosViewProps {
  activeScenarioId: ScenarioId;
  onStartScenario: (scenarioId: ScenarioId) => void;
}

export function ScenariosView({ activeScenarioId, onStartScenario }: ScenariosViewProps) {
  const [filterLevel, setFilterLevel] = useState<'ALL' | CefrLevel>('ALL');

  const filtered = SCENARIOS.filter((s) =>
    filterLevel === 'ALL' ? true : s.difficulty === filterLevel,
  );

  return (
    <div className="h-full overflow-y-auto px-3.5 sm:px-6 py-5 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#142c30]">
            Pilih Skenario Latihan
          </h1>
          <p className="text-sm font-semibold text-[#486469] mt-1">
            Setiap skenario membuka sesi baru dengan peran, tujuan nyata, dan contoh kalimat siap edit.
          </p>
        </div>

        <div className="flex items-center gap-1.5" role="group" aria-label="Filter level skenario">
          {(['ALL', 'A1', 'A2', 'B1'] as const).map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => setFilterLevel(lvl)}
              className={`min-h-[40px] rounded-xl border-2 px-3 text-xs font-extrabold transition ${
                filterLevel === lvl
                  ? 'border-teal-600 bg-teal-600 text-white'
                  : 'border-[#d7e7e4] bg-white text-[#486469] hover:bg-[#ebf7f5]'
              }`}
            >
              {lvl === 'ALL' ? 'Semua' : lvl}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 pb-6">
        {filtered.map((scenario) => {
          const accent = getScenarioAccentClasses(scenario.accent);
          const isCurrent = scenario.id === activeScenarioId;

          return (
            <article
              key={scenario.id}
              className="card-lingo flex flex-col justify-between p-4 transition hover:border-teal-400"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border-2 ${accent.bg} ${accent.text} ${accent.border}`}
                    >
                      <ScenarioIcon name={scenario.iconName} size={22} />
                    </span>
                    <div>
                      <h2 className="font-display text-base font-bold text-[#142c30]">
                        {scenario.title}
                      </h2>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <span className="rounded-full bg-[#edf6f4] px-2 py-0.5 text-[11px] font-extrabold text-[#2b5258]">
                          Level {scenario.difficulty}
                        </span>
                        {isCurrent && (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-extrabold text-amber-900">
                            Sedang aktif
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <p className="text-xs sm:text-sm font-semibold text-[#486469] leading-relaxed">
                  {scenario.subtitle}
                </p>

                <div className="rounded-xl bg-[#f5f9f8] border border-[#dcece9] p-2.5 space-y-1">
                  <p className="text-[11px] font-extrabold uppercase tracking-wide text-teal-800">
                    Tujuan Latihan
                  </p>
                  <p className="text-xs font-bold text-[#1f3f44] leading-snug">
                    {scenario.goal}
                  </p>
                </div>

                <div className="flex items-start gap-1.5 text-xs text-[#547176]">
                  <Sparkles size={14} className="shrink-0 text-amber-600 mt-0.5" />
                  <span className="italic">Contoh: “{scenario.starters[0]}”</span>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-[#e8f2f0]">
                <button
                  type="button"
                  onClick={() => onStartScenario(scenario.id)}
                  className="btn-3d btn-teal w-full text-sm"
                >
                  <span>Mulai Sesi {scenario.shortTitle}</span>
                  <ArrowRight size={16} />
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

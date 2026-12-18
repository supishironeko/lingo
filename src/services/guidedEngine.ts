import { getScenarioById } from '../data/scenarios';
import type { ScenarioId } from '../types/lingo';

export interface GuidedTurnResult {
  reply: string;
  hint: string;
  nextStepIndex: number;
  starterChips: string[];
  completedDrill: boolean;
}

/**
 * Generates an honest, transparent guided-practice step response when the local AI
 * engine is unavailable. Never masquerades as AI or claims to understand arbitrary text.
 */
export function advanceGuidedPractice(
  scenarioId: ScenarioId,
  currentStepIndex: number,
  userText: string,
): GuidedTurnResult {
  const scenario = getScenarioById(scenarioId);
  const steps = scenario.guidedSteps;
  const safeIndex = Math.max(0, Math.min(currentStepIndex, steps.length - 1));
  const currentStep = steps[safeIndex];

  const lower = userText.toLowerCase();
  const matchedKeywords = currentStep.keyWords.filter((kw) => lower.includes(kw.toLowerCase()));
  const wordCount = userText.trim().split(/\s+/).filter(Boolean).length;

  let feedbackNote: string;
  if (matchedKeywords.length > 0) {
    feedbackNote = `Pola terpandu cocok (${matchedKeywords.slice(0, 2).join(', ')}).`;
  } else if (wordCount >= 3) {
    feedbackNote =
      'Pesanmu tercatat di latihan terpandu (tanpa cek tata bahasa otomatis karena AI lokal belum aktif).';
  } else {
    feedbackNote =
      'Coba panjangkan sedikit memakai salah satu contoh kalimat di bawah ya (Mode Terpandu).';
  }

  const nextIndex = safeIndex + 1;
  if (nextIndex < steps.length) {
    const nextStep = steps[nextIndex];
    return {
      reply: nextStep.prompt,
      hint: `${feedbackNote} Langkah ${nextIndex + 1}/${steps.length}: ${nextStep.indonesianCue} ${nextStep.tip}`,
      nextStepIndex: nextIndex,
      starterChips: nextStep.templates,
      completedDrill: false,
    };
  }

  // Completed all guided steps in this scenario
  return {
    reply: `Great job finishing the "${scenario.shortTitle}" guided practice! Would you like to repeat this scenario or try another topic?`,
    hint: `${feedbackNote} Kamu menyelesaikan seluruh ${steps.length} langkah latihan terpandu "${scenario.title}". Untuk percakapan bebas & koreksi otomatis, aktifkan mesin AI lokal di menu Pengaturan.`,
    nextStepIndex: 0,
    starterChips: steps[0]?.templates ?? scenario.starters,
    completedDrill: true,
  };
}

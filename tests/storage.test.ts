import { describe, expect, it } from 'vitest';
import {
  awardXpOnce,
  buildExportPayload,
  calculateStreak,
  createDefaultAppState,
  createDefaultProgress,
  recordLearningEvent,
  updateVocabReviewResult,
  upsertVocabItem,
} from '../src/services/storage';

describe('storage, XP idempotency, streak & vocab', () => {
  it('awards XP strictly once per eventId (idempotent)', () => {
    const initial = createDefaultProgress();
    const first = awardXpOnce(initial, {
      eventId: 'msg:ses1:m1',
      amount: 10,
      label: 'Pesan latihan',
      category: 'chat',
      dateKey: '2026-12-18',
    });
    expect(first.awarded).toBe(true);
    expect(first.progress.totalXp).toBe(10);

    const duplicate = awardXpOnce(first.progress, {
      eventId: 'msg:ses1:m1',
      amount: 10,
      label: 'Pesan latihan',
      category: 'chat',
      dateKey: '2026-12-18',
    });
    expect(duplicate.awarded).toBe(false);
    expect(duplicate.progress.totalXp).toBe(10);
    expect(duplicate.progress.xpEvents).toHaveLength(1);
  });

  it('auto-claims daily mission bonus once when target is met', () => {
    let progress = createDefaultProgress();
    const dateKey = '2026-12-18';

    for (let i = 1; i <= 3; i++) {
      const res = recordLearningEvent(progress, {
        eventId: `turn:s1:m${i}`,
        kind: 'chat_message',
        xpAmount: 10,
        label: `Pesan ${i}`,
        dateKey,
      });
      progress = res.progress;
      if (i < 3) {
        expect(res.completedMissionTitles).toHaveLength(0);
      } else {
        expect(res.completedMissionTitles).toEqual(['Kirim 3 pesan latihan']);
      }
    }

    // 3 * 10 XP + 20 XP mission bonus = 50 XP
    expect(progress.totalXp).toBe(50);

    // 4th message should NOT re-claim the mission bonus
    const fourth = recordLearningEvent(progress, {
      eventId: 'turn:s1:m4',
      kind: 'chat_message',
      xpAmount: 10,
      label: 'Pesan 4',
      dateKey,
    });
    expect(fourth.completedMissionTitles).toHaveLength(0);
    expect(fourth.progress.totalXp).toBe(60);
  });

  it('calculates consecutive day streaks accurately', () => {
    expect(calculateStreak([], '2026-12-18')).toBe(0);
    expect(calculateStreak(['2026-12-18'], '2026-12-18')).toBe(1);
    expect(
      calculateStreak(['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'], '2026-12-18'),
    ).toBe(4);
    // Still keeps streak alive if practiced yesterday but not yet today
    expect(calculateStreak(['2026-12-16', '2026-12-17'], '2026-12-18')).toBe(2);
    // Resets when gap > 1 day
    expect(calculateStreak(['2026-12-15'], '2026-12-18')).toBe(0);
  });

  it('tracks vocabulary upsert, mastery progression, and JSON export', () => {
    const first = upsertVocabItem([], {
      word: 'reschedule',
      meaning: 'menjadwalkan ulang',
      example: 'Can we reschedule our meeting?',
    });
    expect(first.isNew).toBe(true);
    expect(first.item.mastery).toBe('new');

    const dup = upsertVocabItem(first.vocab, {
      word: 'RESCHEDULE',
      meaning: 'menjadwalkan ulang jadwal',
      example: '',
    });
    expect(dup.isNew).toBe(false);
    expect(dup.vocab).toHaveLength(1);

    let list = updateVocabReviewResult(dup.vocab, dup.item.id, true);
    expect(list[0].mastery).toBe('learning');
    list = updateVocabReviewResult(list, dup.item.id, true);
    expect(list[0].mastery).toBe('mastered');

    const state = createDefaultAppState();
    const exported = JSON.parse(buildExportPayload({ ...state, vocab: list }));
    expect(exported.app).toBe('LINGO');
    expect(exported.data.vocab).toHaveLength(1);
  });
});

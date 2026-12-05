import assert from 'node:assert/strict';
import { getJuzMilestoneDates } from '../utils/quran-juz';
import {
  buildExamHonourBadges,
  buildJuzMilestoneBadges,
  getEligibleFinalizedMonths,
  getStudentBadges,
  rankMonthlyPerformers,
} from '../services/parent-badges.service';

async function runTests() {
  // 1. Eligible months check next-month 5th cutoff accurately
  const onDec4 = getEligibleFinalizedMonths('2026-12-04').map(m => m.monthKey);
  assert.deepEqual(onDec4, ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10']);

  const onDec5 = getEligibleFinalizedMonths('2026-12-05').map(m => m.monthKey);
  assert.deepEqual(onDec5, ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);

  // 2. Competition ranking includes tied places in Top 10
  const ranked = rankMonthlyPerformers([
    { adm_no: 'S1', name: 'A', totalPoints: 105.5, grade: 'O' },
    { adm_no: 'S2', name: 'B', totalPoints: 105.5, grade: 'O' },
    { adm_no: 'S3', name: 'C', totalPoints: 98.0, grade: 'A++' },
  ]);
  assert.equal(ranked.get('S1')?.rank, 1);
  assert.equal(ranked.get('S1')?.tied, true);
  assert.equal(ranked.get('S2')?.rank, 1);
  assert.equal(ranked.get('S3')?.rank, 3);

  // 3. Exam honours award A++ and A+ only
  const examBadges = buildExamHonourBadges(
    [
      { id: 'e1', title: 'Half Yearly', grade: 'A++', total_obtained: 190, total_max: 200, percentage: 95, start_date: '2026-11-26' },
      { id: 'e2', title: 'Unit Test', grade: 'A+', total_obtained: 92, total_max: 100, percentage: 92, start_date: '2026-10-10' },
      { id: 'e3', title: 'Monthly', grade: 'A', total_obtained: 85, total_max: 100, percentage: 85, start_date: '2026-09-10' },
    ],
    v => String(v || '').slice(0, 10),
  );
  assert.equal(examBadges.length, 2);
  assert.equal(examBadges[0].ribbon, 'A++');
  assert.equal(examBadges[1].ribbon, 'A+');

  // 4. Juz milestone & Hafiz finisher badges
  const milestoneDates = new Map<number, string>([
    [5, '2026-07-12'],
    [10, '2026-10-03'],
  ]);
  const hafizBadges = buildJuzMilestoneBadges({
    hasCompletedHifz: true,
    completedJuz: 30,
    milestoneDates,
    completedDate: '2026-11-20',
  });
  assert.equal(hafizBadges.length, 6); // 5, 10, 15, 20, 25 + FINISHER 30 Juz
  assert.equal(hafizBadges[5].category, 'hafiz');
  assert.equal(hafizBadges[5].ribbon, 'FINISHER');
  assert.equal(hafizBadges[5].awarded_label, '20 Nov 2026');

  // 5. Full getJuzMilestoneDates smoke test
  const sampleDates = getJuzMilestoneDates(
    [
      { surah_name: 'Al-Fatiha', start_v: 1, end_v: 7, entry_date: '2026-06-01' },
      { surah_name: 'Al-Baqarah', start_v: 1, end_v: 141, entry_date: '2026-06-15' },
    ],
    [1, 5],
  );
  assert.equal(sampleDates.get(1), '2026-06-15');
  assert.equal(sampleDates.has(5), false);

  // 6. Top 10 + extra Outstanding ('O') grade both awarded for finalized months
  const combinedBadges = await getStudentBadges({
    studentId: 'R999',
    todayYmd: '2026-12-05',
    academicYearId: 'ay-1',
    hasCompletedHifz: false,
    lifetimeNewLogs: [],
    exams: [],
    toDateKeyFn: v => String(v || '').slice(0, 10),
    loadMonthlyReports: async (month) => ({
      reports: month === '2026-11'
        ? [{ adm_no: 'R999', name: 'Test Student', totalPoints: 108.4, grade: 'O' }]
        : [],
    }),
  });
  assert.equal(combinedBadges.some(b => b.id === 'top10-2026-11'), true);
  assert.equal(combinedBadges.some(b => b.id === 'grade-o-2026-11' && b.ribbon === 'OUTSTANDING'), true);

  console.log('parent-badges.test.ts: ALL PASSED');
}

runTests().catch(err => {
  console.error(err);
  process.exit(1);
});

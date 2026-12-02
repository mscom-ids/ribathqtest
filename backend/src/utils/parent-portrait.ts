import { countCompletedJuz } from './quran-juz';

// Used only by the portrait endpoint, after the roster has been scoped to the parent.
export const parentPortraitVerses = `CASE
    WHEN COALESCE(hp.hifz_stage = 'HAFIZ_REVISION', hp.completed_hifz, false) THEN NULL
    ELSE (SELECT jsonb_agg(jsonb_build_array(hl.surah_name, hl.start_v, hl.end_v))
          FROM hifz_logs hl
          WHERE hl.student_id = s.adm_no AND hl.mode = 'New Verses' AND hl.deleted_at IS NULL)
    END AS memorized_verses`;

export function parentPortrait<T extends { is_hafiz: boolean; memorized_verses?: [string, number, number][] | null }>(
    { memorized_verses, ...student }: T
) {
    const completed_juz = student.is_hafiz ? 30 : countCompletedJuz((memorized_verses ?? []).map(
        ([surah_name, start_v, end_v]) => ({ surah_name, start_v, end_v })
    ));
    return { ...student, completed_juz, is_hafiz: completed_juz === 30 };
}

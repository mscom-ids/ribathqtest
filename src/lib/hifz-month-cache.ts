// Shared in-memory cache for student Hifz monthly registers with prefix invalidation.
// Kept separate from HifzMonthlyRegister so form pages can invalidate without pulling the modal bundle.

const hifzMonthCache = new Map<string, unknown>();

export function getCachedHifzMonth<T>(studentAdmNo: string, month: string): T | undefined {
  return hifzMonthCache.get(`${studentAdmNo}:${month}`) as T | undefined;
}

export function setCachedHifzMonth(studentAdmNo: string, month: string, data: unknown): void {
  if (!studentAdmNo || !month) return;
  hifzMonthCache.set(`${studentAdmNo}:${month}`, data);
}

export function invalidateHifzMonthCache(studentAdmNo?: string, month?: string): void {
  if (!studentAdmNo) {
    hifzMonthCache.clear();
    return;
  }
  if (month) {
    hifzMonthCache.delete(`${studentAdmNo}:${month}`);
    return;
  }
  const prefix = `${studentAdmNo}:`;
  for (const key of hifzMonthCache.keys()) {
    if (key.startsWith(prefix)) {
      hifzMonthCache.delete(key);
    }
  }
}

export const CHANGES_REQUESTED_PREFIX = '[CHANGES_REQUESTED]';
export const TIMES_ADJUSTED_PREFIX = '[TIMES_ADJUSTED]';

export type LeaveReviewMeta = {
  review_state: 'changes_requested' | 'times_adjusted' | null;
  review_note: string | null;
  clean_remarks: string | null;
};

export function parseLeaveReviewMetadata(rawRemarks?: string | null): LeaveReviewMeta {
  const raw = String(rawRemarks || '').trim();
  if (!raw) {
    return { review_state: null, review_note: null, clean_remarks: null };
  }

  for (const [prefix, state] of [
    [CHANGES_REQUESTED_PREFIX, 'changes_requested'],
    [TIMES_ADJUSTED_PREFIX, 'times_adjusted'],
  ] as const) {
    if (raw.startsWith(prefix)) {
      const rest = raw.slice(prefix.length).trim();
      const [firstLine, ...otherLines] = rest.split('\n');
      const note = firstLine?.trim() || null;
      const tail = otherLines.join('\n').trim() || null;
      return {
        review_state: state,
        review_note: note,
        clean_remarks: tail,
      };
    }
  }

  return {
    review_state: null,
    review_note: null,
    clean_remarks: raw,
  };
}

export function formatLeaveRemarksWithTag(
  prefix: typeof CHANGES_REQUESTED_PREFIX | typeof TIMES_ADJUSTED_PREFIX,
  note: string,
  existingRemarks?: string | null,
): string {
  const cleanExisting = parseLeaveReviewMetadata(existingRemarks).clean_remarks;
  const header = `${prefix} ${note.trim()}`.trim();
  return cleanExisting ? `${header}\n${cleanExisting}` : header;
}

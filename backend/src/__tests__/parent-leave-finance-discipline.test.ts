import assert from 'node:assert/strict';
import {
  CHANGES_REQUESTED_PREFIX,
  TIMES_ADJUSTED_PREFIX,
  formatLeaveRemarksWithTag,
  parseLeaveReviewMetadata,
} from '../utils/leave-review.utils';
import { emitParentStudentUpdate } from '../services/parent-realtime.service';
import { emitStaffLeaveEvent } from '../services/staff-leave-realtime.service';

async function runTests() {
  // 1. Leave review metadata tag formatting & parsing
  const emptyMeta = parseLeaveReviewMetadata(null);
  assert.equal(emptyMeta.review_state, null);
  assert.equal(emptyMeta.review_note, null);
  assert.equal(emptyMeta.clean_remarks, null);

  const plainMeta = parseLeaveReviewMetadata('Family wedding in Calicut');
  assert.equal(plainMeta.review_state, null);
  assert.equal(plainMeta.review_note, null);
  assert.equal(plainMeta.clean_remarks, 'Family wedding in Calicut');

  const reqFormatted = formatLeaveRemarksWithTag(
    CHANGES_REQUESTED_PREFIX,
    'Please update return time before 6 PM',
    'Family wedding in Calicut',
  );
  const reqParsed = parseLeaveReviewMetadata(reqFormatted);
  assert.equal(reqParsed.review_state, 'changes_requested');
  assert.equal(reqParsed.review_note, 'Please update return time before 6 PM');
  assert.equal(reqParsed.clean_remarks, 'Family wedding in Calicut');

  const adjFormatted = formatLeaveRemarksWithTag(
    TIMES_ADJUSTED_PREFIX,
    'Return time set to 5:30 PM',
    reqFormatted,
  );
  const adjParsed = parseLeaveReviewMetadata(adjFormatted);
  assert.equal(adjParsed.review_state, 'times_adjusted');
  assert.equal(adjParsed.review_note, 'Return time set to 5:30 PM');
  // Re-tagging strips the prior tag line rather than duplicating prefixes.
  assert.equal(adjParsed.clean_remarks, 'Family wedding in Calicut');

  // 2. Parent & staff realtime event emitters handle finance / discipline / leave without throwing
  assert.doesNotThrow(() => {
    emitParentStudentUpdate({
      studentId: 'r399',
      type: 'finance',
      screen: 'finance',
      title: 'Fee Payment Recorded',
      body: 'Receipt #REC-102 for INR 3000',
    });
    emitParentStudentUpdate({
      studentId: 'r399',
      type: 'discipline',
      screen: 'discipline',
      title: 'Disciplinary Notice',
      body: 'New notice shared for acknowledgement',
    });
    emitStaffLeaveEvent({
      type: 'leave_request_created',
      leaveId: 'leave-1',
      studentId: 'r399',
      studentName: 'Muhammed Sabeeh',
      status: 'pending',
      mentorIds: ['M001'],
      title: 'New Out-Campus Leave Request',
      body: 'Parent submitted leave request',
    });
  });

  console.log('parent-leave-finance-discipline.test.ts passed');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});

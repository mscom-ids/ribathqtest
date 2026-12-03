import assert from 'node:assert/strict';
import type { Messaging } from 'firebase-admin/messaging';
import { db } from '../config/db';
import {
  ParentMobileError,
  parseParentDeviceInput,
} from '../services/parent-mobile.service';
import {
  getFcmStatus,
  notifyParentsAttendanceMarked,
  notifyParentsExamFinalized,
  notifyParentsLeaveMovement,
  sendParentPushMessages,
} from '../services/parent-push.service';

async function runTests() {
  // 1. parseParentDeviceInput validates required installation_id and cleans fields
  const parsed = parseParentDeviceInput({
    device: {
      installation_id: 'install-abc-123',
      platform: 'IOS',
      device_name: '  iPhone 15  ',
      app_version: '1.0.0+1',
      os_version: '18.1',
      push_token: '  fcm-token-xyz  ',
    },
  });
  assert.equal(parsed.installationId, 'install-abc-123');
  assert.equal(parsed.platform, 'ios');
  assert.equal(parsed.deviceName, 'iPhone 15');
  assert.equal(parsed.pushToken, 'fcm-token-xyz');

  assert.throws(
    () => parseParentDeviceInput({ device: { platform: 'android' } }),
    (err: unknown) => err instanceof ParentMobileError && err.status === 400,
  );

  // 2. Unconfigured Firebase fails open gracefully without crashing server
  const status = getFcmStatus();
  assert.equal(status.configured, false);
  assert.ok(typeof status.reason === 'string' && status.reason.length > 0);

  const originalQuery = db.query.bind(db);
  let queryCalls = 0;
  (db as any).query = async () => {
    queryCalls += 1;
    return { rows: [] };
  };

  try {
    const emptySend = await sendParentPushMessages([
      {
        studentId: 'R101',
        title: 'Test',
        body: 'Body',
      },
    ]);
    assert.deepEqual(emptySend, { configured: false, sent: 0, failed: 0 });
    assert.equal(queryCalls, 0);

    await notifyParentsAttendanceMarked({
      date: '2026-12-03',
      scheduleId: 'sched-1',
      marks: [{ studentId: 'R101', status: 'Absent' }],
    });
    await notifyParentsLeaveMovement({
      studentIds: ['R101'],
      event: 'student_exit',
    });
    await notifyParentsExamFinalized({
      examId: 'exam-1',
      examTitle: 'Half Yearly',
      studentIds: ['R101'],
    });
    assert.equal(queryCalls, 0);
  } finally {
    (db as any).query = originalQuery;
  }

  // 3. Test token resolution + multicast + stale token cleanup via injected messaging stub
  const sqlCalls: Array<{ sql: string; params: any[] }> = [];
  const sentPayloads: any[] = [];

  (db as any).query = async (sql: string, params: any[] = []) => {
    sqlCalls.push({ sql, params });
    if (sql.includes('FROM parent_devices pd')) {
      return {
        rows: [
          { student_id: 'R101', push_token: 'valid-token-1' },
          { student_id: 'R101', push_token: 'stale-token-2' },
        ],
      };
    }
    return { rows: [] };
  };

  const fakeMessaging: Pick<Messaging, 'sendEachForMulticast'> = {
    sendEachForMulticast: async (payload: any) => {
      sentPayloads.push(payload);
      return {
        successCount: 1,
        failureCount: 1,
        responses: [
          { success: true, messageId: 'msg-1' },
          {
            success: false,
            error: {
              code: 'messaging/registration-token-not-registered',
              message: 'Not registered',
              toJSON: () => ({}),
            } as any,
          },
        ],
      };
    },
  };

  try {
    const res = await sendParentPushMessages(
      [
        {
          studentId: 'R101',
          title: 'Exam Results Published',
          body: 'Half Yearly results are live.',
          data: { type: 'exam', screen: 'exams' },
        },
      ],
      fakeMessaging,
    );

    assert.deepEqual(res, { configured: true, sent: 1, failed: 1 });
    assert.equal(sentPayloads.length, 1);
    assert.deepEqual(sentPayloads[0].tokens, ['valid-token-1', 'stale-token-2']);
    assert.equal(
      sentPayloads[0].android.notification.channelId,
      'ribath_parent_updates',
    );

    const clearCall = sqlCalls.find(c => c.sql.includes('SET push_token = NULL'));
    assert.ok(clearCall, 'Expected stale push token cleanup query');
    assert.deepEqual(clearCall!.params[0], ['stale-token-2']);
  } finally {
    (db as any).query = originalQuery;
  }

  console.log('parent-mobile-push.test.ts: ALL PASSED');
}

runTests().catch(err => {
  console.error(err);
  process.exit(1);
});

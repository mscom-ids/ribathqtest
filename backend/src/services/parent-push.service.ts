import fs from 'node:fs';
import { App, cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getMessaging, type Messaging, type SendResponse } from 'firebase-admin/messaging';
import { db } from '../config/db';

let initializedApp: App | null = null;
let initAttempted = false;
let initErrorReason: string | null = null;

function loadServiceAccount(): ServiceAccount | null {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson) {
    try {
      const jsonText = rawJson.startsWith('{')
        ? rawJson
        : Buffer.from(rawJson, 'base64').toString('utf8');
      return JSON.parse(jsonText) as ServiceAccount;
    } catch {
      initErrorReason = 'Invalid FIREBASE_SERVICE_ACCOUNT_JSON format';
      return null;
    }
  }

  const filePath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH?.trim();
  if (filePath && fs.existsSync(filePath)) {
    try {
      return JSON.parse(fs.readFileSync(filePath, 'utf8')) as ServiceAccount;
    } catch {
      initErrorReason = 'Could not read FIREBASE_SERVICE_ACCOUNT_PATH';
      return null;
    }
  }

  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n').trim();
  if (projectId && clientEmail && privateKey) {
    return {
      projectId,
      clientEmail,
      privateKey,
    };
  }

  initErrorReason = 'Firebase service account environment variables are not configured';
  return null;
}

export function getFirebaseMessaging(): Messaging | null {
  if (initializedApp) return getMessaging(initializedApp);
  if (initAttempted) return null;
  initAttempted = true;

  const existingApps = getApps();
  if (existingApps.length > 0) {
    initializedApp = existingApps[0]!;
    initErrorReason = null;
    return getMessaging(initializedApp);
  }

  const serviceAccount = loadServiceAccount();
  if (!serviceAccount) {
    console.info(`[FCM] Disabled: ${initErrorReason}`);
    return null;
  }

  try {
    initializedApp = initializeApp({
      credential: cert(serviceAccount),
    });
    initErrorReason = null;
    return getMessaging(initializedApp);
  } catch (error: any) {
    initErrorReason = error?.message || 'Failed to initialize firebase-admin';
    console.warn('[FCM] Initialization failed:', initErrorReason);
    return null;
  }
}

export function getFcmStatus() {
  const messaging = getFirebaseMessaging();
  return {
    configured: Boolean(messaging),
    reason: messaging ? null : initErrorReason,
  };
}

export type PushStudentMessage = {
  studentId: string;
  title: string;
  body: string;
  data?: Record<string, string>;
};

const INVALID_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

async function clearStalePushTokens(tokens: string[]) {
  if (!tokens.length) return;
  try {
    await db.query(
      `UPDATE parent_devices
       SET push_token = NULL
       WHERE push_token = ANY($1::text[])`,
      [tokens],
    );
  } catch (error: any) {
    console.warn('[FCM] Failed clearing stale push tokens:', error?.message || error);
  }
}

/** Resolve active FCM tokens across both single-student logins and multi-child guardian accounts. */
export async function sendParentPushMessages(
  messages: PushStudentMessage[],
  messagingOverride?: Pick<Messaging, 'sendEachForMulticast'>,
) {
  const messaging = messagingOverride ?? getFirebaseMessaging();
  if (!messages.length) return { configured: Boolean(messaging), sent: 0, failed: 0 };
  if (!messaging) return { configured: false, sent: 0, failed: 0 };

  const uniqueStudentIds = Array.from(new Set(messages.map(m => m.studentId).filter(Boolean)));
  if (!uniqueStudentIds.length) return { configured: true, sent: 0, failed: 0 };

  const tokenRows = await db.query(
    `SELECT DISTINCT
            pd.push_token,
            COALESCE(pd.student_id, gs.student_id) AS student_id
     FROM parent_devices pd
     LEFT JOIN parent_guardian_students gs
       ON gs.guardian_id = pd.guardian_id
      AND gs.student_id = ANY($1::text[])
     LEFT JOIN parent_guardians g
       ON g.id = pd.guardian_id
     WHERE pd.revoked_at IS NULL
       AND pd.push_token IS NOT NULL
       AND pd.push_token <> ''
       AND (
         pd.student_id = ANY($1::text[])
         OR (pd.guardian_id IS NOT NULL AND gs.student_id IS NOT NULL AND g.password_hash IS NOT NULL)
       )`,
    [uniqueStudentIds],
  );

  if (!tokenRows.rows.length) {
    return { configured: true, sent: 0, failed: 0 };
  }

  const tokensByStudent = new Map<string, string[]>();
  for (const row of tokenRows.rows) {
    const sid = String(row.student_id || '');
    const token = String(row.push_token || '');
    if (!sid || !token) continue;
    const list = tokensByStudent.get(sid) || [];
    if (!list.includes(token)) list.push(token);
    tokensByStudent.set(sid, list);
  }

  let sent = 0;
  let failed = 0;
  const staleTokens = new Set<string>();

  for (const msg of messages) {
    const tokens = tokensByStudent.get(msg.studentId) || [];
    if (!tokens.length) continue;

    const payloadData: Record<string, string> = {
      student_id: msg.studentId,
      ...(msg.data || {}),
    };

    for (let i = 0; i < tokens.length; i += 500) {
      const batch = tokens.slice(i, i + 500);
      const response = await messaging.sendEachForMulticast({
        tokens: batch,
        notification: {
          title: msg.title,
          body: msg.body,
        },
        data: payloadData,
        android: {
          priority: 'high',
          notification: {
            channelId: 'ribath_parent_updates',
            sound: 'default',
          },
        },
        apns: {
          payload: {
            aps: {
              sound: 'default',
              contentAvailable: true,
            },
          },
        },
      });
      sent += response.successCount;
      failed += response.failureCount;

      response.responses.forEach((item: SendResponse, index: number) => {
        if (!item.success && item.error && INVALID_TOKEN_CODES.has(item.error.code)) {
          staleTokens.add(batch[index]);
        }
      });
    }
  }

  if (staleTokens.size > 0) {
    await clearStalePushTokens(Array.from(staleTokens));
  }

  return { configured: true, sent, failed };
}

export async function notifyParentsAttendanceMarked(options: {
  date: string;
  scheduleId: string;
  marks: Array<{ studentId: string; status: string }>;
}) {
  if (!options.marks.length || !getFirebaseMessaging()) return;
  const studentIds = Array.from(new Set(options.marks.map(m => m.studentId)));
  const [studentsRes, scheduleRes] = await Promise.all([
    db.query(`SELECT adm_no, name FROM students WHERE adm_no = ANY($1::text[])`, [studentIds]),
    db.query(`SELECT name FROM attendance_schedules WHERE id = $1 LIMIT 1`, [options.scheduleId]),
  ]);

  const names = new Map<string, string>(studentsRes.rows.map((r: any) => [r.adm_no, r.name]));
  const sessionName = String(scheduleRes.rows[0]?.name || 'Class session');

  const messages: PushStudentMessage[] = options.marks.map(mark => {
    const studentName = names.get(mark.studentId) || mark.studentId;
    return {
      studentId: mark.studentId,
      title: `Attendance: ${mark.status}`,
      body: `${studentName} was marked ${mark.status} for ${sessionName} on ${options.date}.`,
      data: {
        type: 'attendance',
        screen: 'attendance',
        student_id: mark.studentId,
        date: options.date,
        status: mark.status,
      },
    };
  });

  await sendParentPushMessages(messages);
}

export async function notifyParentsLeaveMovement(options: {
  studentIds: string[];
  event: 'student_exit' | 'student_return' | 'leave_requested' | 'leave_approved';
  timestamp?: string;
}) {
  const uniqueIds = Array.from(new Set(options.studentIds.filter(Boolean)));
  if (!uniqueIds.length || !getFirebaseMessaging()) return;

  const studentsRes = await db.query(`SELECT adm_no, name FROM students WHERE adm_no = ANY($1::text[])`, [uniqueIds]);
  const names = new Map<string, string>(studentsRes.rows.map((r: any) => [r.adm_no, r.name]));

  const label = options.event === 'student_exit'
    ? 'Campus Exit Recorded'
    : options.event === 'student_return'
      ? 'Campus Return Recorded'
      : options.event === 'leave_approved'
        ? 'Leave Request Approved'
        : 'Leave Update';

  const actionText = options.event === 'student_exit'
    ? 'checked out from campus'
    : options.event === 'student_return'
      ? 'returned safely to campus'
      : options.event === 'leave_approved'
        ? 'had a leave request approved'
        : 'has a campus leave update';

  const messages: PushStudentMessage[] = uniqueIds.map(studentId => {
    const studentName = names.get(studentId) || studentId;
    return {
      studentId,
      title: label,
      body: `${studentName} ${actionText}.`,
      data: {
        type: 'leave',
        screen: 'home',
        event: options.event,
        student_id: studentId,
        ...(options.timestamp ? { timestamp: options.timestamp } : {}),
      },
    };
  });

  await sendParentPushMessages(messages);
}

export async function notifyParentsExamFinalized(options: {
  examId: string;
  examTitle: string;
  studentIds: string[];
}) {
  const uniqueIds = Array.from(new Set(options.studentIds.filter(Boolean)));
  if (!uniqueIds.length || !getFirebaseMessaging()) return;

  const messages: PushStudentMessage[] = uniqueIds.map(studentId => ({
    studentId,
    title: 'Exam Results Published',
    body: `Finalized results for ${options.examTitle} are now available.`,
    data: {
      type: 'exam',
      screen: 'exams',
      exam_id: options.examId,
      student_id: studentId,
    },
  }));

  await sendParentPushMessages(messages);
}

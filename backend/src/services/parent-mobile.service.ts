import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { db } from '../config/db';
import { getGuardianChildren, type GuardianSession } from '../controllers/guardian.controller';
import { parentPortrait, parentPortraitVerses } from '../utils/parent-portrait';

const ACCESS_TTL_SECONDS = 24 * 60 * 60; // 24 hours (auto-refreshed with 90-day refresh token)
const REFRESH_TTL_DAYS = 90;
const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._@+-]{2,79}$/;

export class ParentMobileError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

export type ParentDeviceInput = {
  installationId: string;
  platform: 'android' | 'ios' | 'web';
  deviceName: string | null;
  appVersion: string | null;
  osVersion: string | null;
  pushToken: string | null;
};

export function parseParentDeviceInput(body: any): ParentDeviceInput {
  const source = body?.device && typeof body.device === 'object' ? body.device : body || {};
  const installationId = String(source.installation_id || source.installationId || '').trim();
  const rawPlatform = String(source.platform || 'android').trim().toLowerCase();
  const platform = rawPlatform === 'ios' || rawPlatform === 'web' ? rawPlatform : 'android';
  if (!installationId || installationId.length > 160) {
    throw new ParentMobileError(400, 'Device installation_id is required.');
  }
  const cleanOpt = (val: unknown, max: number) => {
    if (typeof val !== 'string') return null;
    const trimmed = val.trim();
    return trimmed ? trimmed.slice(0, max) : null;
  };
  return {
    installationId,
    platform,
    deviceName: cleanOpt(source.device_name || source.deviceName, 120),
    appVersion: cleanOpt(source.app_version || source.appVersion, 40),
    osVersion: cleanOpt(source.os_version || source.osVersion, 40),
    pushToken: cleanOpt(source.push_token || source.pushToken, 512),
  };
}

function hashToken(token: string) {
  return crypto.createHash('sha256').update(token, 'utf8').digest();
}

function makeRefreshToken() {
  return crypto.randomBytes(48).toString('base64url');
}

function jwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is required');
  return secret;
}

function signStudentToken(student: { adm_no: string; name: string }, deviceId: string) {
  return jwt.sign(
    {
      id: `parent:${student.adm_no}`,
      role: 'parent',
      studentId: student.adm_no,
      name: student.name,
      deviceId,
      token_use: 'parent_mobile',
    },
    jwtSecret(),
    { expiresIn: ACCESS_TTL_SECONDS },
  );
}

function signGuardianToken(guardian: { id: string; name: string; session_version: number }, deviceId: string) {
  return jwt.sign(
    {
      id: `guardian:${guardian.id}`,
      role: 'parent',
      name: guardian.name,
      guardianId: guardian.id,
      guardianVersion: guardian.session_version,
      deviceId,
      token_use: 'parent_mobile',
    },
    jwtSecret(),
    { expiresIn: ACCESS_TTL_SECONDS },
  );
}

function normalizeDob(rawDob: unknown): string {
  const text = String(rawDob || '').trim();
  const slashMatch = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const compactMatch = !slashMatch ? text.match(/^(\d{2})(\d{2})(\d{4})$/) : null;
  const iso = slashMatch
    ? `${slashMatch[3]}-${slashMatch[2].padStart(2, '0')}-${slashMatch[1].padStart(2, '0')}`
    : compactMatch
      ? `${compactMatch[3]}-${compactMatch[2]}-${compactMatch[1]}`
      : text;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    throw new ParentMobileError(400, 'Date of birth must be in DD/MM/YYYY format');
  }
  const [y, m, d] = iso.split('-').map(Number);
  const parsed = new Date(y, m - 1, d);
  if (parsed.getFullYear() !== y || parsed.getMonth() !== m - 1 || parsed.getDate() !== d) {
    throw new ParentMobileError(400, 'Date of birth must be a valid date in DD/MM/YYYY format');
  }
  return iso;
}

async function upsertParentDevice(
  owner: { studentId?: string; guardianId?: string },
  device: ParentDeviceInput,
  issueRefresh: boolean,
) {
  const client = await db.getClient();
  const refreshToken = issueRefresh ? makeRefreshToken() : null;
  const refreshHash = refreshToken ? hashToken(refreshToken) : null;
  const refreshExpiresAt = issueRefresh
    ? new Date(Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000)
    : null;

  try {
    await client.query('BEGIN');
    if (device.pushToken) {
      await client.query(
        `UPDATE parent_devices
         SET push_token = NULL
         WHERE push_token = $1
           AND NOT (
             installation_id = $2
             AND (($3::text IS NOT NULL AND student_id = $3) OR ($4::uuid IS NOT NULL AND guardian_id = $4))
           )`,
        [device.pushToken, device.installationId, owner.studentId || null, owner.guardianId || null],
      );
    }

    const row = owner.studentId
      ? (await client.query(
          `INSERT INTO parent_devices (
             student_id, installation_id, platform, device_name, app_version, os_version,
             push_token, refresh_token_hash, refresh_expires_at, revoked_at, last_seen_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NULL, now())
           ON CONFLICT (student_id, installation_id) WHERE student_id IS NOT NULL
           DO UPDATE SET
             platform = EXCLUDED.platform,
             device_name = COALESCE(EXCLUDED.device_name, parent_devices.device_name),
             app_version = COALESCE(EXCLUDED.app_version, parent_devices.app_version),
             os_version = COALESCE(EXCLUDED.os_version, parent_devices.os_version),
             push_token = COALESCE(EXCLUDED.push_token, parent_devices.push_token),
             refresh_token_hash = COALESCE(EXCLUDED.refresh_token_hash, parent_devices.refresh_token_hash),
             refresh_expires_at = COALESCE(EXCLUDED.refresh_expires_at, parent_devices.refresh_expires_at),
             revoked_at = NULL,
             last_seen_at = now()
           RETURNING id`,
          [
            owner.studentId,
            device.installationId,
            device.platform,
            device.deviceName,
            device.appVersion,
            device.osVersion,
            device.pushToken,
            refreshHash,
            refreshExpiresAt,
          ],
        )).rows[0]
      : (await client.query(
          `INSERT INTO parent_devices (
             guardian_id, installation_id, platform, device_name, app_version, os_version,
             push_token, refresh_token_hash, refresh_expires_at, revoked_at, last_seen_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NULL, now())
           ON CONFLICT (guardian_id, installation_id) WHERE guardian_id IS NOT NULL
           DO UPDATE SET
             platform = EXCLUDED.platform,
             device_name = COALESCE(EXCLUDED.device_name, parent_devices.device_name),
             app_version = COALESCE(EXCLUDED.app_version, parent_devices.app_version),
             os_version = COALESCE(EXCLUDED.os_version, parent_devices.os_version),
             push_token = COALESCE(EXCLUDED.push_token, parent_devices.push_token),
             refresh_token_hash = COALESCE(EXCLUDED.refresh_token_hash, parent_devices.refresh_token_hash),
             refresh_expires_at = COALESCE(EXCLUDED.refresh_expires_at, parent_devices.refresh_expires_at),
             revoked_at = NULL,
             last_seen_at = now()
           RETURNING id`,
          [
            owner.guardianId,
            device.installationId,
            device.platform,
            device.deviceName,
            device.appVersion,
            device.osVersion,
            device.pushToken,
            refreshHash,
            refreshExpiresAt,
          ],
        )).rows[0];

    await client.query('COMMIT');
    return { deviceId: String(row.id), refreshToken };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function loginStudentParentMobile(body: any) {
  const admissionNo = String(body?.admission_no || body?.admissionNo || '').trim();
  if (!admissionNo || !body?.dob) {
    throw new ParentMobileError(400, 'Admission number and date of birth are required');
  }
  const dob = normalizeDob(body.dob);
  const device = parseParentDeviceInput(body);

  const result = await db.query(
    `SELECT s.adm_no, s.name, s.photo_url, s.batch_year, s.standard, s.hifz_standard, s.status,
            COALESCE(hp.hifz_stage = 'HAFIZ_REVISION', hp.completed_hifz, false) AS is_hafiz,
            ${parentPortraitVerses}
     FROM students s
     LEFT JOIN student_hifz_profiles hp ON hp.student_id = s.adm_no
     WHERE LOWER(TRIM(s.adm_no)) = LOWER(TRIM($1))
       AND s.dob::date = $2::date
     LIMIT 1`,
    [admissionNo, dob],
  );

  const student = result.rows[0];
  if (!student) throw new ParentMobileError(401, 'Invalid admission number or date of birth');
  if (String(student.status || '').toLowerCase() !== 'active') {
    throw new ParentMobileError(403, 'This student account is not active. Please contact the administration.');
  }

  const session = await upsertParentDevice({ studentId: student.adm_no }, device, true);
  const accessToken = signStudentToken(student, session.deviceId);
  const portrait = parentPortrait(student);

  return {
    success: true,
    device_id: session.deviceId,
    access_token: accessToken,
    refresh_token: session.refreshToken,
    expires_in: ACCESS_TTL_SECONDS,
    user: {
      role: 'parent',
      mode: 'student',
      student_id: student.adm_no,
      name: student.name,
    },
    students: [portrait],
  };
}

export async function loginGuardianParentMobile(body: any) {
  const username = String(body?.username || '').trim().toLowerCase();
  const password = body?.password;
  if (!USERNAME_PATTERN.test(username) || typeof password !== 'string' || !password || Buffer.byteLength(password) > 72) {
    throw new ParentMobileError(400, 'Enter your guardian username and password.');
  }
  const device = parseParentDeviceInput(body);

  const result = await db.query(
    `SELECT id, name, password_hash, session_version
     FROM parent_guardians
     WHERE username = $1
     LIMIT 1`,
    [username],
  );
  const account = result.rows[0];
  if (!account?.password_hash || !(await bcrypt.compare(password, account.password_hash))) {
    throw new ParentMobileError(401, 'Incorrect guardian username or password.');
  }

  const session = await upsertParentDevice({ guardianId: account.id }, device, true);
  const accessToken = signGuardianToken(account, session.deviceId);
  const students = await getGuardianChildren({ guardianId: account.id, guardianVersion: account.session_version }, true);

  return {
    success: true,
    device_id: session.deviceId,
    access_token: accessToken,
    refresh_token: session.refreshToken,
    expires_in: ACCESS_TTL_SECONDS,
    user: {
      role: 'parent',
      mode: 'guardian',
      guardian_id: account.id,
      name: account.name,
    },
    students: students || [],
  };
}

export async function refreshParentMobileToken(body: any) {
  const deviceId = String(body?.device_id || body?.deviceId || '').trim();
  const refreshToken = String(body?.refresh_token || body?.refreshToken || '').trim();
  const pushToken = typeof body?.push_token === 'string' && body.push_token.trim()
    ? body.push_token.trim().slice(0, 512)
    : null;
  if (!deviceId || !refreshToken) {
    throw new ParentMobileError(400, 'device_id and refresh_token are required.');
  }

  const client = await db.getClient();
  const nextRefresh = makeRefreshToken();
  const nextHash = hashToken(nextRefresh);
  const nextExpires = new Date(Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000);

  try {
    await client.query('BEGIN');
    const rowRes = await client.query(
      `SELECT pd.*,
              s.adm_no AS active_student_id, s.name AS student_name, s.status AS student_status,
              g.id AS active_guardian_id, g.name AS guardian_name, g.session_version AS guardian_version, g.password_hash AS guardian_password_hash
       FROM parent_devices pd
       LEFT JOIN students s ON s.adm_no = pd.student_id
       LEFT JOIN parent_guardians g ON g.id = pd.guardian_id
       WHERE pd.id = $1::uuid
       FOR UPDATE OF pd`,
      [deviceId],
    );
    const device = rowRes.rows[0];
    if (!device || device.revoked_at || !device.refresh_token_hash || !device.refresh_expires_at) {
      throw new ParentMobileError(401, 'Session expired. Please sign in again.');
    }
    if (new Date(device.refresh_expires_at) <= new Date()) {
      throw new ParentMobileError(401, 'Session expired. Please sign in again.');
    }
    const providedHash = hashToken(refreshToken);
    if (!crypto.timingSafeEqual(Buffer.from(device.refresh_token_hash), providedHash)) {
      await client.query(`UPDATE parent_devices SET revoked_at = now(), push_token = NULL, refresh_token_hash = NULL WHERE id = $1`, [device.id]);
      await client.query('COMMIT');
      throw new ParentMobileError(401, 'Session invalid. Please sign in again.');
    }

    let accessToken: string;
    if (device.student_id) {
      if (!device.active_student_id || String(device.student_status || '').toLowerCase() !== 'active') {
        throw new ParentMobileError(403, 'This student account is no longer active.');
      }
      accessToken = signStudentToken({ adm_no: device.active_student_id, name: device.student_name }, String(device.id));
    } else if (device.guardian_id) {
      if (!device.active_guardian_id || !device.guardian_password_hash) {
        throw new ParentMobileError(401, 'Guardian account unavailable. Please sign in again.');
      }
      accessToken = signGuardianToken(
        { id: device.active_guardian_id, name: device.guardian_name, session_version: device.guardian_version },
        String(device.id),
      );
    } else {
      throw new ParentMobileError(401, 'Invalid device owner.');
    }

    await client.query(
      `UPDATE parent_devices
       SET refresh_token_hash = $2,
           refresh_expires_at = $3,
           push_token = COALESCE($4, push_token),
           last_seen_at = now()
       WHERE id = $1`,
      [device.id, nextHash, nextExpires, pushToken],
    );
    await client.query('COMMIT');

    return {
      success: true,
      device_id: String(device.id),
      access_token: accessToken,
      refresh_token: nextRefresh,
      expires_in: ACCESS_TTL_SECONDS,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function registerAuthenticatedParentDevice(
  owner: { studentId?: string | null; guardian?: GuardianSession | null },
  body: any,
) {
  const device = parseParentDeviceInput(body);
  if (owner.guardian) {
    return upsertParentDevice({ guardianId: owner.guardian.guardianId }, device, false);
  }
  if (owner.studentId) {
    return upsertParentDevice({ studentId: owner.studentId }, device, false);
  }
  throw new ParentMobileError(401, 'Unauthorized parent session');
}

export async function revokeParentDevice(
  owner: { studentId?: string | null; guardian?: GuardianSession | null; deviceId?: string | null },
  installationId?: string | null,
) {
  if (owner.guardian) {
    await db.query(
      `UPDATE parent_devices
       SET revoked_at = now(), push_token = NULL, refresh_token_hash = NULL
       WHERE guardian_id = $1
         AND ($2::text IS NOT NULL AND installation_id = $2 OR $3::uuid IS NOT NULL AND id = $3::uuid)`,
      [owner.guardian.guardianId, installationId || null, owner.deviceId || null],
    );
    return;
  }
  if (owner.studentId) {
    await db.query(
      `UPDATE parent_devices
       SET revoked_at = now(), push_token = NULL, refresh_token_hash = NULL
       WHERE student_id = $1
         AND ($2::text IS NOT NULL AND installation_id = $2 OR $3::uuid IS NOT NULL AND id = $3::uuid)`,
      [owner.studentId, installationId || null, owner.deviceId || null],
    );
  }
}

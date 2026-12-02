import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcrypt';
import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { db } from '../config/db';
import { parentPortrait, parentPortraitVerses } from '../utils/parent-portrait';

const SESSION_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const USERNAME = /^[a-z0-9][a-z0-9._@+-]{2,79}$/;
const UUID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

export type GuardianSession = { guardianId: string; guardianVersion: number };

export function getGuardianSession(req: Request): GuardianSession | null {
    const user = (req as Request & { user?: Partial<GuardianSession> }).user;
    return typeof user?.guardianId === 'string' && Number.isInteger(user.guardianVersion)
        ? { guardianId: user.guardianId, guardianVersion: user.guardianVersion! }
        : null;
}

export async function getGuardianChildren(session: GuardianSession, includeProgress = false) {
    const result = await db.query(
        `SELECT s.adm_no, s.name, s.standard, s.hifz_standard, s.photo_url,
                COALESCE(hp.hifz_stage = 'HAFIZ_REVISION', hp.completed_hifz, false) AS is_hafiz
                ${includeProgress ? `, ${parentPortraitVerses}` : ''}
         FROM parent_guardians g
         LEFT JOIN parent_guardian_students gs ON gs.guardian_id = g.id
         LEFT JOIN students s ON s.adm_no = gs.student_id AND s.status = 'active'
         LEFT JOIN student_hifz_profiles hp ON hp.student_id = s.adm_no
         WHERE g.id = $1 AND g.session_version = $2 AND g.password_hash IS NOT NULL
         ORDER BY s.name, s.adm_no`,
        [session.guardianId, session.guardianVersion]
    );
    if (!result.rows.length) return null;
    const students = result.rows.filter(row => row.adm_no);
    return includeProgress ? students.map(parentPortrait) : students;
}

function setGuardianSession(res: Response, account: { id: string; name: string; session_version: number }) {
    const secret = process.env.JWT_SECRET;
    if (!secret) throw new Error('JWT_SECRET is required');
    const production = process.env.NODE_ENV === 'production';
    const token = jwt.sign({
        id: `guardian:${account.id}`, role: 'parent', name: account.name,
        guardianId: account.id, guardianVersion: account.session_version,
    }, secret, { expiresIn: '7d' });
    res.cookie('auth_token', token, { httpOnly: true, secure: production, sameSite: 'lax', maxAge: SESSION_AGE_MS, path: '/' });
    return res.json({ success: true, user: { name: account.name, role: 'parent' } });
}

const normalizeUsername = (value: unknown) => typeof value === 'string' ? value.trim().toLowerCase() : '';
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

function newInvitation() {
    const token = randomBytes(32).toString('base64url');
    return { token, digest: digest(token) };
}

export async function guardianLogin(req: Request, res: Response) {
    const username = normalizeUsername(req.body?.username);
    const password = req.body?.password;
    if (!USERNAME.test(username) || typeof password !== 'string' || !password || Buffer.byteLength(password) > 72) {
        return res.status(400).json({ success: false, error: 'Enter your guardian username and password.' });
    }
    const result = await db.query(
        `SELECT id, name, password_hash, session_version FROM parent_guardians WHERE username = $1`, [username]
    );
    const account = result.rows[0];
    if (!account?.password_hash || !(await bcrypt.compare(password, account.password_hash))) {
        return res.status(401).json({ success: false, error: 'Incorrect guardian username or password.' });
    }
    return setGuardianSession(res, account);
}

export async function redeemGuardianInvitation(req: Request, res: Response) {
    const { token, password } = req.body ?? {};
    const invalidInvite = () => res.status(400).json({ success: false, error: 'This invitation has expired or already been used. Ask the school office for a new one.' });
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return invalidInvite();
    if (typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password) > 72) {
        return res.status(400).json({ success: false, error: 'Choose a password with at least 12 characters and at most 72 bytes.' });
    }

    const inviteDigest = digest(token);
    const invite = await db.query(
        `SELECT id FROM parent_guardians WHERE invite_digest = $1 AND invite_expires_at > now()`, [inviteDigest]
    );
    if (!invite.rows.length) return invalidInvite();

    const passwordHash = await bcrypt.hash(password, 12);
    const activated = await db.query(
        `UPDATE parent_guardians
         SET password_hash = $2, invite_digest = NULL, invite_expires_at = NULL,
             session_version = session_version + 1
         WHERE invite_digest = $1 AND invite_expires_at > now()
         RETURNING id, name, session_version`,
        [inviteDigest, passwordHash]
    );
    if (!activated.rows.length) return invalidInvite();
    return setGuardianSession(res, activated.rows[0]);
}

export async function listGuardianAccess(_req: Request, res: Response) {
    const [guardians, students] = await Promise.all([
        db.query(`SELECT g.id, g.name, g.username, (g.password_hash IS NOT NULL) AS activated, g.invite_expires_at,
                    COALESCE(array_agg(gs.student_id ORDER BY gs.student_id) FILTER (WHERE gs.student_id IS NOT NULL), '{}') AS student_ids
                  FROM parent_guardians g LEFT JOIN parent_guardian_students gs ON gs.guardian_id = g.id
                  GROUP BY g.id ORDER BY g.name, g.username`),
        db.query(`SELECT adm_no, name, standard FROM students WHERE status = 'active' ORDER BY name, adm_no`),
    ]);
    return res.json({ success: true, guardians: guardians.rows, students: students.rows });
}

export async function saveGuardianAccess(req: Request, res: Response) {
    const id = req.params.id;
    if (id && (typeof id !== 'string' || !UUID.test(id))) {
        return res.status(404).json({ success: false, error: 'Guardian account not found.' });
    }
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const username = normalizeUsername(req.body?.username);
    const rawStudents: unknown = req.body?.student_ids;
    if (!Array.isArray(rawStudents) || !rawStudents.every(id => typeof id === 'string' && id.trim())) {
        return res.status(400).json({ success: false, error: 'Choose students from the roster.' });
    }
    const studentIds = [...new Set<string>(rawStudents)];
    if (!id && (!name || name.length > 120 || !USERNAME.test(username) || studentIds.length === 0)) {
        return res.status(400).json({ success: false, error: 'Enter a guardian name, a username of 3–80 letters, numbers or email characters, and at least one child.' });
    }

    const client = await db.getClient();
    try {
        await client.query('BEGIN');
        const active = await client.query(`SELECT adm_no FROM students WHERE adm_no = ANY($1::text[]) AND status = 'active'`, [studentIds]);
        if (active.rows.length !== studentIds.length) {
            await client.query('ROLLBACK');
            return res.status(400).json({ success: false, error: 'Select active students from the roster.' });
        }

        const invitation = id ? null : newInvitation();
        const account = invitation ? await client.query(
            `INSERT INTO parent_guardians (name, username, invite_digest, invite_expires_at)
             VALUES ($1, $2, $3, now() + interval '48 hours') RETURNING id, username, invite_expires_at`,
            [name, username, invitation.digest]
        ) : await client.query('SELECT id FROM parent_guardians WHERE id = $1 FOR UPDATE', [id]);

        const guardian = account.rows[0];
        if (!guardian) {
            await client.query('ROLLBACK');
            return res.status(404).json({ success: false, error: 'Guardian account not found.' });
        }
        await client.query('DELETE FROM parent_guardian_students WHERE guardian_id = $1 AND NOT (student_id = ANY($2::text[]))', [guardian.id, studentIds]);
        await client.query(
            `INSERT INTO parent_guardian_students (guardian_id, student_id)
             SELECT $1, student_id FROM unnest($2::text[]) AS ids(student_id) ON CONFLICT DO NOTHING`,
            [guardian.id, studentIds]
        );
        await client.query('COMMIT');
        return res.status(invitation ? 201 : 200).json({
            success: true, id: guardian.id,
            invitation: invitation ? { token: invitation.token, username: guardian.username, expires_at: guardian.invite_expires_at } : undefined,
        });
    } catch (error) {
        await client.query('ROLLBACK');
        if ((error as { code?: string }).code === '23505') {
            return res.status(409).json({ success: false, error: 'That guardian username is already in use.' });
        }
        throw error;
    } finally {
        client.release();
    }
}

export async function reissueGuardianInvitation(req: Request, res: Response) {
    const id = req.params.id;
    if (typeof id !== 'string' || !UUID.test(id)) {
        return res.status(404).json({ success: false, error: 'Guardian account not found.' });
    }
    const invitation = newInvitation();
    const updated = await db.query(
        `UPDATE parent_guardians SET invite_digest = $2, invite_expires_at = now() + interval '48 hours'
         WHERE id = $1 RETURNING username, invite_expires_at`,
        [id, invitation.digest]
    );
    const account = updated.rows[0];
    if (!account) return res.status(404).json({ success: false, error: 'Guardian account not found.' });
    return res.json({ success: true, invitation: { token: invitation.token, username: account.username, expires_at: account.invite_expires_at } });
}

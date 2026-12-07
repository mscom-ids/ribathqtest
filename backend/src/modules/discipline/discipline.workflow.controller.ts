import { Request, Response } from 'express';
import { db } from '../../config/db';
import { invalidateCacheByPrefix } from '../../utils/server-cache';
import { assertCanReportStudent, audit, changeStatus, resolveDisciplineActor } from './discipline.service';
import { PARENT_STATUSES } from './discipline.types';
import { cleanText, parseIncidentCreate } from './discipline.validation';
import { notifyParentsDisciplineNotice } from '../../services/parent-push.service';
import { emitParentStudentUpdate } from '../../services/parent-realtime.service';

function fail(res: Response, error: any, fallback: string) {
    const message = error?.message || fallback;
    const status = Number(error?.statusCode) || (/required|invalid|not found|only draft/i.test(message) ? 400 : 500);
    if (status === 500) console.error(`[discipline] ${fallback}:`, error);
    return res.status(status).json({ success: false, error: message });
}

const clearCache = () => invalidateCacheByPrefix('discipline:');

export async function updateDraftIncident(req: Request, res: Response) {
    const client = await db.getClient();
    try {
        const actor = await resolveDisciplineActor(req);
        const input = parseIncidentCreate({ ...req.body, save_as_draft: true });
        await client.query('BEGIN');
        const current = await client.query(
            `SELECT * FROM discipline_incidents WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`,
            [String(req.params.id)],
        );
        if (!current.rows[0]) throw new Error('Incident not found');
        if (current.rows[0].status !== 'draft') throw new Error('Only draft incidents can be edited');
        if (!actor.canReview && current.rows[0].reported_by !== actor.staffId) {
            await client.query('ROLLBACK');
            return res.status(403).json({ success: false, error: 'You can edit only your own draft reports' });
        }
        await assertCanReportStudent(actor, input.student_id, client);
        const updated = await client.query(
            `UPDATE discipline_incidents SET student_id=$2,category_id=$3,offence_type_id=$4,severity=$5,
             reported_at=$6,location=$7,hostel=$8,floor=$9,room_number=$10,
             class_name=$11,division=$12,short_description=$13,immediate_action=$14,student_position=$15,
             parent_notification_required=$16,parent_notification_status=CASE WHEN $16 THEN 'pending' ELSE 'not_required' END,
             private_staff_notes=$17,updated_at=now() WHERE id=$1 RETURNING *`,
            [String(req.params.id), input.student_id, input.category_id, input.offence_type_id, input.severity,
             input.reported_at, input.location, input.hostel, input.floor, input.room_number,
             input.class_name, input.division, input.short_description, input.immediate_action, input.student_position,
             input.parent_notification_required, input.private_staff_notes],
        );
        await client.query('DELETE FROM discipline_witnesses WHERE incident_id=$1', [String(req.params.id)]);
        await client.query('DELETE FROM discipline_evidence WHERE incident_id=$1', [String(req.params.id)]);
        for (const witness of input.witnesses || []) {
            await client.query('INSERT INTO discipline_witnesses(incident_id,name,details) VALUES($1,$2,$3)', [String(req.params.id), witness.name, witness.details]);
        }
        for (const evidence of input.evidence || []) {
            await client.query(`INSERT INTO discipline_evidence(incident_id,uploaded_by,file_name,file_url,mime_type,file_size,visibility)
                                VALUES($1,$2,$3,$4,$5,$6,$7)`, [String(req.params.id), actor.staffId, evidence.file_name, evidence.file_url, evidence.mime_type, evidence.file_size, evidence.visibility]);
        }
        await audit(client, { incidentId: String(req.params.id), studentId: input.student_id, actorId: actor.staffId, action: 'draft_updated', oldValue: current.rows[0], newValue: updated.rows[0], ipAddress: actor.ipAddress });
        await client.query('COMMIT'); clearCache();
        return res.json({ success: true, incident: updated.rows[0] });
    } catch (error) {
        await client.query('ROLLBACK');
        return fail(res, error, 'Failed to update draft');
    } finally { client.release(); }
}

export async function submitIncident(req: Request, res: Response) {
    const client = await db.getClient();
    try {
        const actor = await resolveDisciplineActor(req);
        await client.query('BEGIN');
        const current = await client.query('SELECT * FROM discipline_incidents WHERE id=$1 AND deleted_at IS NULL FOR UPDATE', [String(req.params.id)]);
        if (!current.rows[0]) throw new Error('Incident not found');
        if (current.rows[0].status !== 'draft') throw new Error('Only draft incidents can be submitted');
        if (!actor.canReview && current.rows[0].reported_by !== actor.staffId) {
            await client.query('ROLLBACK');
            return res.status(403).json({ success: false, error: 'You can submit only your own drafts' });
        }
        await changeStatus(client, String(req.params.id), 'submitted', actor.staffId, cleanText(req.body?.note, 1000) || 'Draft submitted for review');
        if (['major', 'critical'].includes(current.rows[0].severity) || current.rows[0].repeat_offence) {
            await client.query(`INSERT INTO discipline_notifications(incident_id,recipient_role,notification_type,message)
                                VALUES($1,'principal','incident_review_required',$2)`, [String(req.params.id), `${current.rows[0].reference_no} requires review`]);
        }
        await audit(client, { incidentId: String(req.params.id), studentId: current.rows[0].student_id, actorId: actor.staffId, action: 'incident_submitted', ipAddress: actor.ipAddress });
        await client.query('COMMIT'); clearCache();
        return res.json({ success: true });
    } catch (error) {
        await client.query('ROLLBACK');
        return fail(res, error, 'Failed to submit incident');
    } finally { client.release(); }
}

export async function recordParentCommunication(req: Request, res: Response) {
    const client = await db.getClient();
    try {
        const actor = await resolveDisciplineActor(req);
        const status = String(req.body?.status || '').toLowerCase();
        if (!PARENT_STATUSES.includes(status as any) || status === 'not_required') throw new Error('Invalid parent communication status');
        await client.query('BEGIN');
        const incident = await client.query('SELECT id,student_id FROM discipline_incidents WHERE id=$1 AND deleted_at IS NULL FOR UPDATE', [String(req.params.id)]);
        if (!incident.rows[0]) throw new Error('Incident not found');
        const communication = await client.query(
            `INSERT INTO discipline_parent_communications(incident_id,status,method,notes,contacted_by,contacted_at)
             VALUES($1,$2,$3,$4,$5,COALESCE($6::timestamptz,now())) RETURNING *`,
            [String(req.params.id), status, cleanText(req.body?.method, 80), cleanText(req.body?.notes, 2000), actor.staffId, cleanText(req.body?.contacted_at, 50)],
        );
        await client.query('UPDATE discipline_incidents SET parent_notification_required=true,parent_notification_status=$2,updated_at=now() WHERE id=$1', [String(req.params.id), status]);
        await audit(client, { incidentId: String(req.params.id), studentId: incident.rows[0].student_id, actorId: actor.staffId, action: 'parent_contacted', newValue: communication.rows[0], ipAddress: actor.ipAddress });
        await client.query('COMMIT'); clearCache();
        void notifyParentsDisciplineNotice({
            studentId: String(incident.rows[0].student_id),
            incidentId: String(req.params.id),
            title: 'Disciplinary Notice Shared',
            body: cleanText(req.body?.notes, 200) || 'A disciplinary update is now visible in your Parent Portal.',
        }).catch(() => {});
        return res.status(201).json({ success: true, communication: communication.rows[0] });
    } catch (error) {
        await client.query('ROLLBACK');
        return fail(res, error, 'Failed to record parent communication');
    } finally { client.release(); }
}

export async function setIncidentParentVisibility(req: Request, res: Response) {
    const client = await db.getClient();
    try {
        const actor = await resolveDisciplineActor(req);
        const visible = Boolean(req.body?.visible);
        const notifyNote = cleanText(req.body?.note, 500);
        await client.query('BEGIN');
        const current = await client.query(
            `SELECT i.id, i.student_id, i.reference_no, i.status, i.parent_notification_required, i.parent_notification_status,
                    c.name AS category_name, o.name AS offence_name
             FROM discipline_incidents i
             JOIN discipline_categories c ON c.id = i.category_id
             JOIN discipline_offence_types o ON o.id = i.offence_type_id
             WHERE i.id = $1 AND i.deleted_at IS NULL
             FOR UPDATE OF i`,
            [String(req.params.id)],
        );
        const incident = current.rows[0];
        if (!incident) throw new Error('Incident not found');
        if (visible && ['draft', 'cancelled'].includes(String(incident.status))) {
            throw new Error('Submit the incident before sharing it with parents');
        }

        const nextStatus = visible
            ? (incident.parent_notification_status === 'not_required' || incident.parent_notification_status === 'pending'
                ? 'message_sent'
                : incident.parent_notification_status)
            : 'not_required';

        await client.query(
            `UPDATE discipline_incidents
             SET parent_notification_required = $2,
                 parent_notification_status = $3,
                 updated_at = now()
             WHERE id = $1`,
            [incident.id, visible, nextStatus],
        );

        if (visible) {
            await client.query(
                `INSERT INTO discipline_parent_communications (incident_id, status, method, notes, contacted_by, contacted_at)
                 VALUES ($1, $2, 'Parent App', $3, $4, now())`,
                [
                    incident.id,
                    nextStatus === 'acknowledged' ? 'acknowledged' : 'message_sent',
                    notifyNote || 'Shared with parent mobile app by administration',
                    actor.staffId,
                ],
            );
        }

        await audit(client, {
            incidentId: incident.id,
            studentId: incident.student_id,
            actorId: actor.staffId,
            action: visible ? 'parent_app_notified' : 'parent_app_hidden',
            oldValue: {
                parent_notification_required: incident.parent_notification_required,
                parent_notification_status: incident.parent_notification_status,
            },
            newValue: {
                parent_notification_required: visible,
                parent_notification_status: nextStatus,
            },
            ipAddress: actor.ipAddress,
        });

        await client.query('COMMIT');
        clearCache();

        if (visible) {
            void notifyParentsDisciplineNotice({
                studentId: String(incident.student_id),
                incidentId: String(incident.id),
                title: 'Disciplinary Notice',
                body: notifyNote || `${incident.category_name} — ${incident.offence_name} (${incident.reference_no})`,
            }).catch(() => {});
        } else {
            emitParentStudentUpdate({
                studentId: String(incident.student_id),
                type: 'discipline',
                screen: 'discipline',
            });
        }

        return res.json({
            success: true,
            parent_notification_required: visible,
            parent_notification_status: nextStatus,
        });
    } catch (error) {
        await client.query('ROLLBACK');
        return fail(res, error, 'Failed to update parent visibility');
    } finally {
        client.release();
    }
}

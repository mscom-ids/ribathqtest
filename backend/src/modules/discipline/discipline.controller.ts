import { Request, Response } from 'express';
import { db } from '../../config/db';
import { invalidateCacheByPrefix } from '../../utils/server-cache';
import { assertCanReportStudent, audit, changeStatus, nextReference, reporterScopeSql, resolveDisciplineActor } from './discipline.service';
import { cleanText, pagination, parseActionStatus, parseIncidentCreate, parseReview, requiredText } from './discipline.validation';
import { notifyParentsDisciplineNotice } from '../../services/parent-push.service';
import { emitParentStudentUpdate } from '../../services/parent-realtime.service';

function respondError(res: Response, error: any, fallback: string) {
    const message = error?.message || fallback;
    const status = Number(error?.statusCode) || (/required|invalid|must be|not found|before closing/i.test(message) ? 400 : 500);
    if (status === 500) console.error(`[discipline] ${fallback}:`, error);
    return res.status(status).json({ success: false, error: message });
}
const clearDisciplineCache = () => invalidateCacheByPrefix('discipline:');

export async function listIncidents(req: Request, res: Response) {
    try {
        const actor = await resolveDisciplineActor(req);
        const { page, limit, offset } = pagination(req.query);
        const params: any[] = [];
        const where = ['i.deleted_at IS NULL'];
        const add = (fragment: string, value: any) => { params.push(value); where.push(fragment.replace('?', `$${params.length}`)); };
        if (req.query.status) add('i.status = ?', req.query.status);
        if (req.query.severity) add('i.severity = ?', req.query.severity);
        if (req.query.category_id) add('i.category_id = ?', req.query.category_id);
        if (req.query.student_id) add('i.student_id = ?', req.query.student_id);
        if (req.query.from) add('i.reported_at >= ?::date', req.query.from);
        if (req.query.to) add('i.reported_at < (?::date + 1)', req.query.to);
        if (req.query.search) {
            params.push(`%${String(req.query.search).trim()}%`);
            where.push(`(s.name ILIKE $${params.length} OR s.adm_no ILIKE $${params.length} OR i.reference_no ILIKE $${params.length} OR o.name ILIKE $${params.length})`);
        }
        const scope = reporterScopeSql(actor.role, actor.staffId, params).replace(/^ AND /, '');
        if (scope) where.push(scope);
        params.push(limit, offset);
        const result = await db.query(
            `SELECT i.id,i.reference_no,i.student_id,s.name student_name,s.photo_url,i.status,i.severity,
                    i.reported_at,i.location,i.repeat_offence,i.parent_notification_status,
                    c.name category_name,o.name offence_name,r.name reporter_name,count(*) OVER()::int total_count
             FROM discipline_incidents i
             JOIN students s ON s.adm_no=i.student_id
             JOIN discipline_categories c ON c.id=i.category_id
             JOIN discipline_offence_types o ON o.id=i.offence_type_id
             LEFT JOIN staff r ON r.id=i.reported_by
             WHERE ${where.join(' AND ')}
             ORDER BY i.reported_at DESC,i.created_at DESC
             LIMIT $${params.length - 1} OFFSET $${params.length}`,
            params,
        );
        return res.json({ success: true, incidents: result.rows, pagination: { page, limit, total: result.rows[0]?.total_count || 0 } });
    } catch (error) { return respondError(res, error, 'Failed to load incidents'); }
}

export async function createIncident(req: Request, res: Response) {
    const client = await db.getClient();
    try {
        const input = parseIncidentCreate(req.body);
        const actor = await resolveDisciplineActor(req);
        if (!actor.staffId) return res.status(403).json({ success: false, error: 'A linked staff profile is required' });
        await client.query('BEGIN');
        await assertCanReportStudent(actor, input.student_id, client);
        if (input.idempotency_key) {
            const duplicate = await client.query('SELECT id,reference_no FROM discipline_incidents WHERE idempotency_key=$1', [input.idempotency_key]);
            if (duplicate.rows[0]) { await client.query('ROLLBACK'); return res.json({ success: true, incident: duplicate.rows[0], duplicate: true }); }
        }
        const context = await client.query(
            `SELECT s.adm_no,ay.id academic_year_id,p.standard,p.division,o.category_id offence_category_id,
                    o.parent_notification_default
             FROM students s
             CROSS JOIN LATERAL (SELECT id FROM academic_years WHERE is_current=true ORDER BY start_date DESC LIMIT 1) ay
             LEFT JOIN academic_student_placements p ON p.student_id=s.adm_no AND p.academic_year_id=ay.id AND p.status='active'
             JOIN discipline_offence_types o ON o.id=$2 AND o.is_active=true
             WHERE s.adm_no=$1 AND s.status='active'`, [input.student_id,input.offence_type_id]);
        const row = context.rows[0];
        if (!row) throw new Error('Student or offence type not found');
        if (row.offence_category_id !== input.category_id) throw new Error('Invalid problem category');
        const repeated = await client.query(
            `SELECT EXISTS(SELECT 1 FROM discipline_incidents WHERE student_id=$1 AND offence_type_id=$2
              AND deleted_at IS NULL AND status<>'cancelled' AND reported_at >= $3::timestamptz - interval '90 days') repeated`,
            [input.student_id,input.offence_type_id,input.reported_at]);
        const status = input.save_as_draft ? 'draft' : 'submitted';
        const parentRequired = input.parent_notification_required || row.parent_notification_default;
        const reference = await nextReference(client);
        const inserted = await client.query(
            `INSERT INTO discipline_incidents
             (reference_no,idempotency_key,student_id,category_id,offence_type_id,academic_year_id,reported_by,status,
              severity,reported_at,location,hostel,floor,room_number,class_name,division,
              short_description,immediate_action,student_position,parent_notification_required,parent_notification_status,
              private_staff_notes,repeat_offence,submitted_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,
                     CASE WHEN $8='submitted' THEN now() ELSE NULL END) RETURNING *`,
            [reference,input.idempotency_key,input.student_id,input.category_id,input.offence_type_id,row.academic_year_id,
             actor.staffId,status,input.severity,input.reported_at,input.location,input.hostel,input.floor,
             input.room_number,input.class_name || row.standard,input.division || row.division,input.short_description,
             input.immediate_action,input.student_position,parentRequired,parentRequired ? 'pending' : 'not_required',
             input.private_staff_notes,repeated.rows[0]?.repeated || false]);
        const incident = inserted.rows[0];
        const witnesses = input.witnesses || [];
        if (witnesses.length > 0) {
            await client.query(
                `INSERT INTO discipline_witnesses (incident_id, name, details)
                 SELECT $1, w_name, w_details
                 FROM unnest($2::text[], $3::text[]) AS w(w_name, w_details)`,
                [incident.id, witnesses.map((w: any) => w.name), witnesses.map((w: any) => w.details ?? null)],
            );
        }
        const evidenceList = input.evidence || [];
        if (evidenceList.length > 0) {
            await client.query(
                `INSERT INTO discipline_evidence (incident_id, uploaded_by, file_name, file_url, mime_type, file_size, visibility)
                 SELECT $1, $2, f_name, f_url, m_type, f_size, vis
                 FROM unnest($3::text[], $4::text[], $5::text[], $6::bigint[], $7::text[])
                   AS e(f_name, f_url, m_type, f_size, vis)`,
                [
                    incident.id,
                    actor.staffId,
                    evidenceList.map((e: any) => e.file_name),
                    evidenceList.map((e: any) => e.file_url),
                    evidenceList.map((e: any) => e.mime_type ?? null),
                    evidenceList.map((e: any) => e.file_size ?? null),
                    evidenceList.map((e: any) => e.visibility),
                ],
            );
        }
        await client.query('INSERT INTO discipline_status_history (incident_id,to_status,note,changed_by) VALUES ($1,$2,$3,$4)', [incident.id,status,input.save_as_draft ? 'Draft saved' : 'Incident submitted',actor.staffId]);
        if (!input.save_as_draft && (['major','critical'].includes(incident.severity) || incident.repeat_offence)) {
            await client.query(`INSERT INTO discipline_notifications (incident_id,recipient_role,notification_type,message)
                                VALUES ($1,'principal','review_required',$2)`, [incident.id,`${incident.reference_no} requires review`]);
        }
        await audit(client,{ incidentId:incident.id,studentId:incident.student_id,actorId:actor.staffId,action:'incident_created',newValue:incident,ipAddress:actor.ipAddress });
        await client.query('COMMIT'); clearDisciplineCache();
        return res.status(201).json({ success:true,incident });
    } catch (error:any) {
        await client.query('ROLLBACK');
        if (error?.code === '23505') return res.status(409).json({ success:false,error:'This incident was already submitted' });
        return respondError(res,error,'Failed to create incident');
    } finally { client.release(); }
}

export async function getIncident(req: Request, res: Response) {
    try {
        const actor = await resolveDisciplineActor(req);
        const params:any[]=[String(req.params.id)];
        const scope=reporterScopeSql(actor.role,actor.staffId,params);
        const found=await db.query(
            `SELECT i.*,s.name student_name,s.photo_url,s.father_name,s.phone,c.name category_name,o.name offence_name,
                    r.name reporter_name,rv.name reviewer_name,assignee.name assigned_to_name
             FROM discipline_incidents i JOIN students s ON s.adm_no=i.student_id
             JOIN discipline_categories c ON c.id=i.category_id JOIN discipline_offence_types o ON o.id=i.offence_type_id
             LEFT JOIN staff r ON r.id=i.reported_by LEFT JOIN staff rv ON rv.id=i.reviewed_by
             LEFT JOIN staff assignee ON assignee.id=i.assigned_to
             WHERE i.id=$1 AND i.deleted_at IS NULL ${scope}`,params);
        const incident=found.rows[0];
        if(!incident) return res.status(404).json({success:false,error:'Incident not found'});
        const [witnesses,evidence,responses,actions,communications,history,audits]=await Promise.all([
            db.query('SELECT * FROM discipline_witnesses WHERE incident_id=$1 ORDER BY created_at',[incident.id]),
            db.query(`SELECT * FROM discipline_evidence WHERE incident_id=$1 ${actor.canReview ? '' : "AND visibility='student_parent'"} ORDER BY created_at`,[incident.id]),
            db.query('SELECT r.*,s.name recorded_by_name FROM discipline_student_responses r LEFT JOIN staff s ON s.id=r.recorded_by WHERE incident_id=$1 ORDER BY r.created_at DESC',[incident.id]),
            db.query(`SELECT a.*,s.name supervisor_name,COALESCE(json_agg(u ORDER BY u.created_at DESC) FILTER (WHERE u.id IS NOT NULL),'[]') updates
                      FROM discipline_actions a LEFT JOIN staff s ON s.id=a.supervisor_id LEFT JOIN discipline_action_updates u ON u.action_id=a.id
                      WHERE a.incident_id=$1 GROUP BY a.id,s.name ORDER BY a.created_at`,[incident.id]),
            db.query('SELECT c.*,s.name contacted_by_name FROM discipline_parent_communications c LEFT JOIN staff s ON s.id=c.contacted_by WHERE incident_id=$1 ORDER BY c.created_at DESC',[incident.id]),
            db.query('SELECT h.*,s.name changed_by_name FROM discipline_status_history h LEFT JOIN staff s ON s.id=h.changed_by WHERE incident_id=$1 ORDER BY h.created_at DESC',[incident.id]),
            actor.canReview ? db.query('SELECT a.*,s.name actor_name FROM discipline_audit_logs a LEFT JOIN staff s ON s.id=a.actor_id WHERE incident_id=$1 ORDER BY a.created_at DESC',[incident.id]) : Promise.resolve({rows:[]}),
        ]);
        if(!actor.canReview) delete incident.private_staff_notes;
        return res.json({success:true,incident,witnesses:witnesses.rows,evidence:evidence.rows,responses:responses.rows,actions:actions.rows,communications:communications.rows,history:history.rows,audit:audits.rows,permissions:{canReview:actor.canReview}});
    } catch(error){ return respondError(res,error,'Failed to load incident'); }
}

export async function reviewIncident(req: Request,res: Response){
    const client=await db.getClient();
    try{
        const actor=await resolveDisciplineActor(req); const input=parseReview(req.body); await client.query('BEGIN');
        const current=await client.query('SELECT * FROM discipline_incidents WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',[String(req.params.id)]);
        if(!current.rows[0]) throw new Error('Incident not found');
        const incident=current.rows[0]; const severity=input.severity || incident.severity;
        await client.query(`UPDATE discipline_incidents SET reviewed_by=$2,reviewed_at=now(),severity=$3,
                            parent_notification_status=COALESCE($4,parent_notification_status),updated_at=now() WHERE id=$1`,
                           [incident.id,actor.staffId,severity,input.parent_notification_status || null]);
        const next=input.decision==='request_explanation'?'waiting_student_explanation':input.decision==='assign_action'?'action_assigned':input.decision==='cancel'?'cancelled':'under_review';
        await changeStatus(client,incident.id,next,actor.staffId,input.note);
        if(input.decision==='escalate') await client.query('UPDATE discipline_incidents SET escalated_at=now() WHERE id=$1',[incident.id]);
        await audit(client,{incidentId:incident.id,studentId:incident.student_id,actorId:actor.staffId,action:`review_${input.decision}`,oldValue:incident,newValue:{severity,note:input.note},ipAddress:actor.ipAddress});
        await client.query('COMMIT'); clearDisciplineCache();
        if (incident.parent_notification_required) {
            emitParentStudentUpdate({
                studentId: incident.student_id,
                type: 'discipline',
                screen: 'discipline',
                title: 'Disciplinary Update',
                body: `Update posted on notice ${incident.reference_no}.`,
            });
        }
        return res.json({success:true});
    }catch(error){await client.query('ROLLBACK');return respondError(res,error,'Failed to review incident');}finally{client.release();}
}

export async function addStudentResponse(req:Request,res:Response){
    const client=await db.getClient();
    try{const actor=await resolveDisciplineActor(req);const type=String(req.body?.response_type||'').toLowerCase();if(!['accepted','denied'].includes(type))throw new Error('Invalid student response');
        const explanation=requiredText(req.body?.explanation,'Explanation',4000);await client.query('BEGIN');
        const incident=await client.query('SELECT student_id FROM discipline_incidents WHERE id=$1 AND deleted_at IS NULL',[String(req.params.id)]);if(!incident.rows[0])throw new Error('Incident not found');
        await client.query(`INSERT INTO discipline_student_responses (incident_id,response_type,explanation,witness_details,attachment_url,recorded_by) VALUES ($1,$2,$3,$4,$5,$6)`,[String(req.params.id),type,explanation,cleanText(req.body?.witness_details,2000),cleanText(req.body?.attachment_url,1000),actor.staffId]);
        await client.query('UPDATE discipline_incidents SET student_position=$2,updated_at=now() WHERE id=$1',[String(req.params.id),type]);await changeStatus(client,String(req.params.id),'under_review',actor.staffId,'Student explanation recorded');
        await audit(client,{incidentId:String(req.params.id),studentId:incident.rows[0].student_id,actorId:actor.staffId,action:'student_response_recorded',newValue:{type,explanation},ipAddress:actor.ipAddress});
        await client.query('COMMIT');clearDisciplineCache();return res.status(201).json({success:true});
    }catch(error){await client.query('ROLLBACK');return respondError(res,error,'Failed to record response');}finally{client.release();}
}

export async function addCorrectiveAction(req:Request,res:Response){
    const client=await db.getClient();
    try{const actor=await resolveDisciplineActor(req);const actionType=requiredText(req.body?.action_type,'Action type',160);await client.query('BEGIN');
        const incident=await client.query('SELECT student_id, reference_no, parent_notification_required FROM discipline_incidents WHERE id=$1 AND deleted_at IS NULL',[String(req.params.id)]);if(!incident.rows[0])throw new Error('Incident not found');
        const action=await client.query(`INSERT INTO discipline_actions (incident_id,action_type,instructions,assigned_by,supervisor_id,due_date) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,[String(req.params.id),actionType,cleanText(req.body?.instructions,2000),actor.staffId,cleanText(req.body?.supervisor_id,60),cleanText(req.body?.due_date,20)]);
        await changeStatus(client,String(req.params.id),'action_assigned',actor.staffId,`${actionType} assigned`);await audit(client,{incidentId:String(req.params.id),studentId:incident.rows[0].student_id,actorId:actor.staffId,action:'corrective_action_assigned',newValue:action.rows[0],ipAddress:actor.ipAddress});
        await client.query('COMMIT');clearDisciplineCache();
        if (incident.rows[0].parent_notification_required) {
            void notifyParentsDisciplineNotice({
                studentId: String(incident.rows[0].student_id),
                incidentId: String(req.params.id),
                title: 'Disciplinary Action Assigned',
                body: `${actionType} (${incident.rows[0].reference_no}).`,
            }).catch(() => {});
        }
        return res.status(201).json({success:true,action:action.rows[0]});
    }catch(error){await client.query('ROLLBACK');return respondError(res,error,'Failed to assign action');}finally{client.release();}
}

export async function updateCorrectiveAction(req:Request,res:Response){
    const client=await db.getClient();
    try{const actor=await resolveDisciplineActor(req);const status=parseActionStatus(req.body?.status);await client.query('BEGIN');const current=await client.query('SELECT * FROM discipline_actions WHERE id=$1 FOR UPDATE',[String(req.params.actionId)]);if(!current.rows[0])throw new Error('Corrective action not found');
        const updated=await client.query(`UPDATE discipline_actions SET status=$2,completion_note=$3,completion_evidence_url=$4,completed_at=CASE WHEN $2='completed' THEN now() ELSE completed_at END,updated_at=now() WHERE id=$1 RETURNING *`,[String(req.params.actionId),status,cleanText(req.body?.note,2000),cleanText(req.body?.evidence_url,1000)]);
        await client.query('INSERT INTO discipline_action_updates (action_id,status,note,evidence_url,updated_by) VALUES ($1,$2,$3,$4,$5)',[String(req.params.actionId),status,cleanText(req.body?.note,2000),cleanText(req.body?.evidence_url,1000),actor.staffId]);
        const parentMeta = await client.query(`SELECT student_id, parent_notification_required, reference_no FROM discipline_incidents WHERE id = $1`, [current.rows[0].incident_id]);
        await audit(client,{incidentId:current.rows[0].incident_id,actorId:actor.staffId,action:'corrective_action_updated',oldValue:current.rows[0],newValue:updated.rows[0],ipAddress:actor.ipAddress});await client.query('COMMIT');clearDisciplineCache();
        if (parentMeta.rows[0]?.parent_notification_required) {
            emitParentStudentUpdate({
                studentId: String(parentMeta.rows[0].student_id),
                type: 'discipline',
                screen: 'discipline',
                title: 'Disciplinary Action Updated',
                body: `${parentMeta.rows[0].reference_no}: ${status.replace('_', ' ')}.`,
            });
        }
        return res.json({success:true,action:updated.rows[0]});
    }catch(error){await client.query('ROLLBACK');return respondError(res,error,'Failed to update action');}finally{client.release();}
}

export async function closeIncident(req:Request,res:Response){
    const client=await db.getClient();
    try{const actor=await resolveDisciplineActor(req);await client.query('BEGIN');const incident=await client.query('SELECT * FROM discipline_incidents WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',[String(req.params.id)]);if(!incident.rows[0])throw new Error('Incident not found');
        const pending=await client.query("SELECT count(*)::int count FROM discipline_actions WHERE incident_id=$1 AND status NOT IN ('completed','cancelled')",[String(req.params.id)]);if(pending.rows[0].count>0&&!req.body?.force)throw new Error('Complete or cancel pending corrective actions before closing');
        await changeStatus(client,String(req.params.id),'completed',actor.staffId,cleanText(req.body?.note,2000));await audit(client,{incidentId:String(req.params.id),studentId:incident.rows[0].student_id,actorId:actor.staffId,action:'incident_closed',newValue:{note:cleanText(req.body?.note,2000)},ipAddress:actor.ipAddress});await client.query('COMMIT');clearDisciplineCache();
        if (incident.rows[0].parent_notification_required) {
            emitParentStudentUpdate({
                studentId: String(incident.rows[0].student_id),
                type: 'discipline',
                screen: 'discipline',
                title: 'Disciplinary Case Closed',
                body: `${incident.rows[0].reference_no} marked completed.`,
            });
        }
        return res.json({success:true});
    }catch(error){await client.query('ROLLBACK');return respondError(res,error,'Failed to close incident');}finally{client.release();}
}

export async function getStudentDisciplineProfile(req:Request,res:Response){
    try{const [studentResult,incidentsResult,actionsResult]=await Promise.all([
        db.query(`SELECT s.adm_no,s.name,s.photo_url,s.status,p.standard,p.division FROM students s LEFT JOIN academic_years ay ON ay.is_current=true LEFT JOIN academic_student_placements p ON p.student_id=s.adm_no AND p.academic_year_id=ay.id AND p.status='active' WHERE s.adm_no=$1`,[String(req.params.studentId)]),
        db.query(`SELECT i.id,i.reference_no,i.status,i.severity,i.reported_at,c.name category_name,o.name offence_name FROM discipline_incidents i JOIN discipline_categories c ON c.id=i.category_id JOIN discipline_offence_types o ON o.id=i.offence_type_id WHERE i.student_id=$1 AND i.deleted_at IS NULL ORDER BY i.reported_at DESC`,[String(req.params.studentId)]),
        db.query(`SELECT a.*,i.reference_no FROM discipline_actions a JOIN discipline_incidents i ON i.id=a.incident_id WHERE i.student_id=$1 ORDER BY a.created_at DESC`,[String(req.params.studentId)])]);
        const student=studentResult.rows[0];if(!student)return res.status(404).json({success:false,error:'Student not found'});
        const openIncidents=incidentsResult.rows.filter(row=>!['completed','cancelled'].includes(row.status));
        const severityRank:Record<string,number>={minor:1,moderate:2,major:3,critical:4};
        const highestSeverity=openIncidents.reduce((highest,row)=>severityRank[row.severity]>severityRank[highest]?row.severity:highest,'minor');
        return res.json({success:true,student,incidents:incidentsResult.rows,actions:actionsResult.rows,summary:{openIncidents:openIncidents.length,highestSeverity}});
    }catch(error){return respondError(res,error,'Failed to load student discipline profile');}
}

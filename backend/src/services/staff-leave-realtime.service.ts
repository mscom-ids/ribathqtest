import { EventEmitter } from 'node:events';
import type { Request, Response } from 'express';
import { getStaffId } from '../utils/staff.utils';

const ADMIN_LEAVE_ROLES = ['admin', 'principal', 'vice_principal'];

export type StaffLeaveRealtimeEvent = {
  type: 'leave_request_created' | 'leave_request_updated';
  leaveId: string;
  studentId: string;
  studentName?: string;
  status: string;
  mentorIds?: string[];
  title?: string;
  body?: string;
  timestamp: string;
};

const hub = new EventEmitter();
hub.setMaxListeners(0);

const ADMIN_CHANNEL = 'leave:admin';
const MENTOR_PREFIX = 'leave:mentor:';

export function emitStaffLeaveEvent(
  event: Omit<StaffLeaveRealtimeEvent, 'timestamp'> & { timestamp?: string },
) {
  const payload: StaffLeaveRealtimeEvent = {
    ...event,
    studentId: String(event.studentId || '').trim().toUpperCase(),
    timestamp: event.timestamp || new Date().toISOString(),
  };
  hub.emit(ADMIN_CHANNEL, payload);

  const uniqueMentors = Array.from(
    new Set((event.mentorIds || []).map((id) => String(id || '').trim()).filter(Boolean)),
  );
  for (const mentorId of uniqueMentors) {
    hub.emit(`${MENTOR_PREFIX}${mentorId}`, payload);
  }
}

export async function streamStaffLeaveUpdates(req: Request, res: Response) {
  try {
    const user = (req as any).user || {};
    const role = String(user.role || '').toLowerCase();
    const isAdmin = ADMIN_LEAVE_ROLES.includes(role);
    const channels: string[] = [];

    if (isAdmin) {
      channels.push(ADMIN_CHANNEL);
    } else {
      const staffId = await getStaffId(req);
      if (!staffId) {
        return res.status(403).json({ success: false, error: 'Staff profile not found' });
      }
      channels.push(`${MENTOR_PREFIX}${staffId}`);
    }

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (eventName: string, data: Record<string, unknown>) => {
      if (res.writableEnded || res.destroyed) return;
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
      (res as Response & { flush?: () => void }).flush?.();
    };

    writeEvent('connected', {
      scope: isAdmin ? 'admin' : 'mentor',
      timestamp: new Date().toISOString(),
    });

    const listeners = channels.map((channel) => {
      const handler = (event: StaffLeaveRealtimeEvent) => {
        writeEvent(event.type, {
          type: event.type,
          leave_id: event.leaveId,
          student_id: event.studentId,
          student_name: event.studentName,
          status: event.status,
          title: event.title,
          body: event.body,
          timestamp: event.timestamp,
        });
      };
      hub.on(channel, handler);
      return { channel, handler };
    });

    const keepAliveTimer = setInterval(() => {
      if (res.writableEnded || res.destroyed) return;
      res.write(': keepalive\n\n');
      (res as Response & { flush?: () => void }).flush?.();
    }, 25_000);

    const cleanup = () => {
      clearInterval(keepAliveTimer);
      for (const { channel, handler } of listeners) {
        hub.off(channel, handler);
      }
    };

    req.on('close', cleanup);
    res.on('close', cleanup);
  } catch (error) {
    console.error('Error initializing staff leave realtime stream:', error);
    if (!res.headersSent) {
      res.status(500).json({ success: false, error: 'Failed to open leave request stream' });
    } else if (!res.writableEnded) {
      res.end();
    }
  }
}

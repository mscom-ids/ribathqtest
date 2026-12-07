import { EventEmitter } from 'node:events';
import type { Request, Response } from 'express';
import { getGuardianChildren, getGuardianSession } from '../controllers/guardian.controller';

export type ParentRealtimeEvent = {
  studentId: string;
  type: 'hifz' | 'attendance' | 'leave' | 'exam' | 'profile' | 'finance' | 'discipline' | 'refresh';
  screen: 'hifz' | 'attendance' | 'home' | 'exams' | 'leaves' | 'profile' | 'finance' | 'discipline';
  title?: string;
  body?: string;
  month?: string;
  timestamp: string;
};

const hub = new EventEmitter();
hub.setMaxListeners(0);

const CHANNEL_PREFIX = 'student:';

export function emitParentStudentUpdate(
  event: Omit<ParentRealtimeEvent, 'timestamp'> & { timestamp?: string },
) {
  const studentId = String(event.studentId || '').trim().toUpperCase();
  if (!studentId) return;
  const payload: ParentRealtimeEvent = {
    ...event,
    studentId,
    timestamp: event.timestamp || new Date().toISOString(),
  };
  hub.emit(`${CHANNEL_PREFIX}${studentId}`, payload);
}

export function getRealtimeSubscriberCount(): number {
  return hub.eventNames().reduce((sum, name) => sum + hub.listenerCount(name), 0);
}

export async function streamParentUpdates(req: Request, res: Response) {
  try {
    const guardian = getGuardianSession(req);
    const user = (req as Request & { user?: { studentId?: string; student_id?: string } }).user;
    let studentIds: string[] = [];

    if (guardian) {
      const children = await getGuardianChildren(guardian);
      if (children === null) {
        return res.status(401).json({ success: false, error: 'Please sign in again.' });
      }
      studentIds = children.map(c => String(c.adm_no || '').trim().toUpperCase()).filter(Boolean);
    } else {
      const sid = String(user?.studentId || user?.student_id || '').trim().toUpperCase();
      if (!sid) {
        return res.status(401).json({ success: false, error: 'Unauthorized parent session' });
      }
      studentIds = [sid];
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
      student_ids: studentIds,
      timestamp: new Date().toISOString(),
    });

    const listeners = studentIds.map((sid) => {
      const channel = `${CHANNEL_PREFIX}${sid}`;
      const handler = (event: ParentRealtimeEvent) => {
        writeEvent('student_update', {
          student_id: event.studentId,
          type: event.type,
          screen: event.screen,
          title: event.title,
          body: event.body,
          month: event.month,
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
    console.error('Error initializing parent realtime stream:', error);
    if (!res.headersSent) {
      res.status(500).json({ success: false, error: 'Failed to open realtime stream' });
    } else if (!res.writableEnded) {
      res.end();
    }
  }
}

import tls from 'node:tls';
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import cookieParser from 'cookie-parser';
import path from 'path';
import compression from 'compression';
import { isAllowedApiOrigin } from './utils/api-origin';
import { closeDatabasePool, db, startDatabaseKeepAlive, warmDatabasePool } from './config/db';
import { getMovementNotificationConfig, startMovementNotificationWorker } from './services/student-movement-notifications.service';
import { getFcmStatus } from './services/parent-push.service';
import { warmMonthlyBadgeHonours } from './services/parent-badges.service';
import { getCalculatedMonthlyReports } from './controllers/hifz.controller';

// Include OS-trusted root CAs (Windows/macOS) when Node runtime supports it so outbound HTTPS
// calls (such as Firebase OAuth2 token exchange behind corporate/antivirus inspection) succeed.
const tlsAny = tls as any;
if (typeof tlsAny.getCACertificates === 'function' && typeof tlsAny.setDefaultCACertificates === 'function') {
  try {
    tlsAny.setDefaultCACertificates([
      ...tlsAny.getCACertificates('default'),
      ...tlsAny.getCACertificates('system'),
    ]);
  } catch {
    // Keep Node default CAs if OS store merge is unsupported in this environment.
  }
}

// Load env BEFORE any module that reads process.env
dotenv.config();

// â”€â”€ Req 9: Startup environment validation â”€â”€
const REQUIRED_ENV = ['JWT_SECRET', 'DATABASE_URL'];
for (const key of REQUIRED_ENV) {
  if (!process.env[key]) {
    console.error(`FATAL: Missing required environment variable: ${key}`);
    process.exit(1);
  }
}
console.log('[STARTUP] Environment validated â€” all required variables present.');

import authRoutes from './routes/auth.routes';
import studentRoutes from './routes/students.routes';
import leavesRoutes from './routes/leaves.routes';
import financeRoutes from './routes/finance.routes';
import academicsRoutes from './routes/academics.routes';
import staffRoutes from './routes/staff.routes';
import hifzRoutes from './routes/hifz.routes';
import examsRoutes from './routes/exams.routes';
import examPortalRoutes from './routes/exam-portal.routes';
import uploadRoutes from './routes/upload.routes';
import parentRoutes from './routes/parent.routes';
import guardianAccessRoutes from './routes/guardian-access.routes';
import classesRoutes from './routes/classes.routes';
import attendanceRoutes from './routes/attendance_dashboard.routes';
import eventsRoutes from './routes/events.routes';
import reportsRoutes from './routes/reports.routes';
import chatRoutes from './routes/chat.routes';
import delegationsRoutes from './routes/delegations.routes';
import accessControlRoutes from './routes/access_control.routes';
import academicHistoryRoutes from './routes/academic_history.routes';
import academicPlacementRoutes from './routes/academic-placement.routes';
import yearlyReportRoutes from './routes/yearly_report.routes';
import dashboardRoutes from './routes/dashboard.routes';
import disciplineRoutes from './modules/discipline/discipline.routes';
import mobileSyncRoutes from './modules/mobile-sync/mobile-sync.routes';
import whatsappAdminRoutes from './routes/whatsapp-admin.routes';
const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || 5000;
const parsedSlowApiThreshold = Number(process.env.SLOW_API_THRESHOLD_MS || 500);
const SLOW_API_THRESHOLD_MS = Number.isFinite(parsedSlowApiThreshold) && parsedSlowApiThreshold > 0
  ? parsedSlowApiThreshold
  : 500;

// â”€â”€ Core middleware â”€â”€
const allowedOrigins = process.env.FRONTEND_URL
  ? process.env.FRONTEND_URL.split(',').map(o => o.trim())
  : ['http://localhost:3000', 'http://127.0.0.1:3000'];

app.use(cors({
  origin: (origin, callback) => {
    if (isAllowedApiOrigin(origin, allowedOrigins, process.env.NODE_ENV === 'production')) {
      return callback(null, true);
    }
    callback(new Error(`CORS: origin ${origin} not allowed`));
  },
  credentials: true
}));
app.use(compression({
  filter: (req, res) => {
    if (req.path.endsWith('/parent/stream')) return false;
    return compression.filter(req, res);
  },
}));
app.use((req, res, next) => {
  const start = process.hrtime.bigint();
  const requestPath = req.originalUrl.split('?')[0] || req.path;
  const originalWriteHead = res.writeHead.bind(res);
  (res as any).writeHead = (...args: any[]) => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1_000_000;
    if (!res.headersSent) {
      res.setHeader('X-Response-Time', `${durationMs.toFixed(1)}ms`);
    }
    return originalWriteHead.apply(res, args as any);
  };
  res.on('finish', () => {
    if (requestPath.endsWith('/parent/stream')) return;
    const durationMs = Number(process.hrtime.bigint() - start) / 1_000_000;
    if (durationMs >= SLOW_API_THRESHOLD_MS) {
      console.warn(`[SLOW API] ${req.method} ${requestPath} ${res.statusCode} ${durationMs.toFixed(1)}ms`);
    }
  });
  next();
});
app.use(express.json());
app.use(cookieParser());

// Login rate limiting is applied inside auth.routes.ts.
// Serve static files for avatars
app.use('/public', express.static(path.join(__dirname, '../public')));

// â”€â”€ Routes â”€â”€
app.use('/api/auth', authRoutes);
app.use('/api/students', studentRoutes);
app.use('/api/leaves', leavesRoutes);
app.use('/api/students', studentRoutes);
app.use('/api/leaves', leavesRoutes);
app.use('/api/finance', financeRoutes);
app.use('/api/academics', academicsRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/hifz', hifzRoutes);
app.use('/api/exams', examsRoutes);
app.use('/api/exam-portal', examPortalRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/parent', parentRoutes);
app.use('/api/guardian-access', guardianAccessRoutes);
app.use('/api/classes', classesRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/events', eventsRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/delegations', delegationsRoutes);
app.use('/api/access-control', accessControlRoutes);
app.use('/api/academic-history', academicHistoryRoutes);
app.use('/api/academic-placements', academicPlacementRoutes);
app.use('/api/yearly-report', yearlyReportRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/discipline', disciplineRoutes);
app.use('/api/mobile', mobileSyncRoutes);
app.use('/api/whatsapp-admin', whatsappAdminRoutes);

app.get('/api/health', async (req, res) => {
  let dbLatencyMs: number | undefined;
  if (req.query.ping === 'true') {
    const t0 = process.hrtime.bigint();
    try {
      await db.query('SELECT 1');
      dbLatencyMs = Number((Number(process.hrtime.bigint() - t0) / 1_000_000).toFixed(1));
    } catch {
      dbLatencyMs = -1;
    }
  }
  res.json({
    status: 'ok',
    message: 'Backend is running',
    database_pool: db.getPoolStats(),
    ...(dbLatencyMs !== undefined ? { db_latency_ms: dbLatencyMs } : {}),
    fcm: getFcmStatus(),
  });
});

async function startServer() {
  const server = app.listen(PORT, () => {
    void (async () => {
      try {
        const notificationConfig = getMovementNotificationConfig();
        if (notificationConfig) {
          const queue = await db.query("SELECT to_regclass('public.student_movement_notifications') AS queue");
          if (!queue.rows[0]?.queue) {
            console.error('FATAL: Apply migration 20261012000000_student_movement_notifications.sql before enabling notifications');
            await closeDatabasePool().catch(() => undefined);
            process.exit(1);
          }
          if (notificationConfig.adminControls) {
            const controls = await db.query("SELECT to_regclass('public.whatsapp_notification_settings') AS settings, to_regclass('public.whatsapp_notification_attempts') AS attempts");
            if (!controls.rows[0]?.settings || !controls.rows[0]?.attempts) {
              throw new Error('Apply WhatsApp admin controls migration before enabling admin control mode');
            }
          }
        }
        try {
          await warmDatabasePool();
        } catch (error: any) {
          // Keep the API available during a temporary database outage. The normal
          // read retry path will reconnect when the database becomes reachable.
          console.warn('[STARTUP] Database pool warm-up failed:', error?.message || error);
        }

        startDatabaseKeepAlive();
        startMovementNotificationWorker(db);
        setTimeout(() => {
          void warmMonthlyBadgeHonours(getCalculatedMonthlyReports);
        }, 2000);
        console.log(`[STARTUP] Server is running on port ${PORT}`);
      } catch (err) {
        console.error('[STARTUP] Failed; check database connectivity and notification environment settings', err);
        await closeDatabasePool().catch(() => undefined);
        process.exit(1);
      }
    })();
  });

  server.on('error', async (err: any) => {
    console.error(`[STARTUP] Cannot bind port ${PORT}:`, err?.message || err);
    await closeDatabasePool().catch(() => undefined);
    process.exit(1);
  });
}

void startServer();

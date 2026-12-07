import { NextFunction, Request, Response, Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  acknowledgeParentDisciplineNotice,
  cancelParentLeaveRequest,
  getMyChildren,
  getParentDashboard,
  parentLogin,
  submitLeaveRequest,
  updateParentLeaveRequest,
} from '../controllers/parent.controller';
import { verifyToken, requireRole } from '../middleware/auth.middleware';
import { guardianLogin, redeemGuardianInvitation } from '../controllers/guardian.controller';
import {
  deleteParentDevice,
  postGuardianMobileLogin,
  postParentMobileLogin,
  postParentMobileLogout,
  postParentMobileRefresh,
  postRegisterParentDevice,
} from '../controllers/parent-mobile.controller';
import { streamParentUpdates } from '../services/parent-realtime.service';

const router = Router();
router.use((_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });

const parentLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  keyGenerator: (req) => {
    const admissionNo = String(
      req.body?.admission_no || req.body?.admissionNo || ''
    )
      .trim()
      .toLowerCase();

    return admissionNo || 'missing-admission-number';
  },
  message: { success: false, error: 'Too many login attempts. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Public parent login with admission number + DOB.
router.post('/login', parentLoginLimiter, parentLogin);
router.post('/mobile/login', parentLoginLimiter, postParentMobileLogin);
router.post('/mobile/refresh', postParentMobileRefresh);
const guardianAuthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: req => String(req.body?.username || '').trim().toLowerCase().slice(0, 80) || 'missing-username',
  message: { success: false, error: 'Too many attempts. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});
const guardianRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { xForwardedForHeader: false },
  message: { success: false, error: 'Too many attempts. Please try again later.' },
});
router.use('/guardian', guardianRequestLimiter);
router.post('/guardian/login', guardianAuthLimiter, guardianLogin);
router.post('/mobile/guardian/login', guardianAuthLimiter, postGuardianMobileLogin);
router.post('/guardian/activate', redeemGuardianInvitation);
router.use('/guardian', (error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Guardian sign-in request failed:', error);
  res.status(500).json({ success: false, error: 'Guardian sign-in is temporarily unavailable.' });
});

// All parent data routes need JWT auth.
router.use(verifyToken);
router.use(requireRole(['parent']));

// GET /api/parent/dashboard
router.get('/dashboard', getParentDashboard);

// GET /api/parent/children
router.get('/children', getMyChildren);

// GET /api/parent/stream (Real-time SSE updates)
router.get('/stream', streamParentUpdates);

// POST /api/parent/leaves & management for pending parent requests
router.post('/leaves', submitLeaveRequest);
router.patch('/leaves/:id', updateParentLeaveRequest);
router.post('/leaves/:id/cancel', cancelParentLeaveRequest);
router.delete('/leaves/:id', cancelParentLeaveRequest);

// POST /api/parent/discipline/:id/acknowledge
router.post('/discipline/:id/acknowledge', acknowledgeParentDisciplineNotice);

// Mobile push device registration & sign-out
router.post('/devices', postRegisterParentDevice);
router.delete('/devices', deleteParentDevice);
router.post('/mobile/logout', postParentMobileLogout);

export default router;

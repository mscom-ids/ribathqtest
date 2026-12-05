import { NextFunction, Request, Response, Router } from 'express';
import { db } from '../config/db';
import { listGuardianAccess, reissueGuardianInvitation, saveGuardianAccess } from '../controllers/guardian.controller';
import { verifyToken, requireRole } from '../middleware/auth.middleware';

const router = Router();
const officeRoles = ['admin', 'controller'];

router.use(verifyToken, requireRole(officeRoles));
router.use(async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const { user } = req as typeof req & { user: { id: string; token_use?: string } };
    if (user.token_use || req.headers['x-delegation-token']) {
        return res.status(403).json({ success: false, error: 'School office access is required.' });
    }
    const staff = await db.query(
        'SELECT role, COALESCE(is_active, true) AS is_active FROM staff WHERE id = $1',
        [user.id]
    );
    const row = staff.rows[0];
    if (!row || !officeRoles.includes(row.role) || (row.role !== 'admin' && !row.is_active)) {
        return res.status(403).json({ success: false, error: 'School office access is required.' });
    }
    next();
});

router.get('/', listGuardianAccess);
router.post('/', saveGuardianAccess);
router.put('/:id/students', saveGuardianAccess);
router.post('/:id/invitation', reissueGuardianInvitation);
router.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Guardian access request failed:', error);
    res.status(500).json({ success: false, error: 'Could not manage guardian access. Try again.' });
});

export default router;

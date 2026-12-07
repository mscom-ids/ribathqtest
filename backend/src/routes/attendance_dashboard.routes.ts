import { Router } from 'express';
import { verifyToken, requireRole, verifyDelegation } from '../middleware/auth.middleware';
import {
    getSchedules,
    getSchedulesForDate,
    createSchedule,
    copyScheduleDay,
    deleteSchedule,
    updateSchedule,
    getDashboardData,
    getMentorSchedules,
    markAttendance,
    cancelSession,
    restoreSession,
    getBreaks,
    updateBreak,
    getStudentsForSchedule,
    getStudentMarksForSchedule,
    getDailyAttendanceStats,
    getSubjects,
    getSchoolMentors,
    ensureSchoolRosterSession,
} from '../controllers/attendance_dashboard.controller';

const router = Router();
const ATTENDANCE_MANAGE_ROLES = ['admin', 'principal', 'vice_principal', 'controller'];
const SCHEDULE_MANAGE_ROLES = ['admin', 'principal', 'controller'];
const BREAK_VIEW_ROLES = ['admin', 'principal', 'vice_principal', 'staff', 'usthad', 'mentor'];

// Protect all routes
router.use(verifyToken);
router.use(verifyDelegation);
router.use(requireRole(['admin', 'principal', 'vice_principal', 'staff', 'usthad', 'mentor', 'controller']));

// Dashboard & Schedule Setup
router.get('/daily-stats', getDailyAttendanceStats);
router.get('/subjects', getSubjects);
router.get('/school-mentors', requireRole(ATTENDANCE_MANAGE_ROLES), getSchoolMentors);
router.post('/school-roster-session', requireRole(ATTENDANCE_MANAGE_ROLES), ensureSchoolRosterSession);
router.get('/schedules', getSchedules);
router.get('/schedules-for-date', getSchedulesForDate);
router.post('/schedules', requireRole(SCHEDULE_MANAGE_ROLES), createSchedule);
router.post('/schedules/copy-day', requireRole(SCHEDULE_MANAGE_ROLES), copyScheduleDay);
router.patch('/schedules/:id', requireRole(SCHEDULE_MANAGE_ROLES), updateSchedule);
router.delete('/schedules/:id', requireRole(SCHEDULE_MANAGE_ROLES), deleteSchedule);

// Dashboard data fetches
router.get('/dashboard', getDashboardData);
router.get('/mentor-schedules', getMentorSchedules);

// Attendance marks
router.get('/students', getStudentsForSchedule);
router.get('/marks', getStudentMarksForSchedule);
router.post('/mark', markAttendance);
router.post('/cancel', requireRole(ATTENDANCE_MANAGE_ROLES), cancelSession);
router.post('/restore', requireRole(ATTENDANCE_MANAGE_ROLES), restoreSession);

// Breaks endpoints
router.get('/breaks', requireRole(BREAK_VIEW_ROLES), getBreaks);
router.post('/breaks/:id', requireRole(['admin', 'principal', 'vice_principal']), updateBreak);

export default router;

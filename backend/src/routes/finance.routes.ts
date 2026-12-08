import { Router } from 'express';
import { verifyToken } from '../middleware/auth.middleware';
import { attachFinanceActor, rejectFinanceDelegation } from '../modules/finance/finance.auth';
import {
    financeErrorHandler, getAccounts, getActiveStudents, getBillingGrid, getCategories, getCurrentMonthlyFees,
    getDashboard, getDirectory, getFeeSchedulesCompatibility, getLedgerCompatibility, getPaymentFormData,
    getReports, getWorkspace, getAccount, patchFeeSchedule, patchStudentAgreement, postAccount, postApplyCredit,
    postBatchCharge, postCategory, postCharge, postFeeSchedule, postFeeScheduleArchive,
    postMonthlyGenerateCompatibility, postMonthlyPreview, postMonthlyPublish, postOpeningBalances, postStudentMonthlyFee,
    postPayment, postPaymentReverse, postPaymentReplace, postChargeReplace, postPublishedMonthlyFeeCorrection,
    postObligationVoid, postPermission, postRefundCredit, postStudentAgreement, postStudentAgreementArchive,
    putAccountToggle, putCategoryToggle, getStudentMonthlyQuote, putPermissionRevoke,
    rejectFeeScheduleDelete, rejectMonthlyDelete, searchLedgerCompatibility,
} from '../modules/finance/finance.controller';

const router = Router();
router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
});
router.use(verifyToken);
router.use(attachFinanceActor);

router.get('/workspace', getWorkspace);
router.get('/student-directory', getDirectory);
router.get('/reports', getReports);
router.get('/monthly-fees/grid', getBillingGrid);
router.get('/students/:studentId/account', getAccount);

router.post('/charges', rejectFinanceDelegation, postCharge);
router.post('/charges/batch', rejectFinanceDelegation, postBatchCharge);
router.post('/payments', rejectFinanceDelegation, postPayment);
router.post('/credits/apply', rejectFinanceDelegation, postApplyCredit);
router.post('/credits/refund', rejectFinanceDelegation, postRefundCredit);
router.post('/payments/:id/reverse', rejectFinanceDelegation, postPaymentReverse);
router.post('/payments/:id/replace', rejectFinanceDelegation, postPaymentReplace);
router.post('/obligations/:id/void', rejectFinanceDelegation, postObligationVoid);
router.post('/obligations/:id/replace', rejectFinanceDelegation, postChargeReplace);
router.post('/obligations/:id/correct-monthly-fee', rejectFinanceDelegation, postPublishedMonthlyFeeCorrection);
router.post('/opening-balances', rejectFinanceDelegation, postOpeningBalances);
router.post('/monthly-fees/preview', rejectFinanceDelegation, postMonthlyPreview);
router.post('/monthly-fees/publish', rejectFinanceDelegation, postMonthlyPublish);
router.get('/monthly-fees/student-quote', getStudentMonthlyQuote);
router.post('/monthly-fees/student', rejectFinanceDelegation, postStudentMonthlyFee);
router.post('/fee-schedules', rejectFinanceDelegation, postFeeSchedule);
router.patch('/fee-schedules/:id', rejectFinanceDelegation, patchFeeSchedule);
router.post('/fee-schedules/:id/archive', rejectFinanceDelegation, postFeeScheduleArchive);
router.post('/student-fee-agreements', rejectFinanceDelegation, postStudentAgreement);
router.patch('/student-fee-agreements/:id', rejectFinanceDelegation, patchStudentAgreement);
router.post('/student-fee-agreements/:id/archive', rejectFinanceDelegation, postStudentAgreementArchive);
router.post('/permissions', rejectFinanceDelegation, postPermission);
router.put('/permissions/:id/revoke', rejectFinanceDelegation, putPermissionRevoke);

router.get('/categories', getCategories);
router.post('/categories', rejectFinanceDelegation, postCategory);
router.put('/categories/:id/toggle', rejectFinanceDelegation, putCategoryToggle);
router.get('/accounts', getAccounts);
router.post('/accounts', rejectFinanceDelegation, postAccount);
router.put('/accounts/:id/toggle', rejectFinanceDelegation, putAccountToggle);

router.get('/dashboard', getDashboard);
router.get('/active-students', getActiveStudents);
router.get('/payment-form-data', getPaymentFormData);
router.get('/monthly-fees/current', getCurrentMonthlyFees);
router.post('/monthly-fees/generate', rejectFinanceDelegation, postMonthlyGenerateCompatibility);
router.delete('/monthly-fees/:yearMonth', rejectFinanceDelegation, rejectMonthlyDelete);
router.get('/ledger/:student_id', getLedgerCompatibility);
router.get('/ledger-search', searchLedgerCompatibility);
router.get('/fee-plans', getFeeSchedulesCompatibility);
router.post('/fee-plans', rejectFinanceDelegation, postFeeSchedule);
router.delete('/fee-plans/:id', rejectFinanceDelegation, rejectFeeScheduleDelete);

router.use(financeErrorHandler);
export default router;

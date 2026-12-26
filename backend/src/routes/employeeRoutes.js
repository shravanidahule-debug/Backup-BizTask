import express from 'express';
import {
  listEmployees,
  createEmployee,
  resendEmployeeInvite,
  updateEmployee,
  updateEmployeeStatus,
  updateEmployeeRole,
  updatePortalUserStatus,
  resetPortalUserPassword,
} from '../controllers/employeeController.js';
import {
  verifyToken,
  requireAdminOrSuperAdmin,
} from '../middleware/authMiddleware.js';

const router = express.Router();

router.use(verifyToken);

router.get('/', (req, res, next) => {
  if (['super_admin', 'admin', 'team_lead'].includes(req.user?.role)) return next();
  return res.status(403).json({ success: false, message: 'Not authorized to view employees.' });
}, listEmployees);
router.post('/', requireAdminOrSuperAdmin, createEmployee);
router.post('/:id/resend-invite', requireAdminOrSuperAdmin, resendEmployeeInvite);
router.patch('/accounts/:userId/status', requireAdminOrSuperAdmin, updatePortalUserStatus);
router.post('/accounts/:userId/reset-password', requireAdminOrSuperAdmin, resetPortalUserPassword);
router.patch('/:id', requireAdminOrSuperAdmin, updateEmployee);
router.patch('/:id/status', requireAdminOrSuperAdmin, updateEmployeeStatus);
router.patch('/:id/role', requireAdminOrSuperAdmin, updateEmployeeRole);

export default router;

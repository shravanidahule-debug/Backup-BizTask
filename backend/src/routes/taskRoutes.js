import express from 'express';

import {
  getAllTasks,
  getTaskById,
  createTask,
  updateTask,
  deleteTask,
  submitClientTaskReview,
  uploadTaskDeliverable,
  downloadTaskDeliverable,
} from '../controllers/taskController.js';

import { verifyToken } from '../middleware/authMiddleware.js';

const router = express.Router();

// All task routes require authentication
router.use(verifyToken);

router.get('/', getAllTasks);
router.get('/:id', getTaskById);
router.post('/', createTask);
router.post(
  '/:id/deliverables/file',
  express.raw({ type: (req) => !req.is('application/json'), limit: '21mb' }),
  uploadTaskDeliverable,
);
router.get('/:id/deliverables/:deliverableId/file', downloadTaskDeliverable);
router.patch('/:id', updateTask);
router.patch('/:id/client-review', submitClientTaskReview);
router.put('/:id', updateTask);
router.delete('/:id', deleteTask);

export default router;

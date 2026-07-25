import { Router } from 'express';
import { auth } from '../middleware/auth.js';
import {
  listNotifications, markRead, markAllRead, registerDevice,
} from '../controllers/notifications.controller.js';

const router = Router();

router.get('/', auth(), listNotifications);
router.post('/devices', auth(), registerDevice);
router.patch('/read-all', auth(), markAllRead);
router.patch('/:id/read', auth(), markRead);

export default router;


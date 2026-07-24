import { Router } from 'express';
import { auth } from '../middleware/auth.js';
import {
  listTechnicians, verifyTechnician, listUsers, analytics,
} from '../controllers/admin.controller.js';

const router = Router();
router.use(auth('admin'));

router.get('/technicians', listTechnicians);
router.patch('/technicians/:id/verify', verifyTechnician);
router.get('/users', listUsers);
router.get('/analytics', analytics);

export default router;

import { Router } from 'express';
import { auth, loadTechnician } from '../middleware/auth.js';
import {
  upsertMyProfile, getMyProfile, searchTechnicians, getTechnician, setBankAccount,
} from '../controllers/technicians.controller.js';

const router = Router();

router.put('/me', auth('technician'), upsertMyProfile);
router.get('/me', auth('technician'), loadTechnician, getMyProfile);
router.post('/me/bank', auth('technician'), loadTechnician, setBankAccount);
router.get('/', searchTechnicians);
router.get('/:id', getTechnician);

export default router;

import { Router } from 'express';
import { auth, loadTechnician } from '../middleware/auth.js';
import {
  createRequest, myRequests, availableRequests, getRequest, cancelRequest,
} from '../controllers/requests.controller.js';

const router = Router();

router.post('/', auth('customer'), createRequest);
router.get('/mine', auth('customer'), myRequests);
router.get('/available', auth('technician'), loadTechnician, availableRequests);
router.get('/:id', auth(), getRequest);
router.patch('/:id/cancel', auth('customer'), cancelRequest);

export default router;

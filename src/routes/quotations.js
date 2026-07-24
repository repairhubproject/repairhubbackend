import { Router } from 'express';
import { auth, loadTechnician } from '../middleware/auth.js';
import {
  submitQuotation, listQuotationsForRequest, acceptQuotation, withdrawQuotation,
} from '../controllers/quotations.controller.js';

// Mounted at /api — covers /api/requests/:id/quotations and /api/quotations/:id/*
const router = Router();

router.post('/requests/:id/quotations', auth('technician'), loadTechnician, submitQuotation);
router.get('/requests/:id/quotations', auth('customer'), listQuotationsForRequest);
router.post('/quotations/:id/accept', auth('customer'), acceptQuotation);
router.post('/quotations/:id/withdraw', auth('technician'), loadTechnician, withdrawQuotation);

export default router;

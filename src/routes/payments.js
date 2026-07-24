import { Router } from 'express';
import { auth } from '../middleware/auth.js';
import {
  initializePayment, verifyPayment, webhook, mockCheckout, listBanks,
} from '../controllers/payments.controller.js';

const router = Router();

router.get('/banks', auth(), listBanks);
router.post('/bookings/:id/initialize', auth('customer'), initializePayment);
router.get('/verify/:reference', auth('customer'), verifyPayment);
router.post('/webhook', webhook);
router.get('/mock-checkout/:reference', mockCheckout);

export default router;

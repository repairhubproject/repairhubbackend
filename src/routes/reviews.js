import { Router } from 'express';
import { auth } from '../middleware/auth.js';
import { createReview } from '../controllers/reviews.controller.js';

const router = Router();

router.post('/bookings/:id', auth('customer'), createReview);

export default router;

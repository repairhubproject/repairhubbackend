import { Router } from 'express';
import { auth, loadTechnician } from '../middleware/auth.js';
import {
  myBookings, getBooking, updateStatus, addWarranty, myWarranties,
} from '../controllers/bookings.controller.js';

const router = Router();

router.get('/mine', auth('customer', 'technician'), myBookings);
router.get('/:id', auth(), getBooking);
router.patch('/:id/status', auth('technician'), loadTechnician, updateStatus);
router.post('/:id/warranty', auth('technician'), loadTechnician, addWarranty);

// Mounted at /api/warranties in app.js
const warrantiesRouter = Router();
warrantiesRouter.get('/mine', auth('customer'), myWarranties);

export default router;
export { warrantiesRouter };

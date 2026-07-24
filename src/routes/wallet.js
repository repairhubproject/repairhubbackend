import { Router } from 'express';
import { auth, loadTechnician } from '../middleware/auth.js';
import { getWallet, withdraw } from '../controllers/wallet.controller.js';

const router = Router();

router.get('/', auth(), getWallet);
router.post('/withdraw', auth('technician'), loadTechnician, withdraw);

export default router;

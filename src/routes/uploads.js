import { Router } from 'express';
import { auth } from '../middleware/auth.js';
import { getUploadSignature } from '../controllers/uploads.controller.js';

const router = Router();

router.post('/signature', auth(), getUploadSignature);

export default router;

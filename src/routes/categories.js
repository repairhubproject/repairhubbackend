import { Router } from 'express';
import { auth } from '../middleware/auth.js';
import { listCategories, createCategory } from '../controllers/categories.controller.js';

const router = Router();

router.get('/', listCategories);
router.post('/', auth('admin'), createCategory);

export default router;

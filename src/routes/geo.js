import { Router } from 'express';
import { locate, geocode } from '../controllers/geo.controller.js';

const router = Router();

router.get('/locate', locate);
router.get('/geocode', geocode);

export default router;

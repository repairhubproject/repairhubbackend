import { Router } from 'express';
import { locate, geocode, reverse } from '../controllers/geo.controller.js';

const router = Router();

router.get('/locate', locate);
router.get('/geocode', geocode);
router.get('/reverse', reverse);

export default router;

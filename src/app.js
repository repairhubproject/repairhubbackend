import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';

import { notFound, errorHandler } from './middleware/error.js';
import authRoutes from './routes/auth.js';





const app = express();
app.set('trust proxy', true); // real client IPs behind Render/Railway/nginx (used for geo)
app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '1mb' }));
if (process.env.NODE_ENV !== 'test') app.use(morgan('dev'));





app.use(notFound);
app.use(errorHandler);

export default app;
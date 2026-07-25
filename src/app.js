import path from 'path';
import { fileURLToPath } from 'url';
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';

import { notFound, errorHandler } from './middleware/error.js';
import authRoutes from './routes/auth.js';
import categoryRoutes from './routes/categories.js';
import technicianRoutes from './routes/technicians.js';
import requestRoutes from './routes/requests.js';
import quotationRoutes from './routes/quotations.js';
import bookingRoutes, { warrantiesRouter } from './routes/bookings.js';
import paymentRoutes from './routes/payments.js';
import reviewRoutes from './routes/reviews.js';
import walletRoutes from './routes/wallet.js';
import notificationRoutes from './routes/notifications.js';
import adminRoutes from './routes/admin.js';
import uploadRoutes from './routes/uploads.js';
import geoRoutes from './routes/geo.js';

const app = express();
app.set('trust proxy', true); // real client IPs behind Render/Railway/nginx (used for geo)
app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '1mb' }));
if (process.env.NODE_ENV !== 'test') app.use(morgan('dev'));

// API reference page — public/index.html is served at the site root.
const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
app.use(express.static(publicDir));

app.get('/api/health', (req, res) => res.json({ status: 'ok', service: 'repairhub-api' }));

app.use('/api/auth', authRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/technicians', technicianRoutes);
app.use('/api/requests', requestRoutes);
app.use('/api', quotationRoutes); // /api/requests/:id/quotations + /api/quotations/:id/*
app.use('/api/bookings', bookingRoutes);
app.use('/api/warranties', warrantiesRouter);
app.use('/api/payments', paymentRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/uploads', uploadRoutes);
app.use('/api/geo', geoRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;

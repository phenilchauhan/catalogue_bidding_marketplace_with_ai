import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { pool } from './db.js';
import { initRealtime } from './realtime.js';
import { closeExpiredAuctions } from './services/bidding.js';

import authRoutes from './routes/auth.js';
import productRoutes from './routes/products.js';
import bidRoutes from './routes/bids.js';
import cartRoutes from './routes/cart.js';
import orderRoutes from './routes/orders.js';
import aiRoutes from './routes/ai.js';

const app = express();
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({ origin: config.corsOrigins, credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

app.get('/health', (_req, res) => res.json({ ok: true }));

app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/bids', bidRoutes);
app.use('/api/cart', cartRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/ai', aiRoutes);

// 404
app.use((_req, res) => res.status(404).json({ error: 'not found' }));

const server = http.createServer(app);
initRealtime(server, config.corsOrigins);

// Automatically close auctions whose end time has passed: determine the winner,
// record the permanent win and notify realtime subscribers. Runs every 5s.
const closerInterval = setInterval(() => {
  closeExpiredAuctions().catch((e) => console.error('[auction-closer] error', e));
}, 5000);
closeExpiredAuctions().catch((e) => console.error('[auction-closer] error', e));

const port = config.port;
server.listen(port, '127.0.0.1', () => {
  console.log(`[api] listening on http://127.0.0.1:${port}`);
});

process.on('SIGINT', async () => { clearInterval(closerInterval); await pool.end(); process.exit(0); });
process.on('SIGTERM', async () => { clearInterval(closerInterval); await pool.end(); process.exit(0); });
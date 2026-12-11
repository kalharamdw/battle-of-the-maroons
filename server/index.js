import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { connectDB, startAutoReconnect, isDbConnected } from './config/db.js';

import publicRoutes from './routes/public.js';
import ticketRoutes from './routes/tickets.js';
import adminRoutes from './routes/admin.js';
import gateRoutes from './routes/gate.js';
import { localStore } from './config/localStore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

// Load environment variables reliably from workspace root .env
dotenv.config({ path: path.resolve(rootDir, '.env') });

const app = express();
const PORT = process.env.PORT || 5000;

// Security and CORS
app.use(helmet({
  contentSecurityPolicy: false, // Allows flexible media, fonts, and PayHere redirection
  crossOriginEmbedderPolicy: false
}));

app.use(cors({
  origin: true,
  credentials: true
}));

// Body Parsers
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Static Uploads Directory
const uploadDir = path.resolve(rootDir, 'public/uploads');
app.use('/uploads', express.static(uploadDir));

// Ensure store & MongoDB are initialized on every serverless cold start
app.use('/api', async (req, res, next) => {
  localStore.getStore();
  if (!isDbConnected() && process.env.MONGODB_URI && process.env.USE_LOCAL_DB !== 'true') {
    await connectDB();
  }
  next();
});

// API Routes Mount
app.use('/api', publicRoutes);
app.use('/api/tickets', ticketRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/gate', gateRoutes);

// Dedicated Committee Gate Scanner Portal (Parallel tool for stewards)
app.get(['/scanner', '/gate-scanner', '/gate'], (req, res) => {
  const distScanner = path.resolve(rootDir, 'dist/scanner.html');
  const publicScanner = path.resolve(rootDir, 'public/scanner.html');
  if (fs.existsSync(distScanner)) {
    return res.sendFile(distScanner);
  }
  res.sendFile(publicScanner);
});

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ONLINE',
    service: 'Battle of the Maroons Official Backend API',
    dbConnected: isDbConnected(),
    timestamp: new Date().toISOString()
  });
});

// Production Static Serving
const distDir = path.resolve(rootDir, 'dist');
const publicDir = path.resolve(rootDir, 'public');

app.use(express.static(publicDir));

if (process.env.NODE_ENV === 'production' || fs.existsSync(distDir)) {
  app.use(express.static(distDir));

  // Catch-all SPA route handler (Express 5 compatible)
  app.use((req, res, next) => {
    if (req.method !== 'GET') return next();
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads') || req.path.startsWith('/scanner') || req.path.startsWith('/gate')) {
      return next();
    }
    res.sendFile(path.resolve(distDir, 'index.html'));
  });
}

// Start Server & Connect MongoDB (Persistent Node.js / Local / Render only; Vercel exports app)
async function startServer() {
  localStore.getStore();
  await connectDB();
  startAutoReconnect();

  app.listen(PORT, () => {
    console.log(`
🏏 ======================================================== 🏏
   BATTLE OF THE MAROONS — BACKEND SERVER & API RUNNING
   Port: http://localhost:${PORT}
   API Health: http://localhost:${PORT}/api/health
   Admin Auth: http://localhost:${PORT}/api/admin/auth/login
🏏 ======================================================== 🏏
    `);
  });
}

if (!process.env.VERCEL) {
  startServer();
}

export default app;

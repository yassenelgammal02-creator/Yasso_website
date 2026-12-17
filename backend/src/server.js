require('dotenv').config();
const express = require('express');
const { PrismaClient } = require('@prisma/client');

const authRoutes = require('./routes/auth.routes');
const courseRoutes = require('./routes/course.routes');
const paymentRoutes = require('./routes/payment.routes');
const walletRoutes = require('./routes/wallet.routes');

const app = express();
const prisma = new PrismaClient();

const PORT = Number(process.env.PORT) || 8080;
const HOST = '0.0.0.0';

app.use(express.json());

// مسار فحص حالة السيرفر وقاعدة البيانات
app.get('/health', async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({ status: 'ok', database: 'connected' });
  } catch (err) {
    console.error('Healthcheck DB error:', err.message);
    res.status(500).json({ status: 'error', database: 'disconnected' });
  }
});

// مسارات منصة Yasso التعليمية
app.use('/api/auth', authRoutes);
app.use('/api/courses', courseRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/wallet', walletRoutes);

// معالجة المسارات غير الموجودة
app.use((req, res) => {
  res.status(404).json({ message: 'Route not found' });
});

// معالجة أي خطأ عام
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ message: 'Internal server error' });
});

async function startServer() {
  if (!process.env.DATABASE_URL) {
    console.error('Missing DATABASE_URL environment variable');
  }
  if (!process.env.JWT_SECRET) {
    console.error('Missing JWT_SECRET environment variable');
  }

  try {
    await prisma.$connect();
    console.log('Connected to PostgreSQL (Neon) via Prisma');
  } catch (err) {
    console.error('Initial Prisma connection warning:', err.message);
  }

  app.listen(PORT, HOST, () => {
    console.log(`Server listening on http://${HOST}:${PORT}`);
  });
}

startServer();

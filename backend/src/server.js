require('dotenv').config();
const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const { PrismaClient } = require('@prisma/client');

const app = express();
const prisma = new PrismaClient();

const PORT = Number(process.env.PORT) || 8080;
const HOST = '0.0.0.0';

app.use(
  cors({
    origin: true,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
  })
);

app.use(express.json());

// تحديد مجلد الفرونت إند تلقائياً سواء كان داخل backend أو بجواره
const candidateFrontendDirs = [
  path.join(__dirname, '../../frontend'),
  path.join(__dirname, '../frontend'),
  path.join(process.cwd(), 'frontend'),
  path.join(process.cwd(), '../frontend')
];

const frontendDir =
  candidateFrontendDirs.find((dir) => fs.existsSync(path.join(dir, 'index.html'))) ||
  candidateFrontendDirs[0];

if (fs.existsSync(frontendDir)) {
  app.use(express.static(frontendDir));
}

// فحص السيرفر وقاعدة البيانات
app.get('/health', async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({ status: 'ok', database: 'connected' });
  } catch (err) {
    console.error('Healthcheck DB error:', err.message);
    res.status(500).json({ status: 'error', database: 'disconnected' });
  }
});

// تحميل مسارات المنصة بأمان
function loadRouteSafely(mountPath, modulePath) {
  try {
    const imported = require(modulePath);
    const handler = imported && imported.__esModule ? imported.default : imported;
    if (typeof handler === 'function' || (handler && typeof handler.use === 'function')) {
      app.use(mountPath, handler);
      console.log(`Mounted ${mountPath} from ${modulePath}`);
    } else {
      console.error(`Skipped ${modulePath}: invalid route export type (${typeof handler})`);
    }
  } catch (err) {
    console.error(`Failed loading ${modulePath}:`, err.message);
  }
}

loadRouteSafely('/api/auth', './routes/auth.routes');
loadRouteSafely('/api/courses', './routes/course.routes');
loadRouteSafely('/api/payments', './routes/payment.routes');
loadRouteSafely('/api/wallet', './routes/wallet.routes');

// إرجاع index.html لأي مسار واجهة أمامية
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path === '/health') return next();
  const indexPath = path.join(frontendDir, 'index.html');
  if (fs.existsSync(indexPath)) {
    return res.sendFile(indexPath);
  }
  return res.status(404).json({ message: 'Frontend index.html not found' });
});

// معالجة المسارات غير الموجودة
app.use((req, res) => {
  res.status(404).json({ message: 'Route not found' });
});

// معالجة أي خطأ عام
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ message: err.message || 'Internal server error' });
});

async function startServer() {
  if (!process.env.DATABASE_URL) {
    console.error('Missing DATABASE_URL environment variable');
  }
  if (!process.env.JWT_SECRET) {
    console.error('Missing JWT_SECRET environment variable');
  }

  app.listen(PORT, HOST, () => {
    console.log(`Server running on http://${HOST}:${PORT}`);
  });
}

startServer();

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { PrismaClient } = require('@prisma/client');

const app = express();
const prisma = new PrismaClient();

const PORT = Number(process.env.PORT) || 8080;
const HOST = '0.0.0.0';

const extraOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const allowedOrigins = [
  'https://yasso-website.fly.dev',
  'http://127.0.0.1:5500',
  'http://localhost:5500',
  'http://127.0.0.1:3000',
  'http://localhost:3000',
  ...extraOrigins
];

function isOriginAllowed(origin) {
  if (!origin) return true;
  if (allowedOrigins.includes(origin)) return true;
  if (/^https?:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin)) return true;
  if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origin)) return true;
  return false;
}

const corsOptions = {
  origin(origin, callback) {
    callback(null, isOriginAllowed(origin));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  optionsSuccessStatus: 204
};

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

app.use(express.json());

app.get('/health', async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({ status: 'ok', database: 'connected' });
  } catch (err) {
    console.error('Healthcheck DB error:', err.message);
    res.status(500).json({ status: 'error', database: 'disconnected' });
  }
});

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

app.use((req, res) => {
  res.status(404).json({ message: 'Route not found' });
});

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

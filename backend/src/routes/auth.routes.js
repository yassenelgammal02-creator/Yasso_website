const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();
const router = express.Router();

const JWT_SECRET = process.env.JWT_SECRET || 'yasso_secret_key_change_me';
const TOKEN_EXPIRES_IN = '7d';

function signToken(user) {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      role: user.role || 'STUDENT',
    },
    JWT_SECRET,
    { expiresIn: TOKEN_EXPIRES_IN }
  );
}

function extractToken(req) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (req.cookies && req.cookies.yasso_token) {
    return req.cookies.yasso_token;
  }
  return '';
}

async function getSafeUserById(userId) {
  try {
    const u = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        walletBalance: true,
      },
    });
    if (!u) return null;
    return {
      ...u,
      walletBalance: Number(u.walletBalance ?? 0),
    };
  } catch (err) {
    // احتياطي لو عمود walletBalance غير موجود في قاعدة البيانات الحالية
    const u = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
      },
    });
    if (!u) return null;
    return {
      ...u,
      walletBalance: 0,
    };
  }
}

// إنشاء حساب جديد
router.post('/register', async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!name || !email || !password) {
      return res.status(400).json({ message: 'يرجى إدخال الاسم والبريد الإلكتروني وكلمة المرور.' });
    }

    if (password.length < 6) {
      return res.status(400).json({ message: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.' });
    }

    const existing = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });

    if (existing) {
      return res.status(409).json({ message: 'هذا البريد الإلكتروني مسجل بالفعل.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    let created;
    try {
      created = await prisma.user.create({
        data: {
          name,
          email,
          passwordHash,
          role: 'STUDENT',
          walletBalance: 0,
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          walletBalance: true,
        },
      });
    } catch (err) {
      created = await prisma.user.create({
        data: {
          name,
          email,
          passwordHash,
          role: 'STUDENT',
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
        },
      });
      created.walletBalance = 0;
    }

    const token = signToken(created);
    return res.status(201).json({
      message: 'تم إنشاء الحساب بنجاح.',
      token,
      user: {
        ...created,
        walletBalance: Number(created.walletBalance ?? 0),
      },
    });
  } catch (err) {
    next(err);
  }
});

// تسجيل الدخول
router.post('/login', async (req, res, next) => {
  try {
    const normalizedEmail = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!normalizedEmail || !password) {
      return res.status(400).json({ message: 'يرجى إدخال البريد الإلكتروني وكلمة المرور.' });
    }

    let userRecord;
    try {
      userRecord = await prisma.user.findUnique({
        where: { email: normalizedEmail },
        select: {
          id: true,
          name: true,
          email: true,
          passwordHash: true,
          role: true,
          walletBalance: true,
        },
      });
    } catch (err) {
      // احتياطي في حال عدم وجود عمود walletBalance في قاعدة البيانات الحالية
      userRecord = await prisma.user.findUnique({
        where: { email: normalizedEmail },
        select: {
          id: true,
          name: true,
          email: true,
          passwordHash: true,
          role: true,
        },
      });
      if (userRecord) {
        userRecord.walletBalance = 0;
      }
    }

    if (!userRecord || !userRecord.passwordHash) {
      return res.status(401).json({ message: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' });
    }

    const validPassword = await bcrypt.compare(password, userRecord.passwordHash);
    if (!validPassword) {
      return res.status(401).json({ message: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' });
    }

    const safeUser = {
      id: userRecord.id,
      name: userRecord.name,
      email: userRecord.email,
      role: userRecord.role || 'STUDENT',
      walletBalance: Number(userRecord.walletBalance ?? 0),
    };

    const token = signToken(safeUser);
    return res.json({
      message: 'تم تسجيل الدخول بنجاح.',
      token,
      user: safeUser,
    });
  } catch (err) {
    next(err);
  }
});

// بيانات المستخدم الحالي
router.get('/me', async (req, res, next) => {
  try {
    const token = extractToken(req);
    if (!token) {
      return res.status(401).json({ message: 'يلزم تسجيل الدخول أولاً.' });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, JWT_SECRET);
    } catch (err) {
      return res.status(401).json({ message: 'انتهت صلاحية الجلسة، يرجى تسجيل الدخول مرة أخرى.' });
    }

    const user = await getSafeUserById(decoded.id);
    if (!user) {
      return res.status(404).json({ message: 'المستخدم غير موجود.' });
    }

    return res.json({ user });
  } catch (err) {
    next(err);
  }
});

// تسجيل الخروج
router.post('/logout', (req, res) => {
  res.clearCookie('yasso_token');
  return res.json({ message: 'تم تسجيل الخروج بنجاح.' });
});

module.exports = router;

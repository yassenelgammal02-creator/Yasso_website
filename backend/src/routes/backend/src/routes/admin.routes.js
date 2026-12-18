const express = require('express');
const jwt = require('jsonwebtoken');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();
const router = express.Router();

const JWT_SECRET = process.env.JWT_SECRET || 'yasso_secret_key_change_me';

function getTokenFromReq(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  if (req.cookies && req.cookies.yasso_token) return req.cookies.yasso_token;
  return '';
}

function getAuthenticatedUserId(req) {
  const token = getTokenFromReq(req);
  if (!token) return '';
  const decoded = jwt.verify(token, JWT_SECRET);
  return String(decoded.id || decoded.userId || '').trim();
}

async function requireAdmin(req, res, next) {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      return res.status(401).json({ message: 'يلزم تسجيل الدخول أولاً.' });
    }
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true },
    });
    if (!user) {
      return res.status(401).json({ message: 'الحساب غير موجود.' });
    }
    if (String(user.role || '').toUpperCase() !== 'ADMIN') {
      return res.status(403).json({ message: 'هذا الإجراء متاح لحساب الأدمن فقط.' });
    }
    req.adminUser = user;
    next();
  } catch (err) {
    return res.status(401).json({ message: 'الجلسة غير صالحة أو منتهية.' });
  }
}

// جلب طلبات الشحن الخاصة بالمستخدم الحالي
router.get('/payments/my', async (req, res, next) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      return res.status(401).json({ message: 'يلزم تسجيل الدخول أولاً.' });
    }

    const topups = await prisma.topupRequest.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });

    return res.json({ topups });
  } catch (err) {
    return res.status(401).json({ message: 'الجلسة غير صالحة أو منتهية.' });
  }
});

// جلب كل طلبات شحن المحفظة (للأدمن)
router.get('/payments', requireAdmin, async (req, res, next) => {
  try {
    const topups = await prisma.topupRequest.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        user: {
          select: { id: true, name: true, email: true },
        },
      },
    });
    return res.json({ topups });
  } catch (err) {
    next(err);
  }
});

// اعتماد طلب شحن وإضافة المبلغ لرصيد المستخدم
router.post('/payments/:id/approve', requireAdmin, async (req, res, next) => {
  try {
    const id = req.params.id;
    const result = await prisma.$transaction(async (tx) => {
      const topup = await tx.topupRequest.findUnique({ where: { id } });
      if (!topup) {
        return { error: 404, message: 'طلب الشحن غير موجود.' };
      }
      if (String(topup.status).toUpperCase() !== 'PENDING') {
        return { error: 400, message: 'تمت معالجة هذا الطلب مسبقاً.' };
      }

      const updatedTopup = await tx.topupRequest.update({
        where: { id },
        data: { status: 'APPROVED' },
      });

      const updatedUser = await tx.user.update({
        where: { id: topup.userId },
        data: {
          walletBalance: { increment: Number(topup.amount || 0) },
        },
        select: { id: true, walletBalance: true },
      });

      return { topup: updatedTopup, user: updatedUser };
    });

    if (result.error) {
      return res.status(result.error).json({ message: result.message });
    }
    return res.json({ message: 'تم اعتماد الطلب وإضافة الرصيد.', ...result });
  } catch (err) {
    next(err);
  }
});

// رفض طلب شحن
router.post('/payments/:id/reject', requireAdmin, async (req, res, next) => {
  try {
    const id = req.params.id;
    const topup = await prisma.topupRequest.findUnique({ where: { id } });
    if (!topup) {
      return res.status(404).json({ message: 'طلب الشحن غير موجود.' });
    }
    if (String(topup.status).toUpperCase() !== 'PENDING') {
      return res.status(400).json({ message: 'تمت معالجة هذا الطلب مسبقاً.' });
    }

    const updated = await prisma.topupRequest.update({
      where: { id },
      data: { status: 'REJECTED' },
    });
    return res.json({ message: 'تم رفض طلب الشحن.', topup: updated });
  } catch (err) {
    next(err);
  }
});

// جلب الحسابات المسجلة مع الكورسات المشترك فيها كل حساب
router.get('/admin/users', requireAdmin, async (req, res, next) => {
  try {
    const users = await prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        walletBalance: true,
        createdAt: true,
        enrollments: {
          include: {
            course: {
              select: { id: true, title: true, price: true },
            },
          },
        },
      },
    });

    const formatted = users.map((u) => {
      const items = (u.enrollments || [])
        .filter((e) => e.course)
        .map((e) => ({
          courseId: e.course.id,
          title: e.course.title,
          price: Number(e.course.price || 0),
        }));

      return {
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        walletBalance: Number(u.walletBalance ?? 0),
        enrolledCourses: items.map((i) => i.title),
        enrollments: items,
      };
    });

    return res.json({ users: formatted });
  } catch (err) {
    next(err);
  }
});

// تغيير دور المستخدم (STUDENT / ADMIN)
router.patch('/admin/users/:id/role', requireAdmin, async (req, res, next) => {
  try {
    const role = String(req.body.role || '').toUpperCase();
    if (!['STUDENT', 'ADMIN'].includes(role)) {
      return res.status(400).json({ message: 'قيمة الدور غير صحيحة.' });
    }
    const user = await prisma.user.update({
      where: { id: req.params.id },
      data: { role },
      select: { id: true, name: true, email: true, role: true, walletBalance: true },
    });
    return res.json({ message: 'تم تحديث دور الحساب.', user });
  } catch (err) {
    next(err);
  }
});

// تعديل رصيد المحفظة لحساب معين
router.patch('/admin/users/:id/balance', requireAdmin, async (req, res, next) => {
  try {
    const walletBalance = Number(req.body.walletBalance);
    if (Number.isNaN(walletBalance) || walletBalance < 0) {
      return res.status(400).json({ message: 'قيمة الرصيد غير صحيحة.' });
    }
    const user = await prisma.user.update({
      where: { id: req.params.id },
      data: { walletBalance },
      select: { id: true, name: true, email: true, role: true, walletBalance: true },
    });
    return res.json({ message: 'تم تحديث رصيد الحساب.', user });
  } catch (err) {
    next(err);
  }
});

// فتح كورس لطالب يدوياً من لوحة الإدارة
router.post('/admin/enrollments/grant', requireAdmin, async (req, res, next) => {
  try {
    const userId = String(req.body.userId || '').trim();
    const courseId = String(req.body.courseId || '').trim();

    if (!userId || !courseId) {
      return res.status(400).json({ message: 'يرجى اختيار الحساب والكورس.' });
    }

    const [user, course] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true } }),
      prisma.course.findUnique({ where: { id: courseId }, select: { id: true, title: true } }),
    ]);

    if (!user) return res.status(404).json({ message: 'الحساب غير موجود.' });
    if (!course) return res.status(404).json({ message: 'الكورس غير موجود.' });

    await prisma.enrollment.upsert({
      where: {
        userId_courseId: { userId, courseId },
      },
      update: {},
      create: { userId, courseId },
    });

    return res.json({
      message: `تم فتح كورس "${course.title}" للحساب ${user.name || user.email}.`,
    });
  } catch (err) {
    next(err);
  }
});

// قفل / إلغاء اشتراك طالب في كورس من لوحة الإدارة
router.post('/admin/enrollments/revoke', requireAdmin, async (req, res, next) => {
  try {
    const userId = String(req.body.userId || '').trim();
    const courseId = String(req.body.courseId || '').trim();

    if (!userId || !courseId) {
      return res.status(400).json({ message: 'يرجى تحديد الحساب والكورس.' });
    }

    await prisma.enrollment.deleteMany({
      where: { userId, courseId },
    });

    return res.json({ message: 'تم قفل / إلغاء الكورس عن الحساب بنجاح.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

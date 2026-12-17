const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { PrismaClient } = require("@prisma/client");

const router = express.Router();
const prisma = new PrismaClient();

const JWT_SECRET = process.env.JWT_SECRET || "elhalouf_station_dev_secret";
const COOKIE_NAME = process.env.COOKIE_NAME || "elhalouf_token";

function signToken(user) {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      role: user.role,
    },
    JWT_SECRET,
    { expiresIn: "7d" }
  );
}

function setAuthCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

function extractToken(req) {
  const authHeader = req.headers.authorization || "";
  if (authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  if (req.cookies && req.cookies[COOKIE_NAME]) {
    return req.cookies[COOKIE_NAME];
  }
  if (req.cookies && req.cookies.token) {
    return req.cookies.token;
  }
  return "";
}

async function getAuthenticatedUser(req) {
  const token = extractToken(req);
  if (!token) return null;

  const decoded = jwt.verify(token, JWT_SECRET);
  if (!decoded || !decoded.id) return null;

  const user = await prisma.user.findUnique({
    where: { id: decoded.id },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      walletEgp: true,
      createdAt: true,
    },
  });

  return user;
}

// إنشاء حساب جديد
router.post("/register", async (req, res) => {
  try {
    const name = String(req.body?.name || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");

    if (!name || !email || !password) {
      return res.status(400).json({
        ok: false,
        message: "الاسم والبريد الإلكتروني وكلمة المرور مطلوبة",
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        ok: false,
        message: "كلمة المرور يجب ألا تقل عن 6 أحرف",
      });
    }

    const existingUser = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });

    if (existingUser) {
      return res.status(409).json({
        ok: false,
        message: "هذا البريد الإلكتروني مسجل بالفعل",
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const user = await prisma.user.create({
      data: {
        name,
        email,
        passwordHash,
        role: "STUDENT",
        walletEgp: 0,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        walletEgp: true,
        createdAt: true,
      },
    });

    const token = signToken(user);
    setAuthCookie(res, token);

    return res.status(201).json({
      ok: true,
      message: "تم إنشاء الحساب بنجاح",
      token,
      user,
    });
  } catch (err) {
    console.error("Register Error:", err);
    return res.status(500).json({
      ok: false,
      message: err.message || "حدث خطأ أثناء إنشاء الحساب",
    });
  }
});

// تسجيل الدخول
router.post("/login", async (req, res) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");

    if (!email || !password) {
      return res.status(400).json({
        ok: false,
        message: "البريد الإلكتروني وكلمة المرور مطلوبان",
      });
    }

    const userRecord = await prisma.user.findUnique({
      where: { email },
    });

    if (!userRecord || !userRecord.passwordHash) {
      return res.status(401).json({
        ok: false,
        message: "بيانات الدخول غير صحيحة",
      });
    }

    const validPassword = await bcrypt.compare(password, userRecord.passwordHash);
    if (!validPassword) {
      return res.status(401).json({
        ok: false,
        message: "بيانات الدخول غير صحيحة",
      });
    }

    const user = {
      id: userRecord.id,
      name: userRecord.name,
      email: userRecord.email,
      role: userRecord.role,
      walletEgp: userRecord.walletEgp,
      createdAt: userRecord.createdAt,
    };

    const token = signToken(user);
    setAuthCookie(res, token);

    return res.status(200).json({
      ok: true,
      message: "تم تسجيل الدخول بنجاح",
      token,
      user,
    });
  } catch (err) {
    console.error("Login Error:", err);
    return res.status(500).json({
      ok: false,
      message: err.message || "حدث خطأ أثناء تسجيل الدخول",
    });
  }
});

// بيانات المستخدم الحالي
router.get("/me", async (req, res) => {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return res.status(401).json({
        ok: false,
        message: "غير مسجل الدخول",
      });
    }

    return res.status(200).json({
      ok: true,
      user,
    });
  } catch (err) {
    console.error("Me Error:", err);
    return res.status(401).json({
      ok: false,
      message: "جلسة غير صالحة أو منتهية",
    });
  }
});

// جلب جميع المستخدمين (لصلاحية ADMIN فقط)
router.get("/users", async (req, res) => {
  try {
    const requester = await getAuthenticatedUser(req);
    if (!requester) {
      return res.status(401).json({
        ok: false,
        message: "يجب تسجيل الدخول أولاً",
      });
    }

    if (String(requester.role).toUpperCase() !== "ADMIN") {
      return res.status(403).json({
        ok: false,
        message: "هذا المسار متاح لصلاحية ADMIN فقط",
      });
    }

    const users = await prisma.user.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        walletEgp: true,
        createdAt: true,
      },
    });

    return res.status(200).json({
      ok: true,
      users,
    });
  } catch (err) {
    console.error("Get Users Error:", err);
    return res.status(500).json({
      ok: false,
      message: err.message || "حدث خطأ أثناء جلب المستخدمين",
    });
  }
});

// تسجيل الخروج
router.post("/logout", (req, res) => {
  res.clearCookie(COOKIE_NAME);
  res.clearCookie("token");
  return res.status(200).json({
    ok: true,
    message: "تم تسجيل الخروج",
  });
});

module.exports = router;
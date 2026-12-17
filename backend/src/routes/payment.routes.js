const express = require("express");
const jwt = require("jsonwebtoken");
const { PrismaClient } = require("@prisma/client");

const router = express.Router();
const prisma = new PrismaClient();

const JWT_SECRET = process.env.JWT_SECRET || "elhalouf_station_dev_secret";
const COOKIE_NAME = process.env.COOKIE_NAME || "elhalouf_token";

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

async function getRequester(req) {
  const token = extractToken(req);
  if (!token) return null;

  const decoded = jwt.verify(token, JWT_SECRET);
  if (!decoded || !decoded.id) return null;

  return prisma.user.findUnique({
    where: { id: decoded.id },
    select: { id: true, name: true, email: true, role: true, walletEgp: true },
  });
}

router.post("/topup", async (req, res) => {
  try {
    const requester = await getRequester(req);
    if (!requester) {
      return res.status(401).json({
        ok: false,
        message: "يجب تسجيل الدخول أولاً",
      });
    }

    const amount = Number(req.body?.amount);
    const note = String(req.body?.note || "").trim();
    const proofUrl = String(req.body?.proofUrl || req.body?.proofImage || "manual-transfer").trim();

    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({
        ok: false,
        message: "أدخل مبلغاً صحيحاً أكبر من صفر",
      });
    }

    if (!note && !proofUrl) {
      return res.status(400).json({
        ok: false,
        message: "أدخل رقم عملية التحويل أو أرفق صورة التحويل",
      });
    }

    const created = await prisma.topupRequest.create({
      data: {
        userId: requester.id,
        amountEgp: Math.round(amount),
        proofUrl,
        note: note || "إرفاق صورة إثبات تحويل",
        status: "PENDING",
      },
    });

    return res.status(201).json({
      ok: true,
      message: "تم إرسال طلب الشحن وصورة التحويل إلى حساب الأدمن للمراجعة",
      request: created,
    });
  } catch (err) {
    console.error("Topup Create Error:", err);
    return res.status(500).json({
      ok: false,
      message: err.message || "حدث خطأ أثناء إرسال طلب الشحن",
    });
  }
});

router.get("/topups", async (req, res) => {
  try {
    const requester = await getRequester(req);
    if (!requester) {
      return res.status(401).json({ ok: false, message: "يجب تسجيل الدخول أولاً" });
    }

    if (String(requester.role).toUpperCase() !== "ADMIN") {
      return res.status(403).json({ ok: false, message: "هذا القسم متاح لحساب الأدمن فقط" });
    }

    const requests = await prisma.topupRequest.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        user: {
          select: { id: true, name: true, email: true, walletEgp: true },
        },
      },
    });

    return res.status(200).json({ ok: true, requests });
  } catch (err) {
    console.error("Get Topups Error:", err);
    return res.status(500).json({ ok: false, message: err.message || "حدث خطأ أثناء جلب طلبات الشحن" });
  }
});

router.post("/topups/:id/approve", async (req, res) => {
  try {
    const requester = await getRequester(req);
    if (!requester) {
      return res.status(401).json({ ok: false, message: "يجب تسجيل الدخول أولاً" });
    }

    if (String(requester.role).toUpperCase() !== "ADMIN") {
      return res.status(403).json({ ok: false, message: "هذا الإجراء متاح لحساب الأدمن فقط" });
    }

    const topupId = req.params.id;
    const topup = await prisma.topupRequest.findUnique({ where: { id: topupId } });

    if (!topup) {
      return res.status(404).json({ ok: false, message: "طلب الشحن غير موجود" });
    }

    if (String(topup.status).toUpperCase() !== "PENDING") {
      return res.status(400).json({ ok: false, message: "تمت مراجعة هذا الطلب مسبقاً" });
    }

    const amountToAdd = Number(topup.amountEgp || 0);

    await prisma.$transaction([
      prisma.topupRequest.update({
        where: { id: topupId },
        data: { status: "APPROVED", reviewedAt: new Date() },
      }),
      prisma.user.update({
        where: { id: topup.userId },
        data: { walletEgp: { increment: amountToAdd } },
      }),
    ]);

    return res.status(200).json({
      ok: true,
      message: "تم اعتماد الطلب وإضافة الرصيد للطالب بنجاح",
    });
  } catch (err) {
    console.error("Approve Topup Error:", err);
    return res.status(500).json({ ok: false, message: err.message || "حدث خطأ أثناء اعتماد الطلب" });
  }
});

module.exports = router;
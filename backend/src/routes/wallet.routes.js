import { Router } from "express";
import { PrismaClient, Prisma } from "@prisma/client";

const prisma = new PrismaClient();
const router = Router();

// جلب رصيد الطالب وسجل حركات الفلوس
router.get("/:userId", async (req, res) => {
  try {
    const userId = Number(req.params.userId);
    if (!Number.isInteger(userId) || userId <= 0) {
      return res.status(400).json({ ok: false, message: "رقم مستخدم غير صحيح" });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        phone: true,
        walletEgp: true,
        walletTxs: {
          orderBy: { createdAt: "desc" },
          take: 20,
        },
      },
    });

    if (!user) {
      return res.status(404).json({ ok: false, message: "المستخدم غير موجود" });
    }

    return res.json({
      ok: true,
      balanceEgp: Number(user.walletEgp),
      user,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, message: err.message });
  }
});

// تحويل / شحن رصيد حقيقية في قاعدة البيانات مع معاملة ذرية (Transaction)
router.post("/deposit", async (req, res) => {
  try {
    const { userId, amountEgp, provider = "TRANSFER", note = "" } = req.body;
    const numericUserId = Number(userId);
    const amount = Number(amountEgp);

    if (!Number.isInteger(numericUserId) || numericUserId <= 0) {
      return res.status(400).json({ ok: false, message: "userId مطلوب وصحيح" });
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ ok: false, message: "المبلغ يجب أن يكون أكبر من صفر" });
    }

    const decimalAmount = new Prisma.Decimal(amount.toFixed(2));
    const referenceCode = `TX-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;

    const result = await prisma.$transaction(async (tx) => {
      const existingUser = await tx.user.findUnique({ where: { id: numericUserId } });
      if (!existingUser) {
        throw new Error("USER_NOT_FOUND");
      }

      const updatedUser = await tx.user.update({
        where: { id: numericUserId },
        data: {
          walletEgp: { increment: decimalAmount },
        },
        select: { id: true, name: true, phone: true, walletEgp: true },
      });

      const transaction = await tx.walletTransaction.create({
        data: {
          userId: numericUserId,
          type: "DEPOSIT",
          status: "COMPLETED",
          amountEgp: decimalAmount,
          referenceCode,
          provider,
          note: note || "تحويل / شحن رصيد للمحفظة",
          completedAt: new Date(),
        },
      });

      return { updatedUser, transaction };
    });

    return res.json({
      ok: true,
      message: "تم تحويل وإضافة الرصيد بنجاح",
      balanceEgp: Number(result.updatedUser.walletEgp),
      transaction: result.transaction,
    });
  } catch (err) {
    if (err.message === "USER_NOT_FOUND") {
      return res.status(404).json({ ok: false, message: "المستخدم غير موجود" });
    }
    return res.status(500).json({ ok: false, message: err.message });
  }
});

// دفع ثمن كورس من رصيد المحفظة وفتح الاشتراك فوراً
router.post("/pay-course", async (req, res) => {
  try {
    const { userId, courseId } = req.body;
    const uId = Number(userId);
    const cId = Number(courseId);

    if (!Number.isInteger(uId) || !Number.isInteger(cId)) {
      return res.status(400).json({ ok: false, message: "بيانات غير صحيحة" });
    }

    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: uId } });
      const course = await tx.course.findUnique({ where: { id: cId } });

      if (!user || !course) {
        throw new Error("NOT_FOUND");
      }

      const existingEnrollment = await tx.enrollment.findUnique({
        where: { userId_courseId: { userId: uId, courseId: cId } },
      });
      if (existingEnrollment) {
        return { alreadyEnrolled: true, balanceEgp: Number(user.walletEgp) };
      }

      if (user.walletEgp.lt(course.priceEgp)) {
        throw new Error("INSUFFICIENT_BALANCE");
      }

      const updatedUser = await tx.user.update({
        where: { id: uId },
        data: { walletEgp: { decrement: course.priceEgp } },
      });

      await tx.enrollment.create({
        data: { userId: uId, courseId: cId },
      });

      const txRecord = await tx.walletTransaction.create({
        data: {
          userId: uId,
          type: "COURSE_PURCHASE",
          status: "COMPLETED",
          amountEgp: course.priceEgp,
          referenceCode: `CRS-${Date.now()}-${uId}-${cId}`,
          provider: "WALLET",
          note: `اشتراك كورس: ${course.title}`,
          completedAt: new Date(),
        },
      });

      return {
        alreadyEnrolled: false,
        balanceEgp: Number(updatedUser.walletEgp),
        transaction: txRecord,
      };
    });

    return res.json({
      ok: true,
      message: result.alreadyEnrolled
        ? "الطالب مشترك بالفعل في الكورس"
        : "تم خصم المبلغ من المحفظة وفتح الكورس بنجاح",
      ...result,
    });
  } catch (err) {
    if (err.message === "NOT_FOUND") {
      return res.status(404).json({ ok: false, message: "المستخدم أو الكورس غير موجود" });
    }
    if (err.message === "INSUFFICIENT_BALANCE") {
      return res.status(400).json({ ok: false, message: "رصيد المحفظة غير كافٍ لشراء الكورس" });
    }
    return res.status(500).json({ ok: false, message: err.message });
  }
});

export default router;
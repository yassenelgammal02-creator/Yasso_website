const express = require("express");
const { PrismaClient } = require("@prisma/client");
const { requireAuth, requireStaff } = require("../middleware/auth.middleware");

const router = express.Router();
const prisma = new PrismaClient();

// عرض كل الكورسات مع محاضراتها
router.get("/", async (req, res) => {
  try {
    const courses = await prisma.course.findMany({
      where: { isPublished: true },
      orderBy: { createdAt: "desc" },
      include: {
        lessons: {
          orderBy: { order: "asc" },
        },
      },
    });
    return res.json({ courses });
  } catch (err) {
    return res.status(500).json({ message: "حدث خطأ أثناء تحميل الكورسات" });
  }
});

// عرض كورس واحد بتفاصيله ومحاضراته
router.get("/:id", async (req, res) => {
  try {
    const course = await prisma.course.findUnique({
      where: { id: req.params.id },
      include: {
        lessons: {
          orderBy: { order: "asc" },
        },
      },
    });

    if (!course) {
      return res.status(404).json({ message: "الكورس غير موجود" });
    }

    return res.json({ course });
  } catch (err) {
    return res.status(500).json({ message: "حدث خطأ أثناء تحميل بيانات الكورس" });
  }
});

// إضافة كورس جديد (مستر / مطور فقط)
router.post("/", requireAuth, requireStaff, async (req, res) => {
  try {
    const { title, description, priceEgp, grade, isPublished } = req.body;

    if (!title || !description) {
      return res.status(400).json({ message: "عنوان الكورس ووصفه مطلوبان" });
    }

    const course = await prisma.course.create({
      data: {
        title: String(title).trim(),
        description: String(description).trim(),
        priceEgp: Number(priceEgp) || 0,
        grade: grade ? String(grade).trim() : null,
        isPublished: isPublished !== undefined ? Boolean(isPublished) : true,
      },
      include: { lessons: true },
    });

    return res.status(201).json({ course });
  } catch (err) {
    return res.status(500).json({ message: "تعذر إنشاء الكورس" });
  }
});

// إضافة محاضرة داخل كورس (مستر / مطور فقط)
router.post("/:courseId/lessons", requireAuth, requireStaff, async (req, res) => {
  try {
    const { courseId } = req.params;
    const { title, videoUrl, notes, order } = req.body;

    if (!title) {
      return res.status(400).json({ message: "عنوان المحاضرة مطلوب" });
    }

    const course = await prisma.course.findUnique({ where: { id: courseId } });
    if (!course) {
      return res.status(404).json({ message: "الكورس غير موجود" });
    }

    const lesson = await prisma.lesson.create({
      data: {
        courseId,
        title: String(title).trim(),
        videoUrl: videoUrl ? String(videoUrl).trim() : null,
        notes: notes ? String(notes).trim() : null,
        order: Number(order) || 1,
      },
    });

    return res.status(201).json({ lesson });
  } catch (err) {
    return res.status(500).json({ message: "تعذر إضافة المحاضرة" });
  }
});

// حذف كورس (مستر / مطور فقط)
router.delete("/:id", requireAuth, requireStaff, async (req, res) => {
  try {
    await prisma.course.delete({ where: { id: req.params.id } });
    return res.json({ message: "تم حذف الكورس بنجاح" });
  } catch (err) {
    return res.status(404).json({ message: "الكورس غير موجود أو تعذر حذفه" });
  }
});

// حذف محاضرة (مستر / مطور فقط)
router.delete("/lessons/:lessonId", requireAuth, requireStaff, async (req, res) => {
  try {
    await prisma.lesson.delete({ where: { id: req.params.lessonId } });
    return res.json({ message: "تم حذف المحاضرة بنجاح" });
  } catch (err) {
    return res.status(404).json({ message: "المحاضرة غير موجودة أو تعذر حذفها" });
  }
});
const jwt = require("jsonwebtoken");
const JWT_SECRET = process.env.JWT_SECRET || "elhalouf_station_dev_secret";

// الاشتراك في كورس
router.post("/:id/enroll", async (req, res) => {
  try {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : req.cookies?.token || "";

    if (!token) {
      return res.status(401).json({
        ok: false,
        message: "يجب تسجيل الدخول أولاً",
      });
    }

    const decoded = jwt.verify(token, JWT_SECRET);
    const userId = decoded.id;
    const courseId = req.params.id;

    const course = await prisma.course.findUnique({
      where: { id: courseId },
    });

    if (!course) {
      return res.status(404).json({
        ok: false,
        message: "الكورس غير موجود",
      });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      return res.status(404).json({
        ok: false,
        message: "المستخدم غير موجود",
      });
    }

    const price = Number(course.priceEgp ?? course.price ?? 0);
    const wallet = Number(user.walletEgp ?? 0);
if (prisma.enrollment && typeof prisma.enrollment.findFirst === "function") {
      const existing = await prisma.enrollment.findFirst({
        where: { userId, courseId },
      });

      if (existing) {
        return res.status(409).json({
          ok: false,
          message: "أنت مشترك بالفعل في هذا الكورس",
        });
      }

      await prisma.$transaction([
        prisma.user.update({
          where: { id: userId },
          data: { walletEgp: { decrement: price } },
        }),
        prisma.enrollment.create({
          data: { userId, courseId },
        }),
      ]);
    } else if (price > 0) {
      await prisma.user.update({
        where: { id: userId },
        data: { walletEgp: { decrement: price } },
      });
    }

    return res.status(201).json({
      ok: true,
      message: "تم الاشتراك في الكورس بنجاح",
    });
  } catch (err) {
    console.error("Enroll Error:", err);
    return res.status(500).json({
      ok: false,
      message: err.message || "حدث خطأ أثناء الاشتراك",
    });
  }
});
module.exports = router;
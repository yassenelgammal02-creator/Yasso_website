const jwt = require("jsonwebtoken");
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || "";
    const bearerToken = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : null;
    const token = bearerToken || req.cookies?.token;

    if (!token) {
      return res.status(401).json({ message: "غير مصرح لك بالدخول، سجل دخول أولاً" });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const userId = decoded.userId || decoded.id || decoded.sub;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        walletEgp: true,
        createdAt: true,
      },
    });

    if (!user) {
      return res.status(401).json({ message: "الحساب غير موجود" });
    }

    req.user = user;
    return next();
  } catch (err) {
    return res.status(401).json({ message: "جلسة الدخول غير صالحة أو منتهية" });
  }
}

function requireStaff(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ message: "سجل دخول أولاً" });
  }

  if (!["INSTRUCTOR", "ADMIN"].includes(req.user.role)) {
    return res.status(403).json({ message: "هذا الإجراء مخصص للمستر أو المطور فقط" });
  }

  return next();
}

module.exports = { requireAuth, requireStaff };
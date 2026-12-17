require("dotenv").config();
const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");

const { requireAuth } = require("./middleware/auth.middleware");
const authRoutes = require("./routes/auth.routes");
const courseRoutes = require("./routes/course.routes");
const paymentRoutes = require("./routes/payment.routes");

const app = express();
const PORT = Number(process.env.PORT) || 4000;

// 1. إعدادات CORS وقراءة البيانات
const allowedOrigins = process.env.CLIENT_ORIGIN
  ? process.env.CLIENT_ORIGIN.split(",").map((origin) => origin.trim()).filter(Boolean)
  : true;

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);

app.use(express.json({ limit: "15mb" }));
app.use(express.urlencoded({ extended: true, limit: "15mb" }));
app.use(cookieParser());

// تسجيل الطلبات في التيرمينال لمتابعة أي مسار أو خطأ
app.use((req, res, next) => {
  const start = Date.now();
  res.on("finish", () => {
    const ms = Date.now() - start;
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${ms}ms)`);
  });
  next();
});

// 2. مسارات الفحص الأساسية
app.get("/", (req, res) => {
  return res.status(200).json({
    ok: true,
    platform: "Elhalouf Station",
    slogan: "طول مانت معانا هتقفل متفوق ويانا",
    message: "الخادم الخلفي يعمل بنجاح",
  });
});

app.get("/api/health", (req, res) => {
  return res.status(200).json({
    ok: true,
    service: "elhalouf-station-backend",
  });
});

// 3. ربط مسارات المصادقة والكورسات والمدفوعات
app.use("/api/auth", authRoutes);
app.use("/auth", authRoutes);

app.use("/api/courses", courseRoutes);
app.use("/courses", courseRoutes);

app.use("/api/payments", paymentRoutes);
app.use("/api/topups", paymentRoutes);
app.use("/payments", paymentRoutes);

// 4. معالجة المسارات غير الموجودة (404)
app.use((req, res) => {
  return res.status(404).json({
    ok: false,
    message: `المسار ${req.method} ${req.originalUrl} غير موجود على السيرفر`,
  });
});

// 5. معالجة الأخطاء العامة
app.use((err, req, res, next) => {
  console.error("Server Error:", err);
  const status = err.status || err.statusCode || 500;
  return res.status(status).json({
    ok: false,
    message: err.message || "حدث خطأ غير متوقع في السيرفر",
  });
});

app.listen(PORT, () => {
  console.log("==========================================");
  console.log(`Elhalouf Station Server running on port ${PORT}`);
  console.log("==========================================");
});
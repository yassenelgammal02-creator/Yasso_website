function getFallbackHtml() {
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Yasso | منصة الحلّوف</title>
  <style>
    body { font-family: Arial, sans-serif; background: #f4f6fb; color: #0f172a; padding: 24px; }
    .box { max-width: 900px; margin: 0 auto; background: #fff; padding: 20px; border-radius: 12px; border: 1px solid #e2e8f0; }
    input, select, textarea { width: 100%; padding: 10px; margin: 6px 0 12px; border: 1px solid #cbd5e1; border-radius: 8px; }
    button { padding: 10px 16px; border: 0; border-radius: 8px; background: #2563eb; color: #fff; font-weight: bold; cursor: pointer; }
    .row { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
    .card { border: 1px solid #e2e8f0; padding: 12px; border-radius: 8px; margin-bottom: 10px; background: #f8fafc; }
    .hidden { display: none; }
  </style>
</head>
<body>
  <div class="box">
    <h2>Yasso · منصة الحلّوف</h2>
    <div id="status" style="margin-bottom:12px; color:#475569;"></div>

    <div id="auth-box">
      <div class="row">
        <button id="btn-login" type="button">تسجيل الدخول</button>
        <button id="btn-reg" type="button" style="background:#64748b;">حساب جديد</button>
      </div>
      <form id="auth-form">
        <div id="name-field" class="hidden">
          <label>الاسم</label>
          <input id="name" type="text" placeholder="اسمك" />
        </div>
        <label>البريد الإلكتروني</label>
        <input id="email" type="email" required />
        <label>كلمة المرور</label>
        <input id="password" type="password" required />
        <button type="submit">إرسال</button>
      </form>
      <div id="auth-msg" style="margin-top:10px; font-weight:bold;"></div>
    </div>

    <div id="app-box" class="hidden">
      <div class="row">
        <button id="logout-btn" type="button" style="background:#dc2626;">خروج</button>
        <button id="reload-courses-btn" type="button" style="background:#0f766e;">تحديث الكورسات</button>
      </div>
      <div id="user-info" class="card"></div>
      <h3>الكورسات</h3>
      <div id="courses"></div>
      <form id="topup-form" class="card">
        <h3>طلب شحن محفظة</h3>
        <label>المبلغ</label>
        <input id="topup-amount" type="number" min="1" required />
        <label>الطريقة</label>
        <select id="topup-method">
          <option value="VODAFONE_CASH">فودافون كاش</option>
          <option value="INSTAPAY">إنستاباي</option>
          <option value="BANK">تحويل بنكي</option>
        </select>
        <label>المرجع</label>
        <input id="topup-ref" type="text" required />
        <button type="submit">إرسال الطلب</button>
        <div id="topup-msg" style="margin-top:8px; font-weight:bold;"></div>
      </form>
    </div>
  </div>

  <script>
    const API = window.location.origin;
    let isRegister = false;
    const getTok = () => localStorage.getItem("yasso_token") || "";
    const setTok = (t) => t ? localStorage.setItem("yasso_token", t) : localStorage.removeItem("yasso_token");

    async function api(path, opts = {}) {
      const headers = Object.assign({ "Content-Type": "application/json" }, opts.headers || {});
      if (getTok()) headers["Authorization"] = "Bearer " + getTok();
      const res = await fetch(API + path, Object.assign({ credentials: "include" }, opts, { headers }));
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || data.error || ("خطأ " + res.status));
      return data;
    }

    function showApp(user) {
      document.getElementById("auth-box").classList.toggle("hidden", !!user);
      document.getElementById("app-box").classList.toggle("hidden", !user);
      if (user) {
        const bal = Number(user.walletBalance ?? user.balance ?? 0).toFixed(2);
        document.getElementById("user-info").textContent = "المستخدم: " + (user.name || user.email) + " | الرصيد: " + bal + " جنيه";
        loadCourses();
      }
    }

    async function loadCourses() {
      const wrap = document.getElementById("courses");
      try {
        const d = await api("/api/courses");
        const list = Array.isArray(d) ? d : (d.courses || []);
        wrap.innerHTML = list.length ? list.map(c =>
          '<div class="card"><strong>' + (c.title || "") + '</strong><div>' + (c.description || "") + '</div><div>السعر: ' + (Number(c.price || 0) === 0 ? "مجاني" : c.price + " جنيه") + '</div><button onclick="enroll(\'' + (c.id || c._id) + '\')" style="margin-top:8px;">' + (c.enrolled ? "مشترك" : "اشترك") + '</button></div>'
        ).join("") : "<div class='card'>لا توجد كورسات</div>";
      } catch (e) {
        wrap.textContent = e.message;
      }
    }

    window.enroll = async function(id) {
      try {
        await api("/api/courses/" + encodeURIComponent(id) + "/enroll", { method: "POST" });
        alert("تم الاشتراك");
        const me = await api("/api/auth/me");
        showApp(me.user || me);
      } catch (e) {
        alert(e.message);
      }
    };

    document.getElementById("btn-login").onclick = () => { isRegister = false; document.getElementById("name-field").classList.add("hidden"); };
    document.getElementById("btn-reg").onclick = () => { isRegister = true; document.getElementById("name-field").classList.remove("hidden"); };
    document.getElementById("reload-courses-btn").onclick = loadCourses;
    document.getElementById("logout-btn").onclick = () => { setTok(""); showApp(null); };

    document.getElementById("auth-form").onsubmit = async (e) => {
      e.preventDefault();
      const msg = document.getElementById("auth-msg");
      try {
        const path = isRegister ? "/api/auth/register" : "/api/auth/login";
        const body = {
          email: document.getElementById("email").value.trim(),
          password: document.getElementById("password").value
        };
        if (isRegister) body.name = document.getElementById("name").value.trim();
        const data = await api(path, { method: "POST", body: JSON.stringify(body) });
        if (data.token) setTok(data.token);
        const me = data.user || (await api("/api/auth/me").then(r => r.user || r));
        showApp(me);
        msg.textContent = "تم بنجاح";
      } catch (err) {
        msg.textContent = err.message;
      }
    };

    document.getElementById("topup-form").onsubmit = async (e) => {
      e.preventDefault();
      const msg = document.getElementById("topup-msg");
      try {
        await api("/api/wallet/topup", {
          method: "POST",
          body: JSON.stringify({
            amount: Number(document.getElementById("topup-amount").value),
            method: document.getElementById("topup-method").value,
            reference: document.getElementById("topup-ref").value.trim()
          })
        });
        msg.textContent = "تم إرسال طلب الشحن";
        e.target.reset();
      } catch (err) {
        msg.textContent = err.message;
      }
    };

    (async () => {
      try {
        const me = await api("/api/auth/me");
        showApp(me.user || me);
      } catch {
        showApp(null);
      }
    })();
  </script>
</body>
</html>`;
}

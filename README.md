# فريق المسلم أخو المسلم — النسخة الأساسية

مشروع ويب باستخدام HTML وCSS وJavaScript وNode.js وExpress وSQLite.

## 1) المتطلبات
- Node.js إصدار 20 أو أحدث.
- npm.
- اتصال بالإنترنت أول مرة لتثبيت الحزم.

## 2) التثبيت والتشغيل على Windows
افتح PowerShell داخل مجلد المشروع ثم نفّذ:

```powershell
npm install
Copy-Item .env.example .env
npm start
```

افتح: http://localhost:3000

لإيقاف الخادم: `Ctrl + C`.

## 3) حساب الإدارة الأول
عند أول تشغيل، ينشئ النظام حساب إدارة افتراضيًا إذا لم يوجد حساب إدارة:
- البريد: `admin@muslimbrother.local`
- كلمة المرور: `ChangeMe123!`

**غيّر كلمة المرور فور تسجيل الدخول في بيئة حقيقية.** بيانات الدخول الافتراضية للتطوير المحلي فقط.

## 4) الصفحات الحالية
- الصفحة العامة: `/`
- إنشاء حساب: `/register.html`
- تسجيل الدخول: `/login.html`
- لوحة المتبرع: `/donor.html`
- لوحة الإدارة: `/admin.html`

## 5) ما الذي يعمل في هذه النسخة؟
- إنشاء حساب متبرع وتسجيل الدخول والخروج.
- حفظ كلمات المرور بصورة مجزأة (bcrypt).
- جلسات تسجيل دخول.
- إرسال سجل تبرع مع العملة وطريقة الدفع والمرجع/ملاحظة.
- لوحة المتبرع لعرض تبرعاته وحالاتها.
- لوحة الإدارة لعرض التبرعات وتغيير حالتها إلى مقبول أو مرفوض.
- قاعدة SQLite تنشأ تلقائيًا في `data/team.db`.
- دعم واجهة أولي للعربية والتركية والإنجليزية.

## 6) ملاحظات مهمة قبل الاستخدام الحقيقي
هذه نسخة تأسيسية قابلة للتشغيل والتطوير وليست جاهزة بعد لنشرها مع بيانات مالية حقيقية:
- جلسات Express الافتراضية مخزنة في الذاكرة؛ يلزم إعداد مخزن جلسات دائم قبل النشر.
- يجب إعداد HTTPS، متغير SESSION_SECRET قوي، وتغيير بيانات الإدارة.
- رفع صور إثبات الدفع، إدارة الأسر والمساعدات، التصويت السري، سجل التدقيق، التقارير الشهرية والصلاحيات التفصيلية مراحل لاحقة.
- لا تدخل بيانات أسر حقيقية في هذه النسخة قبل إكمال ضوابط الخصوصية والصلاحيات.
- لا تحذف السجلات المالية المعتمدة؛ سنضيف لاحقًا آلية إلغاء موثقة وسجل تدقيق.

## 7) هيكل المشروع
```text
muslim-brother-team/
├── data/
├── public/
│   ├── css/
│   ├── js/
│   ├── images/
│   ├── index.html
│   ├── login.html
│   ├── register.html
│   ├── donor.html
│   └── admin.html
├── server/
│   ├── db.js
│   └── server.js
├── .env.example
├── .gitignore
└── package.json
```

## Separate administrator account

New installations no longer receive a hard-coded administrator account or a predictable default password. Create a separate administrator account from the project directory:

```bash
npm ci
npm run admin:create
```

Enter an administrator name, a new email address that is not already registered as a donor, and a password of at least 12 characters. The script creates a dedicated account with only the `admin` role. Donor registrations continue to receive only the `donor` role. The same login page routes administrators to `/admin.html` and donors to `/donor.html` based on their server-loaded roles.

### If you previously added admin to your donor account

Back up `data/team.db` first. In DB Browser for SQLite, use Execute SQL to remove only the accidental administrator role assignment (this leaves the donor role and all donations intact):

```sql
DELETE FROM user_roles
WHERE user_id = 1
  AND role_id = (SELECT id FROM roles WHERE name = 'admin');
```

Replace `1` with the donor account's actual user ID if different, then click **Write Changes**. Create the separate administrator account with `npm run admin:create`.

# خطة الترحيل لـ Firebase (Spark فقط)

الحالة: نظام الصيدلية شغال على localStorage (DbState v2). الهدف: Firestore + Auth حقيقي + Rules + نسخ احتياطي.

## الخطوات
1. مشروع Firebase جديد باسم `eh-pharmacy-system` (Spark، مفيش Blaze).
2. تفعيل Auth (Email/Password) + Firestore (production mode).
3. طبقة بيانات: `core/firebase.ts` + `core/store-fb.ts` بدل `store.ts` (نفس الواجهة: signals + save/load).
   - collections: items, batches, invoices, returns, purchases, suppliers, customers, customerPayments, users, settings, stockMoves.
4. Auth حقيقي: Firebase Auth للمستخدمين، وملف users/{uid} فيه role. تسجيل الدخول بالإيميل بدل اسم المستخدم (أو alias: username → email داخلي).
5. Rules: admin كامل، pharmacist قراءة/كتابة تشغيلية بدون settings/users، cashier بيع ومرتجعات فقط، viewer قراءة فقط. منع كتابة users/settings لغير الأدمن.
6. نسخ احتياطي: تصدير JSON لكل الـcollections (زر للأدمن) + استرجاع.
7. التحقق على اللايف: دخول admin/cashier، بيع، آجل، وتأكيد إن الكاشير مرفوض على reports/items cost من الـRules نفسها.

## مرجع
- أنماط جاهزة في /tmp/clinic-src و /tmp/pos-src: firestore.rules, rules.config.json, gen-rules.mjs, tests/rules.test.mjs
- مفتاح مشروع eh-demo-apps موجود، لكن الأفضل مشروع مستقل للصيدلية.

## ملاحظات
- مفيش أي خدمة مدفوعة. Spark بس.
- الحسابات الحالية: admin/pharmacist/cashier/demo بكلمة 1234 (تتجاب لـFirebase Auth).

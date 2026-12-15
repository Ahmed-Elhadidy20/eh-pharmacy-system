# اللاندينج + الديمو + حساب التجربة — إزاي تتكرر على أي نظام

## الملفات
- `src/app/core/systems.ts` — كتالوج الأنظمة (كل النصوص والأسعار والفيديوهات). `ACTIVE_SYSTEM` هو اللي الصفحة بتعرضه.
- `src/app/pages/welcome.ts` — صفحة البيع. **مفيهاش أي نص خاص بالصيدلية**؛ كل حاجة من الكتالوج.
- `src/app/core/flags.ts` — `FLAGS.driveLink` (ربط جوجل درايف، مقفول)، `TRIAL_DAYS`، رقم الواتساب.
- `src/app/core/demo.ts` — وضع الديمو (sessionStorage + قراءة/كتابة الحالة).
- `src/app/core/trial.ts` + `src/app/pages/trial-gate.ts` — حساب التجربة وشاشة القفل.
- التعديلات في `core/store.ts` و`core/auth.ts` كلها محصورة في `this.demo` / `isDemoSession()`.

## نقل اللاندينج لنظام تاني
1. انسخ `core/systems.ts` و`pages/welcome.ts` و`core/flags.ts` للريبو التاني.
2. ضيف كائن النظام في `SYSTEMS` وغيّر `ACTIVE_SYSTEM`.
3. غيّر مسار الراوت `welcome` في `app.routes.ts` (بعض الأنظمة بتستخدم hash routing: `/#/welcome`).
4. الصور في `public/shots/` — كل نظام له لقطاته.

## نقل الديمو
1. `core/demo.ts` زي ما هو.
2. في `app.config.ts`: `enterDemoIfRequested()` قبل `inject(Auth).init()`.
3. في الـstore: `demo = isDemoSession()`، و`loadAll()` بترجع seed، و`flush()` بتكتب snapshot، وكل مسار Firebase (listen / loadOlder / ensureRange / sell / backup) له فرع ديمو.
4. في الـauth: جلسة محلية باسم «مدير (ديمو)»، و`logout()` بيمسح الجلسة ويرجّع للاندينج.
5. في الشل: شريط «وضع تجريبي» + زر خروج.
6. راوت `/demo` → redirect على اللوحة.

## قواعد ثابتة
- الديمو **مبعتش أي طلب** لـ Firestore/Firebase — اتأكد من تبويب Network قبل أي نشر.
- مفيش أي حاجة بتفضل بعد ما الزائر يخرج (sessionStorage بس).
- كل تعديل: بناء → نشر على Cloudflare Pages → دفع على جيت هاب → لقطات 360 و390.

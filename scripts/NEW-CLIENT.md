# نسخة عميل جديدة — خطوات بأمر واحد

## ١) عميل تجريبي (نفس مشروع Firebase)

```bash
node scripts/new-client.mjs --name "صيدلية الشفاء" --slug shifa --admin shifa-admin --password 'كلمة-مرور-قوية' --deploy
```

بينفّذ:
1. مستخدم Firebase Auth: `shifa-admin@ehpharmacy.app`
2. `users/{uid}`: `{ username, name, role: admin, active, storeId: shifa }`
3. `stores/shifa/settings/main`: `noSeed: true` + اسم الصيدلية → **المتجر يفضل فاضي** (من غير بيانات ديمو)
4. مشروع Cloudflare Pages جديد `eh-shifa` ونشر الباندل من `dist/eh-pharmacy/browser`

الناتج: `https://eh-shifa.pages.dev` — الدخول باسم المستخدم `shifa-admin` وكلمة المرور اللي كتبتها.

قبل التنفيذ: `npx ng build --configuration production` (الاسكريبت بينشر اللي في `dist`، مش بيبني).

### التأكد بعد الإنشاء
- افتح اللينك → صفحة دخول باسم الصيدلية، دخول بالأدمن.
- الداشبورد: أصناف 0، فواتير 0، تنبيهات 0 (مفيش بيانات ديمو).
- الإعدادات: «0 نسخة محفوظة» و«آخر نسخة ناجحة: مفيش نسخة لسه» → دي حالة «محتاج تربط».
- متجر `eh-nour` ما اتغيرش: الأرقام لازم تفضل 29 صنف / 170 فاتورة / 73 حركة.

## ٢) عميل دافع (مشروع Firebase منفصل — عزل كامل)

نفس الأمر مع مشروع Firebase جديد، والفرق في ٣ حاجات:

1. **إنشاء مشروع Firebase جديد** (Firebase console، أو `gcloud projects create`) + تفعيل Firestore (production mode) و Authentication (Email/Password). الـ service account الحالي مالوش صلاحية إنشاء مشاريع.
2. **إعداد Firebase في الكود:** `src/app/core/firebase.ts` — غيّر `firebaseConfig` لبيانات المشروع الجديد، ثم `npx ng build --configuration production`. (الكونفيج متكتوب في الكود، مش في environment.)
3. **قواعد Firestore:** انشر نفس القواعد على المشروع الجديد:
   ```bash
   npx firebase deploy --only firestore:rules --project <new-project-id>
   ```
4. **service account للمشروع الجديد** (Project settings → Service accounts → Generate key)، وبعدين:
   ```bash
   node scripts/new-client.mjs --sa /path/new-sa.json --name "صيدلية X" --slug x --admin x-admin --password '...' --pages eh-x --deploy
   ```

## ملاحظات ثابتة
- **noSeed:** أي متجر فيه `noSeed: true` في `stores/{storeId}/settings/main` مش بياخد بيانات ديمو حتى لو فاضي. الديمو (`stores/eh-nour`) ما اتغيرش.
- **زرار المسح** مش موجود في باندل النسخة دي (`main-YVHELKR5`). لو رجع في فرع تاني، لازم يتشال قبل أي تسليم لعميل.
- **الربط بالدرايف** لكل عميل على حسابه هو، مش حساب أحمد.
- مفيش نشر لأي عميل قبل موافقة أحمد على الاسم واللينك.

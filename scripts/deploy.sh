#!/usr/bin/env bash
# نشر آمن: لو البناء فشل أو مخرجاته ناقصة، مفيش نشر خالص.
set -euo pipefail

cd "$(dirname "$0")/.."
OUT=dist/eh-pharmacy/browser

echo "== أيقونات التطبيق =="
# بتتولد من السكربت (بدون مكتبات خارجية) عشان تفضل موجودة في كل بناء
python3 scripts/make-icons.py || { echo "توليد الأيقونات فشل"; exit 1; }

echo "== بناء =="
if ! npx ng build > /tmp/eh-build.log 2>&1; then
  echo "البناء فشل — مفيش نشر. آخر سطور اللوج:"
  tail -25 /tmp/eh-build.log
  exit 1
fi
if grep -qE '^\s*\[?ERROR' /tmp/eh-build.log; then
  echo "البناء طلع أخطاء — مفيش نشر:"
  grep -E 'ERROR' /tmp/eh-build.log | head -10
  exit 1
fi

echo "== التحقق من مخرجات البناء =="
[[ -f "$OUT/index.html" ]] || { echo "مفيش index.html في $OUT — مفيش نشر"; exit 1; }
MAIN=$(grep -o 'main-[A-Za-z0-9_-]*\.js' "$OUT/index.html" | head -1)
[[ -n "$MAIN" ]] || { echo "مفيش ملف main في index.html — مفيش نشر"; exit 1; }
[[ -f "$OUT/$MAIN" ]] || { echo "الملف $MAIN مش موجود في المخرجات — مفيش نشر"; exit 1; }
LOCAL_HASH=$(sha256sum "$OUT/$MAIN" | cut -d' ' -f1)
echo "الملف: $MAIN — الهاش: $LOCAL_HASH"

printf '/* /index.html 200\n' > "$OUT/_redirects"

echo "== قائمة الأوفلاين =="
# كل ملفات البناء (js/css/صور) عشان الـ Service Worker يخزّنها مرة واحدة والنظام يفتح من غير نت
python3 - "$OUT" <<'PYEOF'
import json, os, sys
out = sys.argv[1]
exts = ('.js', '.css', '.woff2', '.png', '.svg', '.ico', '.webmanifest')
files = []
for name in sorted(os.listdir(out)):
    if name.endswith(exts) and os.path.isfile(os.path.join(out, name)):
        files.append('/' + name)
with open(os.path.join(out, 'precache.json'), 'w', encoding='utf-8') as f:
    json.dump({'version': files[0] if files else '', 'files': files}, f)
print('ملفات الأوفلاين:', len(files))
PYEOF

echo "== نشر =="
TOK="$(cat ~/.vault/cloudflare-api-token-pages-deploy-f6bf95/password)"
CLOUDFLARE_API_TOKEN="$TOK" CLOUDFLARE_ACCOUNT_ID=08869133ad86e795cbbff180b4daabbc \
  npx wrangler pages deploy "$OUT" --project-name eh-pharmacy-system --branch main --commit-dirty=true 2>&1 | tail -3

echo "== التحقق من اللايف =="
# النشر بياخد ثواني لحد ما يوصل لكل الحواف — بنعيد الفحص لحد 20 ثانية
for i in $(seq 1 10); do
  sleep 2
  LIVE_MAIN=$(curl -s -H 'Cache-Control: no-cache' "https://eh-pharmacy-system.pages.dev/?x=$RANDOM$i" | grep -o 'main-[A-Za-z0-9_-]*\.js' | head -1)
  LIVE_HASH=$(curl -s "https://eh-pharmacy-system.pages.dev/$LIVE_MAIN" | sha256sum | cut -d' ' -f1)
  if [[ "$LIVE_HASH" == "$LOCAL_HASH" ]]; then
    echo "لايف: $LIVE_MAIN — الهاش: $LIVE_HASH"
    echo "تم — اللايف مطابق للمحلي (محاولة $i)"
    exit 0
  fi
done
echo "لايف: $LIVE_MAIN — الهاش: $LIVE_HASH (المحلي: $LOCAL_HASH)"
echo "تحذير: هاش اللايف مش مطابق للمحلي بعد 20 ثانية — راجع النشر"
exit 2

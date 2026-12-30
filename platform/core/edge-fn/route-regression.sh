#!/usr/bin/env bash
# سكربت رجوع للمرحلة C: يقيس استجابات المضيفين المهمين ويطبع بصمة لكل منها. شغّله قبل إضافة مسار */* ثم بعده وقارن:  diff before.txt after.txt  (لا فرق مقبول إلا في سطر timestamp)
# لا يغيّر شيئاً: GET/HEAD فقط.
set -u
probe() { # host path
  local u="https://$1$2" out code size sha ct srv
  : >/tmp/rr.$$; out=$(curl -s -m 25 -o /tmp/rr.$$ -w "%{http_code} %{content_type}" -A "route-regression/1" "$u") || out="ERR -"
  code=${out%% *}; ct=${out#* }; size=$(wc -c </tmp/rr.$$ 2>/dev/null || echo 0); sha=$(sha256sum /tmp/rr.$$ 2>/dev/null | cut -c1-12)
  srv=$(curl -sI -m 25 -A "route-regression/1" "$u" | tr -d '\r' | grep -i '^server:' | head -1 | cut -c1-40)
  printf "%-34s %-5s %-24s %7s %s %s\n" "$1$2" "$code" "${ct:0:24}" "$size" "$sha" "$srv"; rm -f /tmp/rr.$$
}
echo "# route-regression $(date -u +%FT%TZ)"
for h in sabyor.com www.sabyor.com core.sabyor.com origin.sabyor.com nope-$RANDOM.sabyor.com; do probe "$h" "/"; done
probe sabyor.com /web/; probe sabyor.com /robots.txt; probe www.sabyor.com /web/
for h in ${EXTRA_HOSTS:-}; do probe "$h" "/"; done   # مواقع عملاء حيّة تريد حمايتها
probe qsbhblhzhjbyufnzqhqo.supabase.co /functions/v1/web/health      # الخدمة الخارجية (لا تمرّ بمنطقتنا؛ للتأكد فقط)
probe alyssumhub.fyi /; probe api.alyssumhub.fyi /health             # منطقة أخرى: يجب ألا تتأثر أبداً

#!/usr/bin/env bash
# نشر دالة «web» إلى مشروع SABYOR عبر واجهة الإدارة (الرمز يُحقن من بيئة الجلسة/المضيف؛ لا أسرار هنا). الاستعمال: deploy.sh <dist> <project-ref>
set -euo pipefail; DIST=${1:?dist}; REF=${2:?ref}; cd "$DIST"
ARGS=(-F 'metadata={"entrypoint_path":"index.ts","name":"web","verify_jwt":false}'); while read -r f; do ARGS+=(-F "file=@$f;filename=${f#./}"); done < <(find . -type f | sort)
curl -sS --max-time 180 -X POST "https://api.supabase.com/v1/projects/$REF/functions/deploy?slug=web" "${ARGS[@]}"

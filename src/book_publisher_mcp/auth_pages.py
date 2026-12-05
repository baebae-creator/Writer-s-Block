"""경험서재 앱 로그인 보조 페이지(메일 링크가 열리는 곳).

/auth/confirmed : 가입 확인 메일의 링크를 누르면 열린다 → "확인 완료, 앱에서 로그인하세요"
/auth/reset     : 비밀번호 재설정 메일의 링크를 누르면 열린다 → 새 비밀번호 입력 → Supabase에 저장

Supabase 대시보드 → Authentication → URL Configuration 의 Redirect URLs에
https://<이 서버 주소>/auth/* 를 추가해야 링크가 이 페이지로 온다.
공개(publishable) 키만 쓴다. 메일 링크에 담긴 1회용 토큰으로 본인 계정의 비밀번호만 바꿀 수 있다.
"""

from __future__ import annotations

import html
import json
import os

SUPABASE_URL = os.environ.get("SUPABASE_URL", "https://zmqxjaqiugnsqllqwcps.supabase.co")
SUPABASE_KEY = os.environ.get("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_YY9sJsiDQL0qYBUwZx5o2Q_76ylShVt")

_STYLE = """
body{max-width:460px;margin:0 auto;padding:48px 20px;background:#F6F1E8;color:#22201C;
font-family:"Noto Sans KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif;line-height:1.7}
h1{font-size:24px;margin:0 0 8px} p{color:#7A746B}
input{width:100%;box-sizing:border-box;padding:12px;border:1px solid #E4DED4;border-radius:12px;font-size:16px;margin:6px 0 12px;background:#fff}
button{width:100%;padding:14px;border:0;border-radius:12px;background:#22201C;color:#fff;font-size:16px}
button:disabled{opacity:.5} .msg{margin-top:16px;color:#22201C} .err{color:#A23B2C}
"""


def _page(title: str, body: str, script: str = "") -> str:
    return (f'<!doctype html><html lang="ko"><head><meta charset="utf-8">'
            f'<meta name="viewport" content="width=device-width, initial-scale=1"><title>{html.escape(title)}</title>'
            f"<style>{_STYLE}</style></head><body>{body}{script}</body></html>")


def confirmed() -> str:
    return _page("가입 확인 완료", "<h1>이메일 확인이 끝났습니다</h1>"
                 "<p>경험서재 앱으로 돌아가 가입한 이메일과 비밀번호로 로그인해 주세요.</p>")


def reset() -> str:
    body = """<h1>새 비밀번호 정하기</h1><p id="hint">메일의 링크를 확인하는 중입니다…</p>
<form id="f" style="display:none">
  <label>새 비밀번호 (8자 이상)</label><input id="p1" type="password" autocomplete="new-password" minlength="8" required>
  <label>한 번 더</label><input id="p2" type="password" autocomplete="new-password" minlength="8" required>
  <button id="b" type="submit">비밀번호 바꾸기</button>
</form><div id="m" class="msg"></div>"""
    cfg = json.dumps({"url": SUPABASE_URL, "key": SUPABASE_KEY})
    script = f"""<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js"></script>
<script>
const cfg = {cfg};
const sb = supabase.createClient(cfg.url, cfg.key, {{ auth: {{ detectSessionInUrl: true, persistSession: false }} }});
const f = document.getElementById('f'), m = document.getElementById('m'), hint = document.getElementById('hint');
let ready = false;
function show() {{ if (ready) return; ready = true; hint.textContent = '앱에서 쓸 새 비밀번호를 입력해 주세요.'; f.style.display = 'block'; }}
sb.auth.onAuthStateChange((event, session) => {{ if (event === 'PASSWORD_RECOVERY' || session) show(); }});
sb.auth.getSession().then(({{ data }}) => {{ if (data.session) show(); }});
setTimeout(() => {{ if (!ready) {{ hint.innerHTML = '<span class="err">링크가 만료되었거나 이미 사용되었습니다. 앱에서 비밀번호 찾기를 다시 눌러 주세요.</span>'; }} }}, 4000);
f.addEventListener('submit', async (e) => {{
  e.preventDefault();
  const p1 = document.getElementById('p1').value, p2 = document.getElementById('p2').value;
  if (p1.length < 8) {{ m.innerHTML = '<span class="err">8자 이상으로 정해 주세요.</span>'; return; }}
  if (p1 !== p2) {{ m.innerHTML = '<span class="err">두 비밀번호가 다릅니다.</span>'; return; }}
  document.getElementById('b').disabled = true;
  const {{ error }} = await sb.auth.updateUser({{ password: p1 }});
  if (error) {{ m.innerHTML = '<span class="err">바꾸지 못했습니다: ' + error.message + '</span>'; document.getElementById('b').disabled = false; return; }}
  await sb.auth.signOut();
  f.style.display = 'none'; hint.textContent = '';
  m.textContent = '비밀번호를 바꿨습니다. 경험서재 앱에서 새 비밀번호로 로그인해 주세요.';
}});
</script>"""
    return _page("비밀번호 재설정", body, script)

// RevenueCat 웹훅 → 구독 상태 저장 (Supabase Edge Function, Deno)
//
// RevenueCat 대시보드 → Integrations → Webhooks 에서
//   URL: https://<프로젝트>.supabase.co/functions/v1/revenuecat-webhook
//   Authorization header: 아래 비밀값과 같은 문자열
// 비밀값(Edge Functions → Secrets): REVENUECAT_WEBHOOK_AUTH
//
// 앱은 Purchases.logIn(<Supabase 사용자 id>)로 로그인하므로 app_user_id = 사용자 id 이다.
// 읽기 권한은 subscriptions.expires_at > now() 로 판단한다(RLS의 private.has_active_subscription).
import { createClient } from 'npm:@supabase/supabase-js@2';

const AUTH = Deno.env.get('REVENUECAT_WEBHOOK_AUTH') ?? '';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// 접근을 유지·연장하는 이벤트(만료 시각까지 읽기 가능). CANCELLATION은 자동 갱신만 꺼지고 만료 전까지는 유지된다.
const KEEP = new Set([
  'INITIAL_PURCHASE', 'RENEWAL', 'UNCANCELLATION', 'PRODUCT_CHANGE', 'NON_RENEWING_PURCHASE',
  'SUBSCRIPTION_EXTENDED', 'CANCELLATION', 'BILLING_ISSUE', 'TEMPORARY_ENTITLEMENT_GRANT',
]);

// '이 책만 정식 출판 패키지 3,900원' — 구독이 아니라 그 책 한 권의 잠금만 푼다.
// 가격이 바뀌면 상품 id도 바뀐다. 예전 id로 들어온 결제도 단건으로 알아보게 접두사로 판별한다.
const BOOK_EXPORT_PRODUCT = 'glow_book_export_3900';
const isBookExport = (id?: string) => !!id && id.startsWith('glow_book_export_');

type RcEvent = {
  id: string;
  type: string;
  app_user_id?: string;
  original_app_user_id?: string;
  aliases?: string[];
  product_id?: string;
  store?: string;
  environment?: string;
  event_timestamp_ms?: number;
  expiration_at_ms?: number | null;
  transferred_to?: string[];
};

// 길이를 노출하지 않는 비교
function safeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405, { error: 'POST only' });
  if (!AUTH) return reply(503, { error: 'REVENUECAT_WEBHOOK_AUTH가 설정되지 않았습니다.' });
  if (!safeEqual(req.headers.get('Authorization') ?? '', AUTH)) return reply(401, { error: 'unauthorized' });

  let event: RcEvent;
  try {
    event = (await req.json()).event;
  } catch {
    return reply(400, { error: 'bad json' });
  }
  if (!event?.id || !event.type) return reply(400, { error: 'no event' });

  // 서버 전용 키(Edge Function 안에서만 존재). 구독 표는 서버만 쓴다.
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  // 중복 수신이면 바로 OK (RevenueCat은 실패 시 재전송한다)
  const { error: dup } = await db.from('revenuecat_events').insert({
    id: event.id, type: event.type, app_user_id: event.app_user_id ?? null, payload: event,
  });
  if (dup?.code === '23505') return reply(200, { ok: true, duplicate: true });
  if (dup) {
    console.error('event log error', dup);
    return reply(500, { error: 'log failed' });
  }
  if (event.type === 'TEST') return reply(200, { ok: true, test: true });

  // 사용자 id 찾기: app_user_id → 별칭(aliases) 순서로, Supabase uuid 형식인 것
  const ids = event.type === 'TRANSFER' ? (event.transferred_to ?? []) : [event.app_user_id, event.original_app_user_id, ...(event.aliases ?? [])];
  const userId = ids.find((x): x is string => !!x && UUID.test(x));
  if (!userId) return reply(200, { ok: true, skipped: 'no supabase user id' });

  // 탈퇴했거나 없는 사용자면 상태를 쓰지 않는다(외래 키 오류로 재전송이 반복되지 않게)
  const { data: profile } = await db.from('profiles').select('id').eq('id', userId).maybeSingle();
  if (!profile) return reply(200, { ok: true, skipped: 'unknown user' });

  const ts = event.event_timestamp_ms ?? Date.now();

  // 단건 '이 책만' 구매: 구독 표를 건드리지 않고 book_unlocks 에 그 책 한 권을 연다.
  // 웹훅에는 책 id가 없다 → 앱이 결제 직전 남긴 구매 의도(pending intent)를 꺼내 쓴다.
  if (isBookExport(event.product_id)) {
    if (!['NON_RENEWING_PURCHASE', 'INITIAL_PURCHASE'].includes(event.type)) {
      return reply(200, { ok: true, skipped: `book export: ${event.type}` });
    }
    const { data: bookId, error: intentErr } = await db.rpc('pending_book_purchase_intent', {
      p_user_id: userId,
      p_product_id: BOOK_EXPORT_PRODUCT,
    });
    if (intentErr) {
      console.error('intent error', intentErr);
      await db.from('revenuecat_events').delete().eq('id', event.id);
      return reply(500, { error: 'intent failed' });
    }
    if (!bookId) return reply(200, { ok: true, skipped: 'no purchase intent' });
    const { error: unlockErr } = await db.from('book_unlocks').upsert(
      {
        user_id: userId,
        book_id: bookId,
        product_id: event.product_id ?? BOOK_EXPORT_PRODUCT,
        store: event.store ?? null,
        environment: event.environment ?? null,
      },
      { onConflict: 'user_id,book_id' },
    );
    if (unlockErr) {
      console.error('unlock error', unlockErr);
      await db.from('revenuecat_events').delete().eq('id', event.id);
      return reply(500, { error: 'unlock failed' });
    }
    await db.rpc('clear_book_purchase_intent', {
      p_user_id: userId,
      p_product_id: BOOK_EXPORT_PRODUCT,
      p_book_id: bookId,
    });
    return reply(200, { ok: true, user: userId, type: event.type, book_id: bookId, unlocked: 'book' });
  }

  const { data: current } = await db.from('subscriptions').select('last_event_ms').eq('user_id', userId).maybeSingle();
  if (current && current.last_event_ms > ts) return reply(200, { ok: true, skipped: 'older event' });

  const exp = event.expiration_at_ms ? new Date(event.expiration_at_ms) : null;
  let expiresAt: string | null;
  if (event.type === 'EXPIRATION') {
    // 만료: 지금 또는 만료 시각 중 이른 쪽으로 닫는다
    expiresAt = new Date(Math.min(Date.now(), exp?.getTime() ?? Date.now())).toISOString();
  } else if (KEEP.has(event.type) || event.type === 'TRANSFER') {
    expiresAt = exp?.toISOString() ?? null;
  } else {
    // 알 수 없는 이벤트는 기록만 하고 상태는 바꾸지 않는다
    return reply(200, { ok: true, skipped: event.type });
  }

  const row = {
    user_id: userId,
    product_id: event.product_id ?? null,
    store: event.store ?? null,
    environment: event.environment ?? null,
    last_event_type: event.type,
    last_event_ms: ts,
    will_renew: !['CANCELLATION', 'EXPIRATION'].includes(event.type),
    updated_at: new Date().toISOString(),
    ...(expiresAt !== null ? { expires_at: expiresAt } : {}),
  };
  const { error } = await db.from('subscriptions').upsert(row, { onConflict: 'user_id' });
  if (error) {
    console.error('upsert error', error);
    // 처리 실패 시 기록을 지워 재전송 때 다시 처리되게 한다
    await db.from('revenuecat_events').delete().eq('id', event.id);
    return reply(500, { error: 'update failed' });
  }
  return reply(200, { ok: true, user: userId, type: event.type, expires_at: expiresAt });
});

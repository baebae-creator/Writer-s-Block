// 계정 삭제 (구글 플레이·앱스토어 필수): 로그인한 본인만, 확인 문구를 보낸 경우에만 지운다.
// 1) 저장소의 본인 폴더(exports/<id>, covers/<id>) 파일 삭제 → 2) 인증 계정 삭제
//    → profiles·books·장·인터뷰·소재·리뷰·읽기 기록·구독 상태·AI 기록이 연쇄 삭제된다(on delete cascade).
// 결제 구독 자체는 스토어 계정에 있으므로, 앱에서 지워도 스토어에서 해지해야 청구가 멈춘다(앱 화면에서 안내).
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

async function removeFolder(admin: ReturnType<typeof createClient>, bucket: string, prefix: string) {
  // 폴더 안의 파일을 끝까지 찾아 지운다(하위 폴더 포함)
  const stack = [prefix];
  while (stack.length) {
    const dir = stack.pop()!;
    const { data } = await admin.storage.from(bucket).list(dir, { limit: 1000 });
    const files: string[] = [];
    for (const item of data ?? []) {
      if (item.id) files.push(`${dir}/${item.name}`);
      else stack.push(`${dir}/${item.name}`);
    }
    if (files.length) await admin.storage.from(bucket).remove(files);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'POST만 받습니다.' });
  const auth = req.headers.get('Authorization') ?? '';
  const url = Deno.env.get('SUPABASE_URL')!;
  const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const { data: u } = await asUser.auth.getUser(auth.replace('Bearer ', ''));
  if (!u.user) return json(401, { error: '로그인이 필요합니다.' });

  let body: { confirm?: string } = {};
  try {
    body = await req.json();
  } catch {
    /* 빈 본문 */
  }
  if (body.confirm !== '삭제') return json(400, { error: '확인 문구가 필요합니다.' });

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const uid = u.user.id;
  try {
    await removeFolder(admin, 'exports', uid);
    await removeFolder(admin, 'covers', uid);
  } catch (e) {
    console.error('storage cleanup', e);
  }
  const { error } = await admin.auth.admin.deleteUser(uid);
  if (error) {
    console.error('delete user', error);
    return json(500, { error: '삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.' });
  }
  return json(200, { ok: true });
});

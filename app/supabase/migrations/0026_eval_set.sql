-- 글맛 평가 세트: 고정 재료(가상 인물·사건) + 버전별 생성 결과.
-- 앱 사용자는 읽지도 쓰지도 못한다(서비스 역할 전용). eval-run 함수만 쓴다.
create table if not exists public.eval_cases (
  id text primary key,
  genre text not null,          -- letter | essay | memoir
  kind text not null default 'text' check (kind in ('text', 'talk')), -- talk = 인터뷰 Q/A
  title text not null,
  material text not null
);
create table if not exists public.eval_outputs (
  id bigint generated always as identity primary key,
  run text not null,            -- 회차 이름(예: r1)
  variant text not null,        -- 버전 이름(예: plain, craft)
  case_id text not null references public.eval_cases(id),
  output text,
  model text,
  error text,
  created_at timestamptz not null default now(),
  unique (run, variant, case_id)
);
alter table public.eval_cases enable row level security;
alter table public.eval_outputs enable row level security;
revoke all on public.eval_cases, public.eval_outputs from anon, authenticated;
grant all on public.eval_cases, public.eval_outputs to service_role;

insert into public.eval_cases (id, genre, kind, title, material) values
('c01','letter','text','엄마 환갑','엄마 환갑이다. 고생 많이 했다. 고맙다. 앞으로 건강하자.'),
('c02','letter','text','군대 간 동생에게','동생 민재가 지난주 논산으로 입대했다. 훈련소 앞에서 머리 깎은 거 보고 웃었는데 돌아오는 차에서 엄마가 한참 말이 없었다. 민재가 좋아하는 건 짜파게티 두 개에 계란 하나.'),
('c03','letter','text','20년 지기에게','고등학교 때부터 친구 정훈이. 매년 12월 31일에 둘이 동네 순댓국집에서 만난다. 올해로 20번째. 걔가 작년에 이혼하고 처음으로 술을 안 마셨다.'),
('c04','letter','text','은퇴하는 아빠에게','아빠가 33년 다닌 철도청을 이번 달에 그만둔다. 새벽 4시 반에 나가던 사람. 집에 있으면 뭐 하냐고 물었더니 텃밭 한다고 했다.'),
('c05','letter','text','먼저 간 강아지','12년 키운 강아지 보리가 지난달 갔다. 산책 줄을 아직 현관에 걸어 두었다. 보리는 비 오는 날 산책을 싫어해서 현관에서 버텼다.'),
('c06','letter','text','결혼 10주년','아내랑 결혼 10년. 첫 집은 반지하 원룸이었고 장마 때 물이 찼다. 그때 둘이 양동이로 물 퍼내다가 웃었다. 지금은 아이가 둘.'),
('c07','essay','text','첫 출근','첫 출근날 넥타이를 못 매서 편의점 사장님이 매 줬다. 회사 엘리베이터에서 사원증을 거꾸로 달고 있었다. 점심에 뭘 먹었는지는 기억 안 난다.'),
('c08','essay','text','새벽 배달','쿠팡 새벽 배송 알바 3개월. 새벽 2시 물류센터는 생각보다 밝다. 같은 조 아저씨가 매일 귤을 하나씩 줬다. 손이 터서 장갑을 두 겹 꼈다.'),
('c09','essay','text','이사','열 번째 이사. 짐 싸다가 초등학교 일기장이 나왔다. 2004년 일기에 장래희망이 소방관이라고 적혀 있었다. 지금은 회계사.'),
('c10','essay','text','혼밥','회사 근처 김치찌개집에서 1년째 혼자 점심을 먹는다. 사장님이 이제 주문도 안 받고 그냥 가져다준다. 어느 날 계란말이를 서비스로 줬는데 이유를 안 물어봤다.'),
('c11','essay','text','달리기','마흔에 달리기를 시작했다. 처음엔 1km도 못 뛰었다. 지금은 한강에서 10km. 무릎이 아파서 병원 갔더니 의사가 웃었다.'),
('c12','essay','text','불면','요즘 잠이 안 온다. 새벽 3시에 깨서 천장을 본다. 냉장고 소리가 이렇게 큰 줄 몰랐다.'),
('c13','memoir','text','아버지의 트럭','아버지는 1t 포터로 30년 과일 장사를 했다. 여름엔 수박, 겨울엔 귤. 나는 조수석에서 숙제를 했다. 트럭 라디오는 늘 트로트 채널이었다. 1997년에 장사가 망해서 트럭을 팔았다.'),
('c14','memoir','text','할머니의 부엌','외할머니는 전라도 순천 분. 김장 때 마당에 배추 300포기를 절였다. 손주들은 고무장갑 끼고 속 넣는 일을 했다. 할머니는 간을 볼 때 손가락으로 찍어 먹고 아무 말 안 하면 된 거였다.'),
('c15','memoir','text','엄마의 미용실','엄마는 동네에서 15년 미용실을 했다. 이름은 "향미용실". 학교 끝나면 미용실 구석 소파에서 숙제를 했다. 손님들이 엄마한테 하던 얘기는 대부분 남편 흉이었다.'),
('c16','memoir','text','파독 간호사','이모는 1970년에 독일로 간호사로 갔다. 처음 몇 년은 시체 닦는 일을 했다고 한다. 김치가 그리워서 양배추로 담갔다. 지금은 함부르크에 산다.'),
('c17','memoir','talk','부모님 첫 만남',E'Q1. 두 분은 어떻게 처음 만나셨어요?\nA1. 엄마 말로는 1988년 대전 은행동 다방에서 소개팅. 아빠가 30분 늦었다.\nQ2. 그날 기억나는 장면이 있대요?\nA2. 아빠가 비 맞고 와서 손수건을 빌렸다고. 그 손수건 아직 엄마가 갖고 있음.\nQ3. 아빠는 그날을 뭐라고 하세요?\nA3. 아빠는 안 늦었다고 우김. 엄마가 일찍 온 거라고.\nQ4. 결혼은 언제 하셨어요?\nA4. 1년 뒤. 신혼여행은 경주. 사진이 세 장밖에 없다. 필름을 잘못 끼워서.'),
('c18','essay','talk','퇴사한 날',E'Q1. 회사를 그만둔 날 가장 먼저 한 일은?\nA1. 지하철 대신 버스 타고 집에 왔다. 7년 동안 한 번도 안 타본 노선.\nQ2. 버스에서 뭐가 보였어요?\nA2. 회사 건물이 창밖으로 지나갔다. 내 자리였던 7층 창문에 불이 켜져 있었다.\nQ3. 팀장님한테 마지막으로 들은 말은?\nA3. "너 없으면 이거 누가 하냐". 근데 그 일은 원래 내 일이 아니었다.\nQ4. 지금은 뭐 하세요?\nA4. 제빵 학원 다닌다. 아직 식빵이 잘 안 부푼다.'),
('c19','letter','talk','딸에게',E'Q1. 누구에게 쓰는 편지예요?\nA1. 올해 초등학교 들어간 딸 서윤이.\nQ2. 서윤이가 요즘 자주 하는 말이 있어요?\nA2. "아빠는 왜 맨날 피곤해?"\nQ3. 그 말 들었을 때 어땠어요?\nA3. 대답을 못 했다. 그날 저녁에 핸드폰 끄고 같이 레고 했다.\nQ4. 서윤이한테 꼭 하고 싶은 말은?\nA4. 아빠가 피곤한 건 너 때문이 아니라는 것.'),
('c20','memoir','talk','할아버지의 전쟁',E'Q1. 할아버지에 대해 기억나는 게 있어요?\nA1. 6.25 때 학도병이었다고 들었다. 본인은 거의 말을 안 했다.\nQ2. 그 얘기를 처음 들은 건 언제예요?\nA2. 고등학교 때 할아버지 장례식에서 큰아버지가 했다.\nQ3. 할아버지가 남긴 물건이 있어요?\nA3. 녹슨 군번줄 하나. 할머니가 장롱 서랍에 두었다.\nQ4. 할아버지는 어떤 분이셨어요?\nA4. 말이 없고, 매일 아침 마당을 쓸었다. 비 오는 날도.')
on conflict (id) do update set genre = excluded.genre, kind = excluded.kind, title = excluded.title, material = excluded.material;

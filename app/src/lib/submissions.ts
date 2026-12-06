// 투고처 — 2026-12-03 공식 홈페이지에서 확인한 주소만 넣는다.
// (메일 주소가 확인되지 않은 곳은 '홈페이지 폼'으로만 표시한다.)
export type Publisher = {
  name: string;
  email?: string;
  form?: string;
  subject?: string; // 각사가 요구하는 제목 머리말
  note?: string;
};

export const PUBLISHERS: Publisher[] = [
  { name: '토네이도', email: 'otherself@tornadobook.com' },
  { name: '한경BP', email: 'bp@hankyung.com' },
  { name: '매경출판', email: 'publish@mkpublish.co.kr' },
  { name: '비즈니스북스', email: 'ms1@businessbooks.co.kr' },
  { name: '청림출판', email: 'cr1@chungrim.com' },
  { name: '비전비엔피', email: 'editor@visionbp.co.kr', subject: '[출간 문의]' },
  { name: '쌤앤파커스', email: 'book@smpk.kr', subject: '[원고]' },
  { name: '알에이치코리아', email: 'draft@rhk.co.kr', note: '접수는 홈페이지 폼, 이 메일은 문의용' },
  { name: '부키', email: 'webmaster@bookie.co.kr' },
  { name: '메이트북스', email: '1n1media@naver.com' },
  { name: '위즈덤하우스', form: 'https://www.wisdomhouse.co.kr/support/manuscript', note: '홈페이지 폼 접수' },
  { name: '다산북스', form: 'https://gw.dasanbooks.com/manuscript/page/submission', note: '홈페이지 폼 접수' },
  { name: '길벗', form: 'https://www.gilbut.co.kr/customer/author_recruit', note: '홈페이지 폼 접수(2~4주)' },
  { name: '한빛비즈', form: 'https://www.hanbit.co.kr/publisher/write.html', note: '홈페이지 폼 접수' },
];

export type SubmissionInput = {
  title: string;
  subtitle?: string | null;
  author: string;
  genreName: string;
  intro: string;
  chapterTitles: string[];
  chapterCount: number;
  charCount: number;
  pdfUrl?: string | null;
  contact?: string;
};

export function submissionSubject(publisher: Publisher, input: SubmissionInput): string {
  const tag = publisher.subject ?? '[출간 투고]';
  const head = publisher.subject === '[원고]' ? '원고 투고합니다' : '';
  return `${tag} ${publisher.name} 편집자님께 — 『${input.title}』(${input.author} 저)${head ? ` ${head}` : ''}`.slice(0, 200);
}

export function submissionBody(input: SubmissionInput): string {
  const toc = input.chapterTitles
    .slice(0, 15)
    .map((t, i) => `${i + 1}. ${t}`)
    .join('\n');
  const more = input.chapterCount > 15 ? `\n… 외 ${input.chapterCount - 15}장` : '';
  return [
    '안녕하세요, 편집자님.',
    '',
    `『${input.title}』${input.subtitle ? ` — ${input.subtitle}` : ''} 원고를 투고드립니다.`,
    '',
    '■ 도서 개요',
    `· 제목: ${input.title}`,
    input.subtitle ? `· 부제: ${input.subtitle}` : '',
    `· 저자: ${input.author}`,
    `· 분야: ${input.genreName}`,
    `· 분량: ${input.chapterCount}장 / 약 ${input.charCount.toLocaleString()}자`,
    '',
    '■ 기획 의도와 줄거리',
    input.intro || '(작품 소개를 책 정보에 적어 주세요)',
    '',
    '■ 차례',
    toc + more,
    '',
    '■ 원고',
    input.pdfUrl
      ? `첨부한 PDF와 같은 원고입니다. 내려받기: ${input.pdfUrl}`
      : 'PDF 원고를 함께 첨부했습니다.',
    '',
    '■ 저자 소개',
    `${input.author}`,
    input.contact ? `연락처: ${input.contact}` : '',
    '',
    '원고 검토 부탁드립니다. 감사합니다.',
    input.author,
  ]
    .filter((line) => line !== '')
    .join('\n')
    .slice(0, 1800);
}

export function mailtoUrl(email: string, subject: string, body: string): string {
  return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function multiMailtoUrl(emails: string[], subject: string, body: string): string {
  return `mailto:${emails.join(',')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

// 유페이퍼에 올릴 때 붙여 넣을 책 정보(제목·부제·저자·소개·분량).
export function paperMetadata(input: SubmissionInput): string {
  return [
    `제목: ${input.title}`,
    input.subtitle ? `부제: ${input.subtitle}` : '',
    `저자: ${input.author}`,
    `분야: ${input.genreName}`,
    `분량: ${input.chapterCount}장 / 약 ${input.charCount.toLocaleString()}자`,
    '',
    '책 소개',
    input.intro || '',
  ]
    .filter((line) => line !== '')
    .join('\n');
}

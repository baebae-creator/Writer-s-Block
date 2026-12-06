// 원고 간격 통일 — 읽기 화면·합본·PDF·EPUB이 모두 이 함수 하나를 거쳐 같은 간격으로 보이게 한다.
//
// 규칙
// 1) 줄바꿈 문자를 '\n'으로 맞추고, 줄 끝·줄 앞 공백을 지운다.
// 2) 빈 줄이 세 개 이상 이어지면 한 개로 줄인다.
// 3) 문단은 빈 줄 하나로 구분한다.
// 4) 산문은 한 문단 안의 줄바꿈을 공백으로 잇는다(줄마다 문단이 되어 들쭉날쭉하던 것을 막는다).
//    빈 줄이 하나도 없는 원고는 줄마다 쓴 것으로 보고 줄마다 문단으로 둔다.
// 5) 시·가사는 줄바꿈이 곧 행이다. 잇지 않고, 빈 줄은 연 구분으로 둔다.
// 6) '#', '>', '***', '---' 표기 줄은 언제나 따로 한 블록이다.
export const LINE_GENRES = new Set(['poetry', 'lyrics']);

export type BlockKind = 'para' | 'h2' | 'h3' | 'quote' | 'break' | 'pagebreak';
export type Block = { kind: BlockKind; text: string };

const isMarker = (line: string) =>
  /^#{1,6}\s/.test(line) || /^>\s?/.test(line) || /^\*{3}$/.test(line) || /^-{3}$/.test(line);

const tidyLine = (line: string) => line.replace(/\r/g, '').replace(/[ \t]+$/, '').replace(/^[ \t]+(?=\S)/, '');

export function normalizeManuscript(input: string, genre?: string): string {
  if (!input) return '';
  const raw = input.replace(/\r\n?/g, '\n');
  const lines = raw.split('\n').map(tidyLine);
  const lineBased = !!genre && LINE_GENRES.has(genre);

  if (lineBased) {
    // 시·가사: 행을 그대로 두고, 빈 줄은 연 구분(한 개)로만 남긴다.
    const out: string[] = [];
    let blank = false;
    for (const line of lines) {
      if (!line.trim()) {
        if (out.length && !blank) {
          out.push('');
          blank = true;
        }
        continue;
      }
      out.push(line.trimEnd());
      blank = false;
    }
    while (out.length && out[out.length - 1] === '') out.pop();
    while (out.length && out[0] === '') out.shift();
    return out.join('\n');
  }

  // 산문: 빈 줄이 없으면 줄마다 문단으로 본다(저자가 줄 단위로 쓴 원고).
  const hasBlankLine = /\n[ \t]*\n/.test(raw.replace(/\r\n?/g, '\n'));
  const onePerLine = !hasBlankLine;

  const blocks: string[] = [];
  let current: string[] = [];
  const flush = () => {
    const text = current.join(' ').replace(/\s+/g, ' ').trim();
    if (text) blocks.push(text);
    current = [];
  };

  for (const line of lines) {
    if (!line.trim()) {
      flush();
      continue;
    }
    if (isMarker(line.trim())) {
      flush();
      blocks.push(line.trim());
      continue;
    }
    if (onePerLine) {
      flush();
      blocks.push(line.trim());
      continue;
    }
    current.push(line.trim());
  }
  flush();
  return blocks.join('\n\n');
}

// 정규화한 원고를 화면·조판이 함께 쓰는 블록 목록으로 나눈다.
export function blocksOf(input: string, genre?: string): Block[] {
  const text = normalizeManuscript(input, genre);
  return text
    .split(/\n{2,}/)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk) => {
      if (chunk === '***' || chunk === '* * *') return { kind: 'break' as const, text: '***' };
      if (chunk === '---') return { kind: 'pagebreak' as const, text: '---' };
      if (chunk.startsWith('### ')) return { kind: 'h3' as const, text: chunk.replace(/^#+\s*/, '') };
      if (chunk.startsWith('## ')) return { kind: 'h2' as const, text: chunk.replace(/^#+\s*/, '') };
      if (chunk.startsWith('>')) return { kind: 'quote' as const, text: chunk.replace(/^>\s?/gm, '') };
      return { kind: 'para' as const, text: chunk };
    });
}

// 표시용 장 번호: 실제 번호(no)에 빈 번호가 있어도 '몇 번째 장'인지 1부터 셈한다.
export function displayNo(order: number[], no: number): number {
  const at = order.indexOf(no);
  return at >= 0 ? at + 1 : no;
}

// 장 번호를 1..N으로 다시 매긴다(빈 번호·건너뛴 번호를 남기지 않는다). 순서는 지금 순서 그대로.
export function renumber<T extends { no: number }>(rows: T[]): (T & { display_no: number })[] {
  const sorted = [...rows].sort((a, b) => a.no - b.no);
  return sorted.map((row, i) => ({ ...row, display_no: i + 1 }));
}

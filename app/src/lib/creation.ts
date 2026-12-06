// 무료 작품 생성(하루 1회) 상태. 실제 판정은 DB(claim_daily_creation)와 서버(ai 함수)가 한다.
// 여기서는 화면 표시와 미리 안내(구독 유도)에 쓴다.
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { supabase } from './supabase';

export type CreationStatus = {
  pro: boolean;
  used: number;
  limit: number;
  day: string;
  book_id: string | null;
  allowed?: boolean;
  code?: string;
  message?: string | null;
};

export const FREE_DAILY_CREATIONS = 1;
export const DAILY_LIMIT_MESSAGE =
  '오늘 무료 작품 만들기(하루 1회)를 다 썼어요. 글로 Pro로는 작품을 무제한으로 만들 수 있어요.';

/** 오늘(KST) 무료 작품 생성을 몇 번 썼는지. 실패하면 null(화면은 막지 않는다). */
export async function fetchCreationStatus(): Promise<CreationStatus | null> {
  const { data, error } = await supabase.rpc('creation_status');
  if (error || !data) return null;
  return data as CreationStatus;
}

/** 새 작품을 만들 때 오늘 몫을 잡는다. 같은 책으로 다시 부르면 통과(재시도·배치 이어받기). */
export async function claimCreation(bookId: string): Promise<CreationStatus | null> {
  const { data, error } = await supabase.rpc('claim_daily_creation', { p_book_id: bookId });
  if (error) return null;
  return data as CreationStatus;
}

/** 아무 장도 쓰지 못했을 때 오늘 몫을 돌려준다(그 작품에 장이 없을 때만 서버가 놓아준다). */
export async function releaseCreation(bookId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('release_daily_creation', { p_book_id: bookId });
  if (error) return false;
  return data === true;
}

export const dailyLimitReached = (s: CreationStatus | null) => !!s && !s.pro && s.used >= s.limit;

/** 화면에 들어올 때마다 오늘 상태를 받아 온다. */
export function useCreationStatus() {
  const [status, setStatus] = useState<CreationStatus | null>(null);
  const reload = useCallback(() => fetchCreationStatus().then(setStatus), []);
  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );
  return { status, reload };
}

/** 서버(402)가 돌려준 '오늘 무료 작품 다 씀' 오류인지. */
export const isDailyLimitError = (e: unknown): boolean =>
  !!e && typeof e === 'object' && (e as { code?: string }).code === 'daily_free_limit';

// 읽기 권한 상태(구독·무료 체험권). 실제 허용 여부는 DB(RLS)가 판단하고, 여기서는 화면 표시용으로 받아 온다.
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { supabase } from './supabase';

export type Access = {
  subscribed: boolean;
  expires_at: string | null;
  free_left: number;
  free_total: number;
  pass_book_ids: string[];
};

export async function fetchAccess(): Promise<Access | null> {
  const { data, error } = await supabase.rpc('reading_access');
  if (error) return null;
  return data as Access;
}

/** 화면에 들어올 때마다 최신 읽기 상태를 받아 온다. */
export function useAccess() {
  const [access, setAccess] = useState<Access | null>(null);
  const reload = useCallback(() => fetchAccess().then(setAccess), []);
  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );
  return { access, reload };
}

export const canReadAll = (a: Access | null, bookId: string) =>
  !!a && (a.subscribed || a.pass_book_ids.includes(bookId));

/** 무료 체험권으로 이 책을 연다(30일 동안 끝까지 읽기). 남은 권수가 없으면 DB가 거절한다. */
export async function unlockWithFreePass(bookId: string) {
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) throw new Error('로그인이 필요합니다.');
  const { error } = await supabase.from('read_passes').insert({ user_id: u.user.id, book_id: bookId });
  if (error) {
    if (error.code === '23505') return; // 이미 연 책
    throw new Error('이번 달 무료 체험을 모두 썼습니다. 구독하면 모든 책을 읽을 수 있어요.');
  }
}

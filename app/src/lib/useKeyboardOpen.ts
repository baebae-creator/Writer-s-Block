import { useEffect, useState } from 'react';
import { Keyboard } from 'react-native';

/** 키보드가 떠 있는지. 아래쪽 안전 영역(내비게이션 바 높이)을 키보드가 떠 있을 때는 빼기 위해 쓴다. */
export function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setOpen(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return open;
}

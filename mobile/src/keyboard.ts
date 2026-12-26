import { useCallback, useEffect, useRef, useState } from "react";
import { Dimensions, Keyboard, Platform, type View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * How much of the screen content the on-screen keyboard covers, in points.
 *
 * Android apps now draw edge to edge, so the window often no longer shrinks when
 * the keyboard opens and the message box ends up behind it. We measure where the
 * content ends and pad it by the overlap. Some phones still shrink the window, a
 * moment after the keyboard event; the root's onLayout re-measures then, so the
 * padding drops back to 0 instead of squeezing the screen twice. The padding is
 * never more than the keyboard itself and always leaves room for the message box.
 *
 * Android reports the keyboard's height without the navigation bar below it, so
 * that bar is added back; otherwise the box sits partly behind the keyboard.
 */
const MIN_CONTENT = 180;

export function useKeyboardInset(rootRef: React.RefObject<View | null>): { inset: number; onLayout: () => void } {
  const [inset, setInset] = useState(0);
  const kb = useRef<{ top: number; height: number } | null>(null);
  const navBar = useRef(0);
  const { bottom } = useSafeAreaInsets();
  navBar.current = Platform.OS === "android" ? bottom : 0;

  const measure = useCallback(() => {
    const k = kb.current;
    const root = rootRef.current;
    if (!k || !root) return setInset(0);
    root.measureInWindow((_x, y, _w, h) => {
      if (!kb.current || !h) return;
      const overlap = Math.round(y + h - k.top);
      setInset(Math.max(0, Math.min(overlap, k.height, h - MIN_CONTENT)));
    });
  }, [rootRef]);

  useEffect(() => {
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const timers: ReturnType<typeof setTimeout>[] = [];
    const show = Keyboard.addListener(showEvent, (e) => {
      const { screenY } = e.endCoordinates;
      const height = e.endCoordinates.height + navBar.current;
      const screen = Dimensions.get("screen").height;
      // Some versions report screenY as 0; work it out from the height then.
      kb.current = { height, top: screenY > 0 && screenY < screen ? screenY : screen - height };
      measure();
      // Catch a window resize that lands after the event.
      timers.push(setTimeout(measure, 150), setTimeout(measure, 400));
    });
    const hide = Keyboard.addListener(hideEvent, () => {
      kb.current = null;
      setInset(0);
    });
    return () => {
      show.remove();
      hide.remove();
      timers.forEach(clearTimeout);
    };
  }, [measure]);

  return { inset, onLayout: measure };
}

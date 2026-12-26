import { useIsFocused } from '@react-navigation/native';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

import { countUpAt } from '@/utils/countUp';

/** Whether the phone's "reduce motion" setting is on (and follows changes to it). */
export function useReduceMotion(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => alive && setOn(v));
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setOn);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return on;
}

/**
 * A number that counts up to `target` (ADR-0024 §1): from 0 each time the screen comes into
 * focus, from the number shown when `target` changes while it's open. About `duration` ms, easing
 * out. With "reduce motion" on it is simply `target`.
 */
export function useCountUp(target: number, duration = 1000): number {
  const reduceMotion = useReduceMotion();
  const focused = useIsFocused();
  const [shown, setShown] = useState(0);
  const shownRef = useRef(0);
  const wasFocused = useRef(false);

  useEffect(() => {
    if (!focused) {
      wasFocused.current = false;
      return undefined;
    }
    const from = wasFocused.current ? shownRef.current : 0;
    wasFocused.current = true;
    const show = (v: number) => {
      shownRef.current = v;
      setShown(v);
    };
    if (reduceMotion || from === target) {
      show(target);
      return undefined;
    }
    const start = Date.now();
    let frame = 0;
    const tick = () => {
      const elapsed = Date.now() - start;
      show(countUpAt(from, target, elapsed, duration));
      if (elapsed < duration) frame = requestAnimationFrame(tick);
    };
    show(from);
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [focused, target, reduceMotion, duration]);

  return reduceMotion ? target : shown;
}

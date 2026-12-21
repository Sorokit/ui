import { useEffect, useRef } from "react";

export const UNDO_LIMIT = 10;

/**
 * Keeps an undo/redo history of `value`. Every change is one step, at most
 * UNDO_LIMIT steps are kept, and a new change drops the redo steps. `restore`
 * is called with the value to put back.
 */
export function useUndoHistory<T>(value: T, restore: (value: T) => void) {
  const present = useRef(value);
  const past = useRef<T[]>([]);
  const future = useRef<T[]>([]);

  useEffect(() => {
    if (JSON.stringify(present.current) === JSON.stringify(value)) return;
    past.current = [...past.current, present.current].slice(-UNDO_LIMIT);
    future.current = [];
    present.current = value;
  }, [value]);

  function step(from: typeof past, to: typeof past) {
    const next = from.current.pop();
    if (next === undefined) return;
    to.current.push(present.current);
    present.current = next;
    restore(next);
  }

  return {
    undo: () => step(past, future),
    redo: () => step(future, past),
  };
}

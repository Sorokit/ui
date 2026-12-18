import { type RefObject, useEffect, useRef } from "react";

/**
 * Target boundary accepted by `useOutsideClick`:
 * - a DOM element directly (`T`)
 * - a React ref object (`RefObject<T | null>`) whose `.current` may change dynamically
 * - `null` while the target is unmounted
 */
export type OutsideClickTarget<T extends HTMLElement = HTMLElement> =
  | T
  | RefObject<T | null>
  | null;

function resolveTargetElement<T extends HTMLElement>(
  target: OutsideClickTarget<T> | undefined,
  internalRef: RefObject<T | null>,
): T | null {
  if (target === undefined) {
    return internalRef.current;
  }
  if (target === null) {
    return null;
  }
  if ("current" in target) {
    return target.current;
  }
  return target;
}

/**
 * Hook that calls a handler when a click or touch event occurs outside of the referenced element.
 * Listens to `pointerdown`, `touchstart`, and `mousedown` to ensure full compatibility with touch devices (iOS Safari).
 *
 * The target can either be the returned ref (assigned via `ref={ref}` or
 * `ref.current = node`) or passed explicitly as the third argument (either a
 * DOM element or a `RefObject` whose `.current` may change dynamically).
 * Listeners are rebound whenever `enabled` or `target` changes, and the active
 * DOM node is resolved dynamically on each event so swapped or conditionally
 * remounted refs never stay stale.
 */
export function useOutsideClick<T extends HTMLElement = HTMLElement>(
  handler: (event: Event) => void,
  enabled: boolean = true,
  target?: OutsideClickTarget<T>,
) {
  const ref = useRef<T>(null);
  const handlerRef = useRef(handler);

  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);

  useEffect(() => {
    const listener = (event: MouseEvent | TouchEvent | PointerEvent) => {
      const el = resolveTargetElement(target, ref);
      if (!el || el.contains(event.target as Node)) {
        return;
      }
      handlerRef.current(event);
    };

    // Capture phase + passive: iOS Safari never fires `click` for taps on
    // non-interactive elements, and ancestors that stop propagation would
    // otherwise swallow the event before it reaches `document`.
    const options: AddEventListenerOptions = { capture: true, passive: true };

    if (enabled) {
      document.addEventListener("pointerdown", listener, options);
      document.addEventListener("touchstart", listener, options);
      document.addEventListener("mousedown", listener, options);
    }

    // Always return a cleanup so that toggling `enabled` back to false,
    // swapping `target`, or unmounting cannot leave a dangling listener behind.
    return () => {
      document.removeEventListener("pointerdown", listener, options);
      document.removeEventListener("touchstart", listener, options);
      document.removeEventListener("mousedown", listener, options);
    };
  }, [enabled, target, ref]);

  return ref;
}

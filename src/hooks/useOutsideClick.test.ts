import { fireEvent,renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useOutsideClick } from "./useOutsideClick";

describe("useOutsideClick", () => {
  it("fires callback on click outside the ref element", () => {
    const handler = vi.fn();
    const { result } = renderHook(() => useOutsideClick(handler));
    
    // Create a mock element and assign it to the ref
    const element = document.createElement("div");
    result.current.current = element;
    
    // Fire click on document body
    fireEvent.mouseDown(document.body);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("does not fire callback on click inside the ref element", () => {
    const handler = vi.fn();
    const { result } = renderHook(() => useOutsideClick(handler));
    
    const element = document.createElement("div");
    result.current.current = element;
    
    // Fire click on the element itself
    fireEvent.mouseDown(element);
    expect(handler).not.toHaveBeenCalled();
  });

  it("does not fire when enabled is false", () => {
    const handler = vi.fn();
    const { result } = renderHook(() => useOutsideClick(handler, false));
    
    const element = document.createElement("div");
    result.current.current = element;
    
    fireEvent.mouseDown(document.body);
    expect(handler).not.toHaveBeenCalled();
  });

  it("removes listener on unmount", () => {
    const handler = vi.fn();
    const { result, unmount } = renderHook(() => useOutsideClick(handler));
    
    const element = document.createElement("div");
    result.current.current = element;
    
    unmount();
    
    fireEvent.mouseDown(document.body);
    expect(handler).not.toHaveBeenCalled();
  });

  it("removes event listeners when enabled toggles to false", () => {
    const handler = vi.fn();
    const insideNode = document.createElement("div");
    const outsideNode = document.createElement("div");
    document.body.appendChild(insideNode);
    document.body.appendChild(outsideNode);

    const removeSpy = vi.spyOn(document, "removeEventListener");

    const { rerender } = renderHook(({ enabled }) => {
      const ref = useOutsideClick<HTMLDivElement>(handler, enabled);
      ref.current = insideNode;
      return ref;
    }, { initialProps: { enabled: true } });

    // Verify listeners are attached when enabled is true
    fireEvent.mouseDown(outsideNode);
    expect(handler).toHaveBeenCalledTimes(1);

    // Toggle enabled to false
    rerender({ enabled: false });

    // Verify cleanup was called
    const expectedOptions = { capture: true, passive: true };
    expect(removeSpy).toHaveBeenCalledWith("pointerdown", expect.any(Function), expectedOptions);
    expect(removeSpy).toHaveBeenCalledWith("touchstart", expect.any(Function), expectedOptions);
    expect(removeSpy).toHaveBeenCalledWith("mousedown", expect.any(Function), expectedOptions);

    // Verify handler is not called after disabled
    handler.mockClear();
    fireEvent.mouseDown(outsideNode);
    fireEvent.pointerDown(outsideNode);
    fireEvent.touchStart(outsideNode);
    expect(handler).not.toHaveBeenCalled();
  });

  describe("explicit target rebinding (#955)", () => {
    it("uses the explicitly passed target as the outside boundary", () => {
      const handler = vi.fn();
      const target = document.createElement("div");
      const outside = document.createElement("div");
      document.body.appendChild(target);
      document.body.appendChild(outside);

      renderHook(() => useOutsideClick<HTMLDivElement>(handler, true, target));

      fireEvent.mouseDown(target);
      expect(handler).not.toHaveBeenCalled();

      fireEvent.mouseDown(outside);
      expect(handler).toHaveBeenCalledTimes(1);
    });

    it("rebinds to a new target when the target element changes", () => {
      const handler = vi.fn();
      const first = document.createElement("div");
      const second = document.createElement("div");
      document.body.appendChild(first);
      document.body.appendChild(second);

      const { rerender } = renderHook(
        ({ target }) => useOutsideClick<HTMLDivElement>(handler, true, target),
        { initialProps: { target: first as HTMLDivElement | null } },
      );

      // Clicks inside the first target are ignored.
      fireEvent.mouseDown(first);
      expect(handler).not.toHaveBeenCalled();

      // Swap the boundary to the second element.
      rerender({ target: second });

      // The old boundary is now "outside".
      fireEvent.mouseDown(first);
      expect(handler).toHaveBeenCalledTimes(1);

      // The new boundary is respected.
      fireEvent.mouseDown(second);
      expect(handler).toHaveBeenCalledTimes(1);
    });

    it("does not fire while the explicit target is null", () => {
      const handler = vi.fn();
      const outside = document.createElement("div");
      document.body.appendChild(outside);

      renderHook(() => useOutsideClick<HTMLDivElement>(handler, true, null));

      fireEvent.mouseDown(outside);
      expect(handler).not.toHaveBeenCalled();
    });
  });

  it("removes the exact document listeners that were added when disabled", () => {
    vi.restoreAllMocks();
    const addSpy = vi.spyOn(document, "addEventListener");
    const removeSpy = vi.spyOn(document, "removeEventListener");

    const { rerender } = renderHook(
      ({ enabled }) => useOutsideClick(vi.fn(), enabled),
      { initialProps: { enabled: true } },
    );

    const eventTypes = ["pointerdown", "touchstart", "mousedown"] as const;
    const addedListeners = new Map<string, EventListenerOrEventListenerObject>();
    for (const [type, listener] of addSpy.mock.calls) {
      if (eventTypes.includes(type as (typeof eventTypes)[number])) {
        addedListeners.set(type, listener);
      }
    }
    expect(addedListeners.size).toBe(eventTypes.length);

    // Toggling enabled to false must remove the very same listener instances.
    rerender({ enabled: false });

    for (const type of eventTypes) {
      const removedCall = removeSpy.mock.calls.find(([eventType]) => eventType === type);
      expect(removedCall).toBeDefined();
      expect(removedCall?.[1]).toBe(addedListeners.get(type));
    }

    vi.restoreAllMocks();
  });

  it("reattaches event listeners when enabled toggles back to true", () => {
    const handler = vi.fn();
    const insideNode = document.createElement("div");
    const outsideNode = document.createElement("div");
    document.body.appendChild(insideNode);
    document.body.appendChild(outsideNode);

    const addSpy = vi.spyOn(document, "addEventListener");

    const { rerender } = renderHook(({ enabled }) => {
      const ref = useOutsideClick<HTMLDivElement>(handler, enabled);
      ref.current = insideNode;
      return ref;
    }, { initialProps: { enabled: true } });

    // Initial state: enabled
    const initialAddCount = addSpy.mock.calls.length;

    // Toggle to false
    rerender({ enabled: false });

    // Handler should not fire
    handler.mockClear();
    fireEvent.mouseDown(outsideNode);
    expect(handler).not.toHaveBeenCalled();

    // Toggle back to true
    rerender({ enabled: true });

    // Verify listeners were re-attached
    expect(addSpy.mock.calls.length).toBeGreaterThan(initialAddCount);

    // Handler should fire again
    fireEvent.mouseDown(outsideNode);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  describe("dynamic refs (#1306)", () => {
    it("updates click detection when an external RefObject is swapped", () => {
      const handler = vi.fn();
      const first = document.createElement("div");
      const second = document.createElement("div");
      document.body.appendChild(first);
      document.body.appendChild(second);

      const refA = { current: first };
      const refB = { current: second };

      const { rerender, unmount } = renderHook(
        ({ activeRef }) => useOutsideClick<HTMLDivElement>(handler, true, activeRef),
        { initialProps: { activeRef: refA } },
      );

      // Inside refA: ignored
      fireEvent.mouseDown(first);
      expect(handler).not.toHaveBeenCalled();

      // Outside refA: fires
      fireEvent.mouseDown(second);
      expect(handler).toHaveBeenCalledTimes(1);

      // Swap to refB
      rerender({ activeRef: refB });

      // Old refA element is now outside -> fires
      fireEvent.mouseDown(first);
      expect(handler).toHaveBeenCalledTimes(2);

      // New refB element is inside -> ignored
      fireEvent.mouseDown(second);
      expect(handler).toHaveBeenCalledTimes(2);

      unmount();
      first.remove();
      second.remove();
    });

    it("tracks dynamic .current mutations on an external RefObject without stale refs", () => {
      const handler = vi.fn();
      const first = document.createElement("div");
      const second = document.createElement("div");
      const outside = document.createElement("div");
      document.body.appendChild(first);
      document.body.appendChild(second);
      document.body.appendChild(outside);

      const dynamicRef: { current: HTMLDivElement | null } = { current: first };

      const { unmount } = renderHook(() =>
        useOutsideClick<HTMLDivElement>(handler, true, dynamicRef),
      );

      fireEvent.mouseDown(first);
      expect(handler).not.toHaveBeenCalled();

      // Reassign .current to a new DOM node (e.g. conditional remount)
      dynamicRef.current = second;

      fireEvent.mouseDown(first);
      expect(handler).toHaveBeenCalledTimes(1);

      fireEvent.mouseDown(second);
      expect(handler).toHaveBeenCalledTimes(1);

      // Clear .current while unmounted -> should not fire
      dynamicRef.current = null;
      fireEvent.mouseDown(outside);
      expect(handler).toHaveBeenCalledTimes(1);

      unmount();
      first.remove();
      second.remove();
      outside.remove();
    });

    it("updates click detection when the returned ref.current is reassigned", () => {
      const handler = vi.fn();
      const first = document.createElement("div");
      const second = document.createElement("div");
      document.body.appendChild(first);
      document.body.appendChild(second);

      const { result, unmount } = renderHook(() =>
        useOutsideClick<HTMLDivElement>(handler),
      );

      result.current.current = first;
      fireEvent.mouseDown(first);
      expect(handler).not.toHaveBeenCalled();

      // Swap the returned ref's element
      result.current.current = second;
      fireEvent.mouseDown(first);
      expect(handler).toHaveBeenCalledTimes(1);

      fireEvent.mouseDown(second);
      expect(handler).toHaveBeenCalledTimes(1);

      unmount();
      first.remove();
      second.remove();
    });

    it("cleans up previous listeners with no memory leaks across repeated ref swaps", () => {
      vi.restoreAllMocks();
      const addSpy = vi.spyOn(document, "addEventListener");
      const removeSpy = vi.spyOn(document, "removeEventListener");

      const el1 = document.createElement("div");
      const el2 = document.createElement("div");
      const el3 = document.createElement("div");
      const ref1 = { current: el1 };
      const ref2 = { current: el2 };
      const ref3 = { current: el3 };

      const { rerender, unmount } = renderHook(
        ({ activeRef }) => useOutsideClick<HTMLDivElement>(vi.fn(), true, activeRef),
        { initialProps: { activeRef: ref1 } },
      );

      rerender({ activeRef: ref2 });
      rerender({ activeRef: ref3 });
      unmount();

      const eventTypes = new Set(["pointerdown", "touchstart", "mousedown"]);
      const addedCount = addSpy.mock.calls.filter(([type]) => eventTypes.has(type)).length;
      const removedCount = removeSpy.mock.calls.filter(([type]) => eventTypes.has(type)).length;

      // 3 mounts/rebinds * 3 event types = 9 added, and all 9 cleaned up
      expect(addedCount).toBe(9);
      expect(removedCount).toBe(addedCount);

      vi.restoreAllMocks();
    });
  });
});

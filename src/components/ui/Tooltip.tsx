import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { type ReactElement, type ReactNode, useCallback, useEffect, useState } from "react";

import { cn } from "@/lib/utils";

export interface TooltipProps {
  /** Tooltip body. Nothing renders when this is empty. */
  content: ReactNode;
  /** The element the tooltip describes. Must accept a ref and spread props. */
  children: ReactElement;
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
  /** Hover delay in ms before the tooltip opens. Focus always opens instantly. */
  delayDuration?: number;
  /** Extra classes for the tooltip surface. */
  className?: string;
  /** Whether Radix Popper flips/shifts the tooltip to stay inside the viewport. Defaults to true. */
  avoidCollisions?: boolean;
  /** Minimum distance in px between the tooltip and viewport edges. Defaults to 8. */
  collisionPadding?: number | Partial<Record<"top" | "right" | "bottom" | "left", number>>;
  /** Controlled open state. Omit for the default hover/focus behaviour. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

const MOBILE_BREAKPOINT = 640;
const DEFAULT_MAX_WIDTH = 260;
const VIEWPORT_PADDING = 16;

/**
 * Tooltip — shared wrapper over Radix Tooltip.
 *
 * `NetworkSwitcher`, `SorobanInvokeButton`, and `AccountCard` each hand-rolled
 * their own show/hide state before this existed, which meant three different
 * behaviours for keyboard users. Radix gives focus handling, dismiss-on-Escape,
 * and the `aria-describedby` wiring for free.
 *
 * The provider is included here so a single `<Tooltip>` works standalone;
 * nesting inside an outer provider is supported by Radix and is what you want
 * when several tooltips should share one delay timer.
 */
export function Tooltip({
  content,
  children,
  side = "top",
  align = "center",
  delayDuration = 200,
  className,
  avoidCollisions = true,
  collisionPadding = 8,
  open,
  onOpenChange,
}: TooltipProps) {
  const isControlled = open !== undefined;
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isOpen = isControlled ? open : uncontrolledOpen;
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== "undefined" ? window.innerWidth : 1024,
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (!isControlled) setUncontrolledOpen(next);
      onOpenChange?.(next);
    },
    [isControlled, onOpenChange],
  );

  // WCAG 2.1 SC 1.4.13 (Dismissable): Escape closes an open tooltip without
  // moving focus or pointer, whether it opened from hover or focus.
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleOpenChange(false);
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, handleOpenChange]);

  if (content === null || content === undefined || content === "") {
    return children;
  }

  const isMobileViewport = viewportWidth < MOBILE_BREAKPOINT;
  const effectiveSide =
    isMobileViewport && (side === "left" || side === "right") ? "top" : side;
  const constrainedMaxWidth = Math.max(
    120,
    Math.min(DEFAULT_MAX_WIDTH, viewportWidth - VIEWPORT_PADDING),
  );

  return (
    <TooltipPrimitive.Provider delayDuration={delayDuration}>
      <TooltipPrimitive.Root open={isOpen} onOpenChange={handleOpenChange}>
        <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            side={effectiveSide}
            align={align}
            sideOffset={6}
            avoidCollisions={avoidCollisions}
            collisionPadding={collisionPadding}
            sticky="partial"
            style={{ maxWidth: `${constrainedMaxWidth}px` }}
            className={cn(
              "z-[9999] max-w-[min(260px,calc(100vw-16px),var(--radix-tooltip-content-available-width,260px))] rounded-lg border border-line bg-surface-2 px-2.5 py-1.5",
              "text-[11px] leading-relaxed text-ink shadow-lg break-words [overflow-wrap:anywhere]",
            collisionPadding={8}
            className={cn(
              "z-[9999] w-max max-w-[260px] max-w-[min(260px,calc(100vw-16px))] rounded-lg border border-line bg-surface-2 px-2.5 py-1.5",
              "whitespace-normal break-words [overflow-wrap:anywhere]",
              "text-[11px] leading-relaxed text-ink shadow-lg",
              "data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in",
              "data-[state=closed]:animate-out data-[state=closed]:fade-out",
              className,
            )}
          >
            {content}
            <TooltipPrimitive.Arrow className="fill-[var(--color-line)]" />
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  );
}

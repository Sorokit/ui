import { forwardRef, type ReactNode, useEffect } from "react";

import { Button } from "./Button";

type ButtonProps = React.ComponentProps<typeof Button>;

export interface IconButtonProps
  extends Omit<
    ButtonProps,
    "aria-label" | "children" | "iconOnly" | "leftIcon" | "rightIcon" | "asChild" | "href"
  > {
  /** The icon to render. It is hidden from assistive technology. */
  icon: ReactNode;
  /**
   * Accessible name announced by screen readers (issue #1289). Required: an
   * icon-only button has no visible text, so without it assistive technology
   * would only announce "button".
   */
  "aria-label": string;
  /**
   * Hover tooltip text. Defaults to `aria-label` so sighted mouse users see
   * the same description screen reader users hear.
   */
  title?: string;
}

/**
 * A square, icon-only button with a required accessible name.
 *
 * Renders a native `<button>`, so it stays in the tab order and activates
 * with Enter / Space like any other button.
 *
 * @example
 * ```tsx
 * <IconButton icon={<HugeiconsIcon icon={Cancel01Icon} />} aria-label="Close dialog" onClick={onClose} />
 * ```
 */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  (
    {
      icon,
      "aria-label": ariaLabel,
      title,
      variant = "ghost",
      type = "button",
      ...props
    },
    ref,
  ) => {
    const label = typeof ariaLabel === "string" ? ariaLabel.trim() : "";

    useEffect(() => {
      if (!label && import.meta.env.DEV) {
        console.error(
          "IconButton: an `aria-label` describing the button's action is required. " +
            "Icon-only buttons are otherwise announced as just \"button\" by screen readers.",
        );
      }
    }, [label]);

    return (
      <Button
        ref={ref}
        type={type}
        variant={variant}
        iconOnly
        aria-label={label || undefined}
        title={title ?? (label || undefined)}
        {...props}
      >
        <span aria-hidden="true" className="inline-flex items-center justify-center">
          {icon}
        </span>
      </Button>
    );
  },
);
IconButton.displayName = "IconButton";

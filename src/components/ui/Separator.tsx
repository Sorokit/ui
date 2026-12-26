export interface SeparatorProps {
  className?: string;
  label?: string;
  orientation?: "horizontal" | "vertical";
  spacing?: "sm" | "md" | "lg";
  /** Thickness in pixels. Defaults to 1. */
  height?: number;
  /**
   * Purely visual separators (no semantic meaning in the layout) should be
   * hidden from the accessibility tree rather than announced as a
   * `separator` landmark on every render (issue #963). When true, the root
   * gets `role="none"` and `aria-hidden="true"` instead of
   * `role="separator"`/`aria-orientation`.
   */
  decorative?: boolean;
}

const spacingMap = {
  sm: "my-2",
  md: "my-4",
  lg: "my-6",
} as const;

export function Separator({
  className,
  label,
  orientation = "horizontal",
  spacing = "md",
  height = 1,
  decorative = false,
}: SeparatorProps) {
  // data-orientation mirrors Radix so styling can target either orientation
  const a11yProps = decorative
    ? {
        role: "none" as const,
        "aria-hidden": true as const,
        "data-orientation": orientation,
      }
    : {
        role: "separator" as const,
        "aria-orientation": orientation,
        "data-orientation": orientation,
      };

  if (orientation === "vertical") {
    return (
      <div
        {...a11yProps}
        // self-stretch + min-h-full keep the divider's height tied to its
        // flex container even when that container uses align-items:
        // stretch, where an unconstrained h-full alone collapses to 0px
        // (issue #963).
        className={`h-full self-stretch min-h-full bg-line ${className ?? ""}`}
        style={{ width: height }}
      />
    );
  }

  if (label) {
    return (
      <div
        {...a11yProps}
        className={`flex items-center gap-3 ${spacingMap[spacing]} ${className ?? ""}`}
      >
        <div className="flex-1 bg-line" style={{ height }} />
        <span className="text-ink-4 text-[11px] shrink-0">{label}</span>
        <div className="flex-1 bg-line" style={{ height }} />
      </div>
    );
  }

  return (
    <div
      {...a11yProps}
      className={`bg-line w-full ${spacingMap[spacing]} ${className ?? ""}`}
      style={{ height }}
    />
  );
}

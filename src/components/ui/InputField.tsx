import { forwardRef, useId, useState } from "react";

import { cn } from "@/lib/utils";

import { Input } from "./Input";

type InputProps = React.ComponentProps<typeof Input>;

export interface InputFieldProps extends InputProps {
  /**
   * Show a "X / MAX characters" counter below the field while it has focus
   * (issue #1290). Only rendered when `maxLength` is set. Defaults to true.
   */
  showCharacterCount?: boolean;
}

function lengthOf(value: unknown): number {
  return value === undefined || value === null ? 0 : String(value).length;
}

/**
 * An `Input` that tells the user how much of `maxLength` they have used.
 *
 * While focused, a counter reading e.g. "10 / 100 characters" is shown
 * below the field and linked to it through `aria-describedby`; it is hidden
 * again on blur. Works for both controlled and uncontrolled inputs.
 *
 * @example
 * ```tsx
 * <InputField label="Memo" maxLength={28} value={memo} onChange={(e) => setMemo(e.target.value)} />
 * ```
 */
export const InputField = forwardRef<HTMLInputElement, InputFieldProps>(
  (
    {
      showCharacterCount = true,
      maxLength,
      onFocus,
      onBlur,
      onChange,
      "aria-describedby": describedBy,
      ...props
    },
    ref,
  ) => {
    const counterId = useId();
    const [focused, setFocused] = useState(false);
    const isControlled = props.value !== undefined;
    const [uncontrolledLength, setUncontrolledLength] = useState(() =>
      lengthOf(props.defaultValue),
    );
    const length = isControlled ? lengthOf(props.value) : uncontrolledLength;

    const hasLimit = typeof maxLength === "number" && maxLength >= 0;
    const showCounter = showCharacterCount && hasLimit && focused;

    return (
      <div className="flex flex-col">
        <Input
          ref={ref}
          maxLength={maxLength}
          aria-describedby={
            [describedBy, showCounter ? counterId : undefined]
              .filter(Boolean)
              .join(" ") || undefined
          }
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          onChange={(e) => {
            if (!isControlled) setUncontrolledLength(e.target.value.length);
            onChange?.(e);
          }}
          {...props}
        />
        {showCounter && (
          <p
            id={counterId}
            data-testid="input-character-count"
            aria-live="polite"
            className={cn(
              "-mt-3 text-right text-[11px] tabular-nums",
              length >= maxLength ? "text-red" : "text-ink-3",
            )}
          >
            {length} / {maxLength} characters
          </p>
        )}
      </div>
    );
  },
);
InputField.displayName = "InputField";

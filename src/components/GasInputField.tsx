import { useEffect, useId, useRef, useState } from "react";

import { SOROBAN_MAX_INSTRUCTIONS } from "@/components/GasOptimizer";
import { Input } from "@/components/ui/Input";

/** Fraction of the chain limit above which a "high gas" warning is shown. */
export const HIGH_GAS_WARNING_RATIO = 0.5;

export type GasValidationStatus = "empty" | "ok" | "warning" | "error";

export interface GasValidationResult {
  status: GasValidationStatus;
  /** Parsed gas value, or null when the input is empty or not a number. */
  gas: number | null;
  message: string | null;
  /** True only when the value may be submitted (ok or warning). */
  valid: boolean;
}

const formatGas = (n: number) => n.toLocaleString("en-US");

/**
 * Validate a user-entered gas (CPU instruction) limit against the chain
 * maximum (#1287). Values above `maxGas` are rejected outright; values above
 * half of it are allowed but flagged.
 */
export function validateGas(
  raw: string,
  maxGas: number = SOROBAN_MAX_INSTRUCTIONS,
): GasValidationResult {
  const trimmed = raw.trim().replace(/[,_\s]/g, "");
  if (trimmed === "") {
    return { status: "empty", gas: null, message: null, valid: false };
  }
  if (!/^\d+$/.test(trimmed)) {
    return {
      status: "error",
      gas: null,
      message: "Gas must be a whole, positive number",
      valid: false,
    };
  }
  const gas = Number(trimmed);
  if (!Number.isSafeInteger(gas) || gas <= 0) {
    return {
      status: "error",
      gas: Number.isSafeInteger(gas) ? gas : null,
      message:
        gas <= 0
          ? "Gas must be greater than 0"
          : `Gas exceeds the chain limit of ${formatGas(maxGas)}`,
      valid: false,
    };
  }
  if (gas > maxGas) {
    return {
      status: "error",
      gas,
      message: `Gas exceeds the chain limit of ${formatGas(maxGas)}. The transaction would fail on chain.`,
      valid: false,
    };
  }
  if (gas > maxGas * HIGH_GAS_WARNING_RATIO) {
    const pct = Math.round((gas / maxGas) * 100);
    return {
      status: "warning",
      gas,
      message: `High gas: ${pct}% of the chain limit (${formatGas(maxGas)}). Double-check this value.`,
      valid: true,
    };
  }
  return { status: "ok", gas, message: null, valid: true };
}

export interface GasInputFieldProps {
  /** Controlled value. Omit for an uncontrolled field. */
  value?: string;
  defaultValue?: string;
  /** Chain maximum gas per transaction. Defaults to the Soroban limit. */
  maxGas?: number;
  label?: string;
  name?: string;
  disabled?: boolean;
  className?: string;
  /** Fired on every change with the raw value and its validation result. */
  onChange?: (value: string, validation: GasValidationResult) => void;
  /**
   * When provided, a submit button is rendered. It is disabled, and
   * `onSubmit` is never called, while the gas value is empty or invalid.
   */
  onSubmit?: (gas: number) => void;
  submitLabel?: string;
}

/**
 * Gas limit input validated against the chain maximum (#1287): shows a
 * warning above 50% of the limit, an error above the limit, and blocks
 * submission of invalid values — including native form submission, via
 * the input's custom validity.
 */
export function GasInputField({
  value: valueProp,
  defaultValue = "",
  maxGas = SOROBAN_MAX_INSTRUCTIONS,
  label = "Gas limit",
  name,
  disabled,
  className,
  onChange,
  onSubmit,
  submitLabel = "Submit",
}: GasInputFieldProps) {
  const [internal, setInternal] = useState(defaultValue);
  const value = valueProp ?? internal;
  const validation = validateGas(value, maxGas);
  const inputRef = useRef<HTMLInputElement>(null);
  const warningId = useId();

  // Block native <form> submission of an out-of-range value as well.
  useEffect(() => {
    inputRef.current?.setCustomValidity(
      validation.status === "error" ? (validation.message ?? "Invalid gas") : "",
    );
  }, [validation.status, validation.message]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = e.target.value;
    if (valueProp === undefined) setInternal(next);
    onChange?.(next, validateGas(next, maxGas));
  };

  const handleSubmit = () => {
    if (!validation.valid || validation.gas === null) return;
    onSubmit?.(validation.gas);
  };

  return (
    <div className={className}>
      <Input
        ref={inputRef}
        label={label}
        name={name}
        inputMode="numeric"
        autoComplete="off"
        value={value}
        onChange={handleChange}
        disabled={disabled}
        hint={`Max ${formatGas(maxGas)}`}
        error={validation.status === "error" ? (validation.message ?? undefined) : undefined}
        aria-describedby={validation.status === "warning" ? warningId : undefined}
        onKeyDown={(e) => {
          if (e.key === "Enter" && onSubmit) {
            e.preventDefault();
            handleSubmit();
          }
        }}
      />
      {validation.status === "warning" && (
        <p
          id={warningId}
          role="status"
          data-testid="gas-warning"
          className="mt-1 text-[11px] text-warning"
        >
          {validation.message}
        </p>
      )}
      {onSubmit && (
        <button
          type="button"
          onClick={handleSubmit}
          disabled={disabled || !validation.valid}
          className="mt-3 px-3 py-1.5 text-xs font-medium rounded-lg bg-brand text-white disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {submitLabel}
        </button>
      )}
    </div>
  );
}

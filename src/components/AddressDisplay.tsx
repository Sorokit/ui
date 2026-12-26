import {
  AlertCircleIcon,
  Cancel01Icon,
  Copy01Icon,
  Tick01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useEffect, useRef, useState } from "react";

import { Tooltip } from "@/components/ui/Tooltip";
import { cn, truncateAddress, validateStellarAddress } from "@/lib/utils";

export interface AddressDisplayProps {
  address: string;
  start?: number;
  end?: number;
  showFull?: boolean;
  className?: string;
  label?: string;
  onCopy?: () => void;
  onCopyError?: () => void;
  size?: "sm" | "md" | "lg";
  masked?: boolean;
  mono?: boolean;
  /**
   * A resolved Stellar federation name (SEP-2, e.g. "alice*example.com") for
   * this address, if the host app already looked one up. `AddressDisplay`
   * has no blockchain logic of its own (see package.json's description), so
   * federation resolution itself is the host's responsibility; this only
   * renders the result.
   */
  federationName?: string | null;
  /**
   * Set when the host app's federation lookup for this address failed
   * (network error, no record, timeout, etc). Renders a subtle warning
   * indicator instead of silently omitting the federation tag, so the
   * failure isn't invisible to the user.
   */
  federationError?: boolean;
}

const sizeConfig = {
  sm: { text: "text-[10px]", icon: 10 },
  md: { text: "text-[11px]", icon: 12 },
  lg: { text: "text-[13px]", icon: 14 },
} as const;

const COPIED_RESET_MS = 1000;
const FAILED_RESET_MS = 1500;

/**
 * `document.execCommand("copy")` fallback for non-secure contexts (plain
 * HTTP), where navigator.clipboard is undefined. Deprecated but still the
 * only synchronous copy mechanism outside a secure context.
 */
function copyViaExecCommand(text: string): boolean {
  const textarea = document.createElement("textarea");
  textarea.value = text;
  // `readOnly` keeps mobile browsers from raising the on-screen keyboard for
  // the throwaway textarea while it is focused for the copy.
  textarea.readOnly = true;
  textarea.setAttribute("aria-hidden", "true");
  textarea.style.position = "fixed";
  textarea.style.top = "0";
  textarea.style.left = "0";
  textarea.style.opacity = "0";
  textarea.style.pointerEvents = "none";

  // `textarea.select()` replaces whatever the user currently has highlighted
  // on the page, so capture the existing range and put it back afterwards.
  const selection = document.getSelection();
  const previousRange =
    selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;

  document.body.appendChild(textarea);
  textarea.select();
  textarea.setSelectionRange(0, text.length);
  let succeeded: boolean;
  try {
    succeeded = document.execCommand("copy");
  } catch {
    succeeded = false;
  } finally {
    document.body.removeChild(textarea);
    if (previousRange && selection) {
      selection.removeAllRanges();
      selection.addRange(previousRange);
    }
  }
  return succeeded;
}

export function AddressDisplay({
  address,
  start,
  end,
  showFull = false,
  className,
  label,
  onCopy,
  onCopyError,
  size = "md",
  masked = false,
  mono = false,
  federationName = null,
  federationError = false,
}: AddressDisplayProps) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    function handleResize() {
      setViewportWidth(window.innerWidth);
    }
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  function clearResetTimer() {
    if (resetTimerRef.current !== null) {
      clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
  }

  // The "Copied!"/"Copy failed" tooltip is otherwise only cleared by its
  // timeout, which is long enough that moving the cursor away and back before
  // it elapses re-opens the tooltip still showing the stale result instead of
  // the resting "Copy address" state. Clearing failure state on leave keeps
  // the tooltip accurate on re-hover; copied state is left to its timer so the
  // button stays disabled for the full feedback window.
  function resetCopyStateOnLeave() {
    if (copied) return;
    clearResetTimer();
    setCopyFailed(false);
  }

  // Without this, unmounting inside the copied/failed reset window leaves a
  // pending timeout that fires setState on an unmounted component.
  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }
    };
  }, []);

  async function copy() {
    clearResetTimer();
    let succeeded = false;
    if (navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(address);
        succeeded = true;
      } catch {
        succeeded = false;
      }
    }
    if (!succeeded) {
      succeeded = copyViaExecCommand(address);
    }

    if (succeeded) {
      setCopyFailed(false);
      setCopied(true);
      onCopy?.();
      resetTimerRef.current = setTimeout(() => setCopied(false), COPIED_RESET_MS);
    } else {
      setCopied(false);
      setCopyFailed(true);
      onCopyError?.();
      resetTimerRef.current = setTimeout(() => setCopyFailed(false), FAILED_RESET_MS);
    }
  }

  let display: string;
  if (masked) {
    display = `${address.slice(0, 4)}···${address.slice(-4)}`;
  } else if (showFull) {
    display = address;
  } else if (start !== undefined || end !== undefined) {
    display = truncateAddress(address, start ?? 8, end ?? 8);
  } else if (viewportWidth < 640) {
    display = truncateAddress(address, 4, 4);
  } else if (viewportWidth < 1024) {
    display = truncateAddress(address, 6, 6);
  } else {
    display = truncateAddress(address, 8, 8);
  }
  const { text, icon: iconSize } = sizeConfig[size];
  const invalidPublicKey = address.trim().startsWith("G") && !validateStellarAddress(address.trim());

  const addressSpan = (
    <div className="flex items-center gap-2 group">
      <Tooltip content={address}>
        <span
          data-address
          title={address}
          className={cn(
            "break-all leading-relaxed",
            text,
            mono && "font-mono",
            showFull && "select-all",
          )}
        >
          {display}
        </span>
      </Tooltip>
      {invalidPublicKey && (
        <span className="rounded bg-error-dim px-1.5 py-0.5 text-[10px] font-medium text-red" data-testid="invalid-address-badge">
          Invalid address
        </span>
      )}
      {federationName && (
        <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-medium text-ink-2" data-testid="federation-tag">
          {federationName}
        </span>
      )}
      {federationError && (
        <Tooltip content="Federation name lookup failed">
          <span
            role="img"
            aria-label="Federation name lookup failed"
            data-testid="federation-error-indicator"
            className="shrink-0 text-ink-4"
          >
            <HugeiconsIcon
              icon={AlertCircleIcon}
              size={iconSize}
              color="currentColor"
              strokeWidth={1.5}
            />
          </span>
        </Tooltip>
      )}
      <Tooltip
        content={copyFailed ? "Copy failed" : copied ? "Copied!" : "Copy address to clipboard"}
      >
        <button
          onClick={copy}
          onMouseLeave={resetCopyStateOnLeave}
          disabled={copied}
          aria-label={
            copyFailed
              ? "Failed to copy address"
              : copied
                ? "Address copied"
                : "Copy address to clipboard"
          }
          className={cn(
            "shrink-0 p-1 rounded-md transition-all",
            copyFailed
              ? "text-red bg-error-dim"
              : copied
                ? "text-green bg-success-dim cursor-not-allowed"
                : "text-ink-3 hover:text-ink-2 hover:bg-surface-2 opacity-50 hover:opacity-100",
          )}
        >
          <HugeiconsIcon
            icon={copyFailed ? Cancel01Icon : copied ? Tick01Icon : Copy01Icon}
            size={iconSize}
            color="currentColor"
            strokeWidth={2}
          />
        </button>
      </Tooltip>
      {/*
        The icon swap and the button's aria-label are not reliably announced by
        screen readers, so the copy result - especially a failure in a
        non-secure context - was silent for assistive technology. This live
        region announces both outcomes.
      */}
      <span role="status" aria-live="polite" className="sr-only">
        {copyFailed
          ? "Failed to copy address"
          : copied
            ? "Address copied to clipboard"
            : ""}
      </span>
    </div>
  );

  if (label) {
    return (
      <dl className={cn("flex flex-col gap-1", className)}>
        <dt className="text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-4">
          {label}
        </dt>
        <dd className="m-0">{addressSpan}</dd>
      </dl>
    );
  }

  return (
    <div className={cn("flex flex-col gap-1", className)}>
      {addressSpan}
    </div>
  );
}

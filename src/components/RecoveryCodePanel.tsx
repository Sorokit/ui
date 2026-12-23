/**
 * RecoveryCodePanel (#1256) — generate a time-limited emergency recovery code
 * while the wallet works, and redeem it later if the extension breaks.
 *
 * See `src/lib/recovery-code.ts` and `docs/recovery-codes.md` for the security
 * model: the code is shown once, only a salted hash is stored, it is single
 * use, and it cannot sign transactions.
 */
import { useId, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { useSorokit } from "@/context/useSorokit";
import {
  type GeneratedRecoveryCode,
  generateRecoveryCode,
  getActiveRecoveryCode,
  RECOVERY_CODE_TTL_OPTIONS,
  redeemRecoveryCode,
} from "@/lib/recovery-code";

type TtlKey = keyof typeof RECOVERY_CODE_TTL_OPTIONS;

const TTL_LABELS: Record<TtlKey, string> = {
  "1h": "1 hour",
  "24h": "24 hours",
  "7d": "7 days",
};

const REDEEM_ERRORS = {
  invalid: "That recovery code is not valid. Check it and try again.",
  expired: "This recovery code has expired. Generate a new one once you regain wallet access.",
  none: "No recovery code has been set up in this browser.",
} as const;

export interface RecoveryCodePanelProps {
  /** Called with the account address once a code is redeemed. */
  onRecover?: (address: string) => void;
}

export function RecoveryCodePanel({ onRecover }: RecoveryCodePanelProps = {}) {
  const { address } = useSorokit();
  const ttlId = useId();
  const [ttl, setTtl] = useState<TtlKey>("24h");
  const [generated, setGenerated] = useState<GeneratedRecoveryCode | null>(null);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [copied, setCopied] = useState(false);

  const [input, setInput] = useState("");
  const [redeemError, setRedeemError] = useState<string | null>(null);
  const [recovered, setRecovered] = useState<string | null>(null);
  const [redeeming, setRedeeming] = useState(false);

  // Read on render so the status reflects the latest generate/redeem.
  const active = getActiveRecoveryCode();

  async function handleGenerate() {
    if (!address) return;
    setGenerating(true);
    setGenerateError(null);
    setCopied(false);
    try {
      setGenerated(
        await generateRecoveryCode(address, { ttlMs: RECOVERY_CODE_TTL_OPTIONS[ttl] }),
      );
    } catch (e) {
      setGenerateError(e instanceof Error ? e.message : "Could not generate a recovery code.");
    } finally {
      setGenerating(false);
    }
  }

  async function handleCopy() {
    if (!generated) return;
    try {
      await navigator.clipboard.writeText(generated.code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  async function handleRedeem(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!input.trim()) {
      setRedeemError("Enter your recovery code.");
      return;
    }
    setRedeeming(true);
    setRedeemError(null);
    try {
      const result = await redeemRecoveryCode(input);
      if (result.status === "ok") {
        setRecovered(result.address);
        setInput("");
        setGenerated(null);
        onRecover?.(result.address);
      } else {
        setRedeemError(REDEEM_ERRORS[result.status]);
      }
    } catch (err) {
      setRedeemError(err instanceof Error ? err.message : "Could not check the recovery code.");
    } finally {
      setRedeeming(false);
    }
  }

  return (
    <Card data-testid="recovery-code-panel">
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Emergency Recovery Code</CardTitle>
          {active && (
            <Badge variant="success" data-testid="recovery-code-active">
              Active until {new Date(active.expiresAt).toLocaleString()}
            </Badge>
          )}
        </div>
        <CardDescription>
          Save a one-time code now. If your wallet extension breaks, redeem it here to get back to
          your account and continue recovery. The code cannot sign transactions or move funds.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {/* Generate */}
        <div className="space-y-3">
          {address ? (
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex flex-col gap-1">
                <label htmlFor={ttlId} className="text-[12px] font-medium text-ink-2">
                  Valid for
                </label>
                <select
                  id={ttlId}
                  value={ttl}
                  onChange={(e) => setTtl(e.target.value as TtlKey)}
                  className="h-9 rounded-lg border border-line bg-surface-2 px-2.5 text-[13px] text-ink"
                >
                  {(Object.keys(TTL_LABELS) as TtlKey[]).map((k) => (
                    <option key={k} value={k}>
                      {TTL_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void handleGenerate()}
                disabled={generating}
              >
                {active || generated ? "Generate new code" : "Generate recovery code"}
              </Button>
            </div>
          ) : (
            <p className="text-[12px] text-ink-3">
              Connect your wallet to generate a recovery code.
            </p>
          )}

          {generateError && (
            <p role="alert" className="text-[12px] text-red">
              {generateError}
            </p>
          )}

          {generated && (
            <div
              className="p-3.5 rounded-lg bg-surface-2 border border-line space-y-2"
              data-testid="generated-recovery-code"
            >
              <p className="text-[12px] font-semibold text-ink">
                Save this code now — it will not be shown again.
              </p>
              <div className="flex items-center gap-3">
                <code
                  className="font-mono text-[16px] tracking-wider text-ink"
                  data-testid="recovery-code-value"
                >
                  {generated.code}
                </code>
                <Button variant="ghost" size="sm" onClick={() => void handleCopy()}>
                  {copied ? "Copied" : "Copy"}
                </Button>
              </div>
              <p className="text-[11px] text-ink-3" data-testid="recovery-code-expiry">
                Valid until {new Date(generated.expiresAt).toLocaleString()}. Single use. Generating
                a new code replaces this one.
              </p>
            </div>
          )}
        </div>

        {/* Redeem */}
        <form
          onSubmit={(e) => void handleRedeem(e)}
          aria-label="Redeem recovery code"
          className="pt-4 border-t border-line space-y-3"
          noValidate
        >
          <Input
            label="Recovery code"
            placeholder="XXXX-XXXX-XXXX-XXXX"
            autoComplete="off"
            spellCheck={false}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              setRedeemError(null);
            }}
            error={redeemError ?? undefined}
          />
          <Button type="submit" variant="primary" size="sm" disabled={redeeming}>
            {redeeming ? "Checking..." : "Recover access"}
          </Button>
        </form>

        {recovered && (
          <div
            role="status"
            data-testid="recovery-success"
            className="p-3.5 rounded-lg bg-success-dim border border-success-dim-strong space-y-1"
          >
            <p className="text-[12px] font-semibold text-green">Access recovered</p>
            <p className="text-[11px] text-ink-2">
              Your account is <code className="font-mono break-all">{recovered}</code>. Reinstall
              your wallet and import your recovery phrase, or follow the co-signer steps above to
              add a new key. This code has now been used.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

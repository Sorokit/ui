import { Copy01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useEffect, useMemo, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/context/ToastContext";
import { cn } from "@/lib/utils";

type Step = 0 | 1 | 2 | 3;

type Signer = {
  id: string;
  address: string;
  weight: number;
  signed: boolean;
};

/**
 * Bumped whenever the shape of the persisted state changes in a way that
 * isn't just adding an optional field (#900). `migrateBuilderState` below
 * must grow a branch for every version bump so older saved state keeps
 * loading instead of being treated as corrupt and wiped.
 */
const CURRENT_SCHEMA_VERSION = 1;

interface BuilderState {
  schemaVersion: number;
  signers: Signer[];
  threshold: number;
  xdr: string;
  status: string;
  notes: string;
}

function isValidSigner(obj: unknown): obj is Signer {
  if (!obj || typeof obj !== "object") return false;
  const s = obj as Record<string, unknown>;
  return (
    typeof s.id === "string" &&
    typeof s.address === "string" &&
    typeof s.weight === "number" &&
    !Number.isNaN(s.weight) &&
    typeof s.signed === "boolean"
  );
}

/** Structural check shared by every schema version: the fields below never
 *  change shape across a migration, only whether `schemaVersion` is present. */
function hasValidBuilderFields(s: Record<string, unknown>): boolean {
  if ("signers" in s && s.signers !== undefined) {
    if (!Array.isArray(s.signers) || !s.signers.every(isValidSigner)) return false;
  }
  if ("threshold" in s && s.threshold !== undefined) {
    if (typeof s.threshold !== "number" || Number.isNaN(s.threshold)) return false;
  }
  if ("xdr" in s && s.xdr !== undefined && typeof s.xdr !== "string") return false;
  if ("status" in s && s.status !== undefined && typeof s.status !== "string") return false;
  if ("notes" in s && s.notes !== undefined && typeof s.notes !== "string") return false;
  return true;
}

/**
 * Validates (and migrates) a parsed `STORAGE_KEY` payload in one pass.
 * Pre-#900 saves never wrote a `schemaVersion` field at all (version 0, the
 * implicit starting point before versioning existed). Rather than rejecting
 * that shape outright and silently clearing a user's real saved transaction,
 * it's recognized here and stamped with the current version so it loads
 * normally. Returns null when the state doesn't match any known shape,
 * legacy or current, so the caller can fall back to treating it as corrupt.
 */
function migrateBuilderState(parsed: unknown): BuilderState | null {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const s = parsed as Record<string, unknown>;

  if (s.schemaVersion === CURRENT_SCHEMA_VERSION) {
    return hasValidBuilderFields(s) ? (s as unknown as BuilderState) : null;
  }

  // Legacy (pre-versioning) shape: no schemaVersion field at all.
  if (s.schemaVersion === undefined && hasValidBuilderFields(s)) {
    return { ...(s as Omit<BuilderState, "schemaVersion">), schemaVersion: CURRENT_SCHEMA_VERSION };
  }

  return null;
}

const STORAGE_KEY = "sorokit-multisig-builder-state";
const memoryStorage = new Map<string, string>();

function getStorage() {
  if (typeof window === "undefined") return null;

  try {
    const storage = window.localStorage;
    if (storage && typeof storage.getItem === "function" && typeof storage.setItem === "function" && typeof storage.removeItem === "function") {
      return storage;
    }
  } catch {
    // Ignore storage access failures in non-browser or restricted environments.
  }

  // Issue #654: return an in-memory shim instead of redefining
  // `window.localStorage`, which mutated the global and contaminated JSDOM
  // test suites and other components.
  return {
    getItem: (key: string) => memoryStorage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memoryStorage.set(key, value);
    },
    removeItem: (key: string) => {
      memoryStorage.delete(key);
    },
    clear: () => {
      memoryStorage.clear();
    },
  };
}

let signerSequence = 0;

/** Issue #654: generate collision-free signer ids so removing a middle signer
 *  and adding a new one cannot produce duplicate React keys. */
function uniqueSignerId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `signer-${crypto.randomUUID()}`;
  }
  signerSequence += 1;
  return `signer-${Date.now()}-${signerSequence}`;
}

function createSigner(id: string = uniqueSignerId()): Signer {
  return { id, address: "", weight: 1, signed: false };
}

function formatTimestamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

function validateThreshold(signers: Signer[], threshold: number) {
  const totalWeight = signers.reduce((sum, signer) => sum + signer.weight, 0);
  const valid = signers.length > 0 && threshold > 0 && threshold <= totalWeight;
  return { totalWeight, valid };
}

function validateXdr(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "XDR is required";
  if (!/^[A-Za-z0-9+/=\s]+$/.test(trimmed)) return "Invalid base64";
  const compact = trimmed.replace(/\s+/g, "");
  if (compact.length % 4 !== 0) return "Invalid base64";

  try {
    const binary = atob(compact);
    if (binary.length === 0) return "XDR is empty";
    // Stellar XDR is padded to 4-byte boundaries.
    if (binary.length % 4 !== 0) return "Invalid XDR length";
    return null;
  } catch {
    return "Invalid base64";
  }
}

/** Indices of signers whose trimmed, non-empty address repeats an earlier
 *  signer's address. A signer with a blank address is not yet a duplicate of
 *  anything, so empty values are excluded. */
function findDuplicateSignerIndices(signers: Signer[]): Set<number> {
  const seen = new Map<string, number>();
  const duplicates = new Set<number>();
  signers.forEach((signer, index) => {
    const address = signer.address.trim();
    if (!address) return;
    const firstIndex = seen.get(address);
    if (firstIndex === undefined) {
      seen.set(address, index);
    } else {
      duplicates.add(firstIndex);
      duplicates.add(index);
    }
  });
  return duplicates;
}

export function MultiSigTransactionBuilder() {
  const [step, setStep] = useState<Step>(0);
  const [signers, setSigners] = useState<Signer[]>([createSigner()]);
  const [threshold, setThreshold] = useState(1);
  const [xdr, setXdr] = useState("<tx:xdr:placeholder>");
  const [status, setStatus] = useState("Draft");
  const [notes, setNotes] = useState("");
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [loadedMessage, setLoadedMessage] = useState<string | null>(null);
  const [xdrError, setXdrError] = useState<string | null>(null);
  const { success: showSuccessToast, warning: showWarningToast } = useToast();

  const { totalWeight, valid } = useMemo(() => validateThreshold(signers, threshold), [signers, threshold]);
  const duplicateSignerIndices = useMemo(() => findDuplicateSignerIndices(signers), [signers]);
  const hasDuplicateSigners = duplicateSignerIndices.size > 0;

  useEffect(() => {
    if (step === 0) return;
    const timer = window.setTimeout(() => setSavedMessage(null), 1800);
    return () => window.clearTimeout(timer);
  }, [savedMessage, step]);

  function updateSigner(index: number, updates: Partial<Signer>) {
    setSigners((current) => current.map((signer, signerIndex) => signerIndex === index ? { ...signer, ...updates } : signer));
  }

  function addSigner() {
    setSigners((current) => [...current, createSigner()]);
  }

  function removeSigner(index: number) {
    setSigners((current) => current.filter((_, signerIndex) => signerIndex !== index));
  }

  function toggleSignerSigned(index: number) {
    setSigners((current) => current.map((signer, signerIndex) => signerIndex === index ? { ...signer, signed: !signer.signed } : signer));
  }

  function saveJson() {
    const storage = getStorage();
    if (!storage) {
      setSavedMessage("Storage is unavailable in this environment");
      return;
    }

    const payload: BuilderState = { schemaVersion: CURRENT_SCHEMA_VERSION, signers, threshold, xdr, status, notes };
    storage.setItem(STORAGE_KEY, JSON.stringify(payload));
    setSavedMessage("Saved transaction JSON");
  }

  function loadSaved() {
    const storage = getStorage();
    if (!storage) {
      setLoadedMessage("Storage is unavailable in this environment");
      return;
    }

    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) {
      setLoadedMessage("No saved transaction found");
      return;
    }
    try {
      const parsed = JSON.parse(raw);
      const migrated = migrateBuilderState(parsed);
      if (!migrated) {
        storage.removeItem(STORAGE_KEY);
        setSigners([createSigner()]);
        setThreshold(1);
        setXdr("<tx:xdr:placeholder>");
        setStatus("Draft");
        setNotes("");
        setXdrError(null);
        setStep(0);
        setLoadedMessage("Saved state was corrupt or invalid and has been reset");
        showWarningToast("Saved state was corrupt or invalid and has been reset");
        return;
      }
      setSigners(migrated.signers ?? [createSigner()]);
      setThreshold(migrated.threshold ?? 1);
      const nextXdr = migrated.xdr ?? "<tx:xdr:placeholder>";
      setXdr(nextXdr);
      setXdrError(validateXdr(nextXdr));
      setStatus(migrated.status ?? "Draft");
      setNotes(migrated.notes ?? "");
      setStep(1);
      setLoadedMessage("Loaded saved transaction");
    } catch {
      storage.removeItem(STORAGE_KEY);
      setSigners([createSigner()]);
      setThreshold(1);
      setXdr("<tx:xdr:placeholder>");
      setStatus("Draft");
      setNotes("");
      setXdrError(null);
      setStep(0);
      setLoadedMessage("Saved state was corrupt or invalid and has been reset");
      showWarningToast("Saved state was corrupt or invalid and has been reset");
    }
  }

  function nextStep() {
    if (step === 1) {
      const error = validateXdr(xdr);
      setXdrError(error);
      if (error) return;
    }
    if (step < 3) setStep((current) => (current + 1) as Step);
  }

  function prevStep() {
    if (step > 0) setStep((current) => (current - 1) as Step);
  }

  const stepTitle = ["Signer configuration", "Build transaction", "Collect signatures", "Final confirmation"][step];

  return (
    <div className="rounded-xl border border-line bg-surface overflow-hidden">
      <div className="flex items-center justify-between border-b border-line px-6 py-4">
        <div>
          <h3 className="text-[14px] font-semibold text-ink">Multi-signature transaction builder</h3>
          <p className="text-[12px] text-ink-3 mt-0.5">Create and manage multi-sig transactions step by step.</p>
        </div>
        <Badge variant="teal">Multi-sig</Badge>
      </div>

      <div className="px-6 py-5">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface-2 px-4 py-3">
          <div>
            <p className="text-[12px] font-semibold text-ink">{stepTitle}</p>
            <p className="text-[11px] text-ink-3">{step === 0 ? "Define signers and threshold" : step === 1 ? "Prepare the transaction payload" : step === 2 ? "Track collected signatures" : "Confirm and submit"}</p>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={saveJson}>Save JSON</Button>
            <Button variant="secondary" size="sm" onClick={loadSaved}>Load saved</Button>
          </div>
        </div>

        {savedMessage ? <p className="mb-3 text-[12px] text-success">{savedMessage}</p> : null}
        {loadedMessage ? <p className="mb-3 text-[12px] text-brand">{loadedMessage}</p> : null}

        {step === 0 ? (
          <div className="flex flex-col gap-4">
            <div className="rounded-lg border border-line bg-surface-2 p-4">
              <div className="mb-3 flex items-center justify-between">
                <h4 className="text-[13px] font-semibold text-ink">Signer configuration</h4>
                <Button variant="secondary" size="sm" onClick={addSigner}>Add signer</Button>
              </div>
              <div className="flex flex-col gap-3">
                {signers.map((signer, index) => (
                  <div key={signer.id} className="rounded-lg border border-line bg-surface p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <p className="text-[12px] font-semibold text-ink">Signer {index + 1}</p>
                      {signers.length > 1 ? (
                        <Button variant="ghost" size="sm" onClick={() => removeSigner(index)}>Remove</Button>
                      ) : null}
                    </div>
                    <div className="grid gap-3 md:grid-cols-2">
                      <div>
                        <Input label={`Signer ${index + 1} address`} placeholder="G..." value={signer.address} onChange={(event) => updateSigner(index, { address: event.target.value })} />
                        {duplicateSignerIndices.has(index) ? (
                          <p className="mt-1 text-[11px] text-red">This address is already used by another signer</p>
                        ) : null}
                      </div>
                      <Input label={`Signer ${index + 1} weight`} type="number" min="1" value={signer.weight} onChange={(event) => updateSigner(index, { weight: Number(event.target.value) || 1 })} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-line bg-surface-2 p-4">
              <label className="text-[12px] font-medium text-ink-2" htmlFor="multisig-threshold">Threshold</label>
              <Input id="multisig-threshold" label="Threshold" placeholder="M-of-N" type="number" min="1" value={threshold} onChange={(event) => setThreshold(Number(event.target.value) || 1)} />
              <div className="mt-3 rounded-lg border border-line bg-surface p-3 text-[12px] text-ink-2">
                <p>Total weight: {totalWeight}</p>
                <p className={cn("mt-1", valid ? "text-success" : "text-red")}>{valid ? "Threshold is valid" : "Threshold exceeds available weight"}</p>
                {hasDuplicateSigners ? (
                  <p className="mt-1 text-red">Duplicate signer addresses must be resolved before continuing</p>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}

        {step === 1 ? (
          <div className="flex flex-col gap-4">
            <div className="rounded-lg border border-line bg-surface-2 p-4">
              <h4 className="text-[13px] font-semibold text-ink">Build transaction</h4>
              <p className="mt-1 text-[12px] text-ink-3">Compose an XDR payload for the selected signers and threshold.</p>
              <textarea
                id="multisig-xdr"
                aria-label="Transaction XDR"
                rows={8}
                value={xdr}
                onChange={(event) => {
                  const next = event.target.value;
                  setXdr(next);
                  if (xdrError) setXdrError(validateXdr(next));
                }}
                className={cn(
                  "mt-3 w-full rounded-lg border bg-surface px-4 py-3 text-[13px] font-mono text-ink",
                  xdrError ? "border-red" : "border-line",
                )}
                aria-invalid={xdrError ? true : undefined}
                aria-describedby={xdrError ? "multisig-xdr-error" : undefined}
              />
              {xdrError ? (
                <p id="multisig-xdr-error" className="mt-2 text-[12px] text-red" role="alert">
                  {xdrError}
                </p>
              ) : null}
            </div>
            <div className="rounded-lg border border-line bg-surface-2 p-4">
              <label className="text-[12px] font-medium text-ink-2" htmlFor="multisig-status">Status</label>
              <Input id="multisig-status" label="Status" value={status} onChange={(event) => setStatus(event.target.value)} />
              <label className="mt-3 block text-[12px] font-medium text-ink-2" htmlFor="multisig-notes">Notes</label>
              <textarea id="multisig-notes" rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} className="mt-2 w-full rounded-lg border border-line bg-surface px-4 py-3 text-[13px] text-ink" />
            </div>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="flex flex-col gap-3">
            {signers.map((signer, index) => (
              <div key={signer.id} className="rounded-lg border border-line bg-surface-2 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[13px] font-semibold text-ink">{signer.address || `Signer ${index + 1}`}</p>
                    <p className="text-[12px] text-ink-3">Weight {signer.weight}</p>
                  </div>
                  <Button variant={signer.signed ? "primary" : "secondary"} size="sm" onClick={() => toggleSignerSigned(index)}>
                    {signer.signed ? "Signed" : "Pending"}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : null}

        {step === 3 ? (
          <div className="flex flex-col gap-4">
            <div className="rounded-lg border border-line bg-surface-2 p-4">
              <h4 className="text-[13px] font-semibold text-ink">Final confirmation</h4>
              <p className="mt-1 text-[12px] text-ink-3">Review the configured signers, threshold, XDR, and signature state before submission.</p>
              <div className="mt-3 rounded-lg border border-line bg-surface p-3 text-[12px] text-ink-2">
                <p>Threshold: {threshold} of {signers.length}</p>
                <p>Total weight: {totalWeight}</p>
                <p>Status: {status}</p>
                <p>Signed: {signers.filter((signer) => signer.signed).length}/{signers.length}</p>
              </div>
            </div>
            <div className="rounded-lg border border-line bg-surface-2 p-4">
              <p className="text-[12px] font-semibold text-ink">Transaction notes</p>
              <p className="mt-1 text-[12px] text-ink-3">{notes || "No notes provided."}</p>
            </div>
            <div className="rounded-lg border border-line bg-surface-2 p-4">
              <div className="flex items-center justify-between">
                <p className="text-[12px] font-semibold text-ink">Prepared XDR</p>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-ink-3 hover:text-ink-2 h-auto py-1 px-2 text-[11px]"
                  onClick={() => {
                    navigator.clipboard.writeText(xdr).catch(() => {});
                    showSuccessToast("XDR copied to clipboard");
                  }}
                  title="Copy XDR"
                  aria-label="Copy XDR to clipboard"
                >
                  <HugeiconsIcon icon={Copy01Icon} size={14} className="mr-1 inline-block" />
                  Copy
                </Button>
              </div>
              <pre className="mt-2 whitespace-pre-wrap break-all text-[12px] font-mono text-ink-2">{xdr}</pre>
            </div>
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between border-t border-line px-6 py-4">
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={prevStep} disabled={step === 0}>Previous</Button>
          <Button
            size="sm"
            onClick={nextStep}
            disabled={step === 3 || (step === 0 && (!valid || hasDuplicateSigners))}
          >
            Next
          </Button>
        </div>
        <p className="text-[12px] text-ink-3">Last updated {formatTimestamp(new Date().toISOString())}</p>
      </div>
    </div>
  );
}

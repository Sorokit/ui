/**
 * Public gateways tried in order when an `ipfs://` asset fails to load.
 * A 429 (rate limit) or 504 (gateway timeout) from one gateway says nothing
 * about the others, so every request walks this list before giving up.
 */
export const IPFS_GATEWAYS = [
  "https://ipfs.io/ipfs/",
  "https://cloudflare-ipfs.com/ipfs/",
  "https://gateway.pinata.cloud/ipfs/",
  "https://dweb.link/ipfs/",
] as const;

export const IPFS_GATEWAY_COUNT = IPFS_GATEWAYS.length;

/** Time allowed for a single gateway request before moving to the next one. */
export const IPFS_REQUEST_TIMEOUT_MS = 8_000;

/** CIDv0: base58btc multihash, always 46 characters starting with "Qm". */
const CID_V0 = /^Qm[1-9A-HJ-NP-Za-km-z]{44}$/;
/**
 * CIDv1 in its canonical base32 (lowercase, "b" multibase prefix) form, e.g.
 * "bafybei…" or "bafkrei…". Gateways also accept the base36 "k…" form used
 * for IPNS keys, so that is allowed too.
 */
const CID_V1_BASE32 = /^b[a-z2-7]{58,}$/;
const CID_V1_BASE36 = /^k[0-9a-z]{49,}$/;

/** `https://<host>/ipfs/<cid>[/path]`, e.g. ipfs.io or a Pinata gateway. */
const PATH_GATEWAY = /^https?:\/\/[^/?#]+\/ipfs\/(.+)$/i;
/** `https://<cid>.ipfs.<host>[/path]`, e.g. dweb.link, w3s.link, nftstorage.link. */
const SUBDOMAIN_GATEWAY = /^https?:\/\/([a-z0-9]+)\.ipfs\.[^/?#]+(.*)$/i;

export interface IpfsPath {
  cid: string;
  /** Sub-path inside the CID's DAG, without a leading slash ("" when none). */
  path: string;
}

/** True when `value` is a CIDv0 or a base32/base36 CIDv1 string. */
export function isValidCid(value: string): boolean {
  return CID_V0.test(value) || CID_V1_BASE32.test(value) || CID_V1_BASE36.test(value);
}

/**
 * Split an IPFS reference into its CID and nested file path. Accepts
 *
 * - `ipfs://<cid>[/path]` and the legacy `ipfs://ipfs/<cid>[/path]` form
 * - path gateways: `https://<host>/ipfs/<cid>[/path]`
 * - subdomain gateways: `https://<cid>.ipfs.<host>[/path]`
 *
 * Returns `null` for anything else, including a malformed CID.
 */
export function parseIpfsUri(uri: string): IpfsPath | null {
  const trimmed = uri.trim();
  let rest: string;

  if (trimmed.toLowerCase().startsWith("ipfs://")) {
    rest = trimmed.slice("ipfs://".length).replace(/^\/*ipfs\//i, "");
  } else {
    const pathMatch = PATH_GATEWAY.exec(trimmed);
    const subdomainMatch = pathMatch ? null : SUBDOMAIN_GATEWAY.exec(trimmed);
    if (pathMatch) rest = pathMatch[1];
    else if (subdomainMatch) rest = `${subdomainMatch[1]}${subdomainMatch[2]}`;
    else return null;
  }

  // Drop a query string or fragment; neither is part of the content path.
  rest = rest.replace(/[?#].*$/, "").replace(/^\/+/, "");
  const slash = rest.indexOf("/");
  const rawCid = slash === -1 ? rest : rest.slice(0, slash);
  const path = slash === -1 ? "" : rest.slice(slash + 1).replace(/\/+$/, "");

  // CIDv1 base32 is case-insensitive; gateways expect the lowercase form.
  const cid = CID_V0.test(rawCid) ? rawCid : rawCid.toLowerCase();
  if (!isValidCid(cid)) return null;

  return { cid, path };
}

/**
 * CID path from an `ipfs://` or gateway URL, or null when the value does not
 * reference IPFS content.
 */
export function ipfsContentPath(url: string): string | null {
  const trimmed = url.trim();
  const parsed = parseIpfsUri(trimmed);
  if (parsed) return parsed.path ? `${parsed.cid}/${parsed.path}` : parsed.cid;
  if (!trimmed.toLowerCase().startsWith("ipfs://")) return null;

  // Not a recognisable CID — pass the raw path through so a gateway can still
  // try it rather than failing outright.
  const path = trimmed.slice("ipfs://".length).replace(/^ipfs\//i, "");
  return path.length > 0 ? path : null;
}

/**
 * Every URL to try for an IPFS asset, in fallback order.
 *
 * An `ipfs://` URL maps onto each of {@link IPFS_GATEWAYS}. A gateway URL is
 * tried as given first, since a private gateway may need its own host or query
 * token, then falls back to the public gateways. Any other URL is the only
 * candidate.
 */
export function resolveIpfsUrls(url: string): string[] {
  const path = ipfsContentPath(url);
  if (path === null) return [url];
  const gatewayUrls = IPFS_GATEWAYS.map((gateway) => `${gateway}${path}`);

  const original = url.trim();
  if (original.toLowerCase().startsWith("ipfs://")) return gatewayUrls;
  return [original, ...gatewayUrls.filter((candidate) => candidate !== original)];
}

/**
 * Resolve an IPFS reference to a fetchable URL. `attempt` walks
 * {@link resolveIpfsUrls} after a load failure and is clamped to its range.
 * Non-IPFS URLs are returned as-is.
 */
export function resolveIpfsUrl(url: string, attempt = 0): string {
  const urls = resolveIpfsUrls(url);
  return urls[Math.min(Math.max(attempt, 0), urls.length - 1)];
}

export interface FetchIpfsOptions {
  /** Per-gateway timeout in ms. Defaults to {@link IPFS_REQUEST_TIMEOUT_MS}. */
  timeoutMs?: number;
  /** Aborts the whole fallback chain, e.g. when the component unmounts. */
  signal?: AbortSignal;
  /** Injected for tests; defaults to the global `fetch`. */
  fetchImpl?: typeof fetch;
}

/**
 * Fetch an IPFS asset, failing over to the next gateway on a network error,
 * a non-2xx response (429 rate limit, 504 gateway timeout, …) or a request
 * that exceeds `timeoutMs`. Each attempt gets its own AbortController so a
 * stalled gateway is cancelled instead of hanging forever. Non-IPFS URLs are
 * fetched once with the same timeout.
 */
export async function fetchIpfsResource(
  url: string,
  { timeoutMs = IPFS_REQUEST_TIMEOUT_MS, signal, fetchImpl }: FetchIpfsOptions = {},
): Promise<Response> {
  const doFetch = fetchImpl ?? fetch;
  let lastError: unknown = null;

  for (const candidate of resolveIpfsUrls(url)) {
    if (signal?.aborted) throw new DOMException("IPFS request aborted", "AbortError");

    const controller = new AbortController();
    const onAbort = () => controller.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await doFetch(candidate, { signal: controller.signal });
      if (response.ok) return response;
      lastError = new Error(`IPFS gateway responded with HTTP ${response.status}`);
    } catch (error) {
      if (signal?.aborted) throw error;
      lastError = controller.signal.aborted
        ? new Error(`IPFS gateway timed out after ${timeoutMs}ms`)
        : error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }

  throw lastError instanceof Error ? lastError : new Error("All IPFS gateways failed");
}

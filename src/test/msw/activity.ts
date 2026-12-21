/**
 * MSW fixtures for the activity timeline (#1292).
 *
 * sorokit-ui has no HTTP client of its own: components talk to whatever
 * `SorokitClient` the host app injects. To exercise a real async network
 * round-trip in tests (instead of an instantly-resolved `vi.fn()`), this
 * module provides a small fetch-backed `operation` client and the MSW
 * handlers that answer its requests. Tests swap responses per case with
 * `server.use(...)`.
 */
import { delay, http, HttpResponse } from "msw";

import type { Operation, TimelineGroup, TimelineParams } from "@/lib/client";

export const ACTIVITY_API = "https://horizon.msw.test";
export const TIMELINE_URL = `${ACTIVITY_API}/accounts/:address/activity`;
export const OPERATIONS_URL = `${ACTIVITY_API}/transactions/:hash/operations`;

interface TimelineBody {
  data: TimelineGroup[] | null;
  total: number;
  error?: string;
}

/** A `SorokitClient["operation"]` implementation that goes over `fetch`. */
export function createActivityClient() {
  return {
    operation: {
      async getTimeline({ address, page, limit, filters }: TimelineParams) {
        const url = new URL(`${ACTIVITY_API}/accounts/${address}/activity`);
        if (page !== undefined) url.searchParams.set("page", String(page));
        if (limit !== undefined) url.searchParams.set("limit", String(limit));
        for (const [key, value] of Object.entries(filters ?? {})) {
          if (value) url.searchParams.set(key, String(value));
        }
        const res = await fetch(url);
        const body = (await res.json()) as TimelineBody;
        if (!res.ok) {
          return { data: null, error: body.error ?? `HTTP ${res.status}`, total: 0 };
        }
        return { data: body.data, error: null, total: body.total };
      },
      async getOperations(txHash: string) {
        const res = await fetch(`${ACTIVITY_API}/transactions/${txHash}/operations`);
        const body = (await res.json()) as { data: Operation[] | null; error?: string };
        return res.ok
          ? { data: body.data, error: null }
          : { data: null, error: body.error ?? `HTTP ${res.status}` };
      },
    },
  };
}

/** Responds to the timeline request with the given groups. */
export function timelineHandler(
  data: TimelineGroup[],
  total: number,
  options?: { once?: boolean },
) {
  return http.get(
    TIMELINE_URL,
    async () => {
      // A real (if tiny) async gap, so tests must wait for the data rather
      // than racing a same-tick resolution.
      await delay(5);
      return HttpResponse.json({ data, total });
    },
    options,
  );
}

/** Responds to the timeline request with an HTTP error. */
export function timelineErrorHandler(
  error: string,
  options?: { once?: boolean; status?: number },
) {
  return http.get(
    TIMELINE_URL,
    async () => {
      await delay(5);
      return HttpResponse.json(
        { data: null, total: 0, error },
        { status: options?.status ?? 500 },
      );
    },
    { once: options?.once },
  );
}

/** Never responds, leaving the component in its loading state. */
export const timelinePendingHandler = http.get(TIMELINE_URL, async () => {
  await delay("infinite");
  return HttpResponse.json({ data: [], total: 0 });
});

export const activityHandlers = [
  timelineHandler([], 0),
  http.get(OPERATIONS_URL, () => HttpResponse.json({ data: [] })),
];

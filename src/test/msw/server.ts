import { setupServer } from "msw/node";

import { activityHandlers } from "./activity";

/**
 * Shared MSW server for component tests. Start it in a test file with
 * `server.listen({ onUnhandledRequest: "error" })` so any request without a
 * handler fails the test instead of reaching the real network.
 */
export const server = setupServer(...activityHandlers);

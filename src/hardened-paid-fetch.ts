import { wrapFetchWithPayment, type x402Client, type x402HTTPClient } from "@x402/fetch";
import { createSafeFetch, type SafeFetch } from "./safe-fetch.js";

/**
 * x402 `wrapFetchWithPayment` on top of {@link createSafeFetch} (no redirect follow,
 * HTTPS-only, payment headers pinned to the challenge host, 64 KiB body cap).
 */
export function createHardenedPaidFetch(
  client: x402Client | x402HTTPClient,
  baseFetch?: typeof fetch
) {
  return wrapHardenedPaidFetch(client, createSafeFetch(baseFetch));
}

/** Re-use one {@link createSafeFetch} instance for a 402 probe and the paid retry. */
export function wrapHardenedPaidFetch(
  client: x402Client | x402HTTPClient,
  safeFetch: SafeFetch
) {
  return wrapFetchWithPayment(safeFetch as typeof fetch, client);
}

export { createSafeFetch } from "./safe-fetch.js";
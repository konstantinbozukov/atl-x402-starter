/**
 * Hardened fetch for x402 paid buyers: no redirects, HTTPS-only (except localhost),
 * payment headers pinned to the challenge host, response bodies capped at 64 KiB.
 */

export const SAFE_FETCH_MAX_BODY_BYTES = 64 * 1024;

const PAYMENT_PROOF_HEADERS = ["payment-signature", "x-payment"] as const;

export class SafeFetchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SafeFetchError";
  }
}

export class SafeFetchRedirectError extends SafeFetchError {
  readonly status: number;
  readonly location: string | null;

  constructor(status: number, location: string | null) {
    super(
      location
        ? `Refusing HTTP redirect ${status} to ${location} (redirect: manual)`
        : `Refusing HTTP redirect ${status} (redirect: manual)`
    );
    this.name = "SafeFetchRedirectError";
    this.status = status;
    this.location = location;
  }
}

export class SafeFetchUrlError extends SafeFetchError {
  constructor(message: string) {
    super(message);
    this.name = "SafeFetchUrlError";
  }
}

export class SafeFetchBodyTooLargeError extends SafeFetchError {
  readonly maxBytes: number;

  constructor(maxBytes: number) {
    super(`Response body exceeds ${maxBytes} byte limit`);
    this.name = "SafeFetchBodyTooLargeError";
    this.maxBytes = maxBytes;
  }
}

export class SafeFetchPaymentHostError extends SafeFetchError {
  constructor(expected: string, actual: string) {
    super(
      `Refusing to send payment proof headers to host "${actual}" (challenge host: "${expected}")`
    );
    this.name = "SafeFetchPaymentHostError";
  }
}

export function assertAllowedRequestUrl(url: URL): void {
  if (url.protocol === "https:") {
    return;
  }
  if (url.protocol === "http:") {
    const host = url.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "::1") {
      return;
    }
  }
  throw new SafeFetchUrlError(
    `Refusing non-HTTPS URL: ${url.origin}${url.pathname} (only localhost may use http)`
  );
}

function requestUrl(input: RequestInfo | URL, init?: RequestInit): URL {
  if (input instanceof Request) {
    return new URL(input.url);
  }
  const base =
    typeof globalThis.location !== "undefined"
      ? globalThis.location.href
      : "http://localhost/";
  return new URL(input.toString(), init?.referrer ?? base);
}

function hasPaymentProofHeaders(headers: Headers): boolean {
  for (const name of PAYMENT_PROOF_HEADERS) {
    if (headers.has(name)) {
      return true;
    }
  }
  return false;
}

function stripPaymentProofHeaders(headers: Headers): void {
  for (const name of PAYMENT_PROOF_HEADERS) {
    headers.delete(name);
  }
}

export function createCappedBodyStream(
  source: ReadableStream<Uint8Array>,
  maxBytes: number
): ReadableStream<Uint8Array> {
  const reader = source.getReader();
  let total = 0;
  return new ReadableStream({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) {
        controller.close();
        return;
      }
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        controller.error(new SafeFetchBodyTooLargeError(maxBytes));
        return;
      }
      controller.enqueue(value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}

export function capResponseBody(
  response: Response,
  maxBytes: number = SAFE_FETCH_MAX_BODY_BYTES
): Response {
  if (!response.body) {
    return response;
  }
  const capped = createCappedBodyStream(response.body, maxBytes);
  return new Response(capped, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

export async function readResponseTextCapped(
  res: Response,
  maxBytes: number = SAFE_FETCH_MAX_BODY_BYTES
): Promise<string> {
  if (!res.body) {
    return "";
  }
  const reader = createCappedBodyStream(res.body, maxBytes).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.byteLength;
    chunks.push(value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

export type SafeFetch = typeof fetch;

/**
 * Returns a fetch that enforces buyer-side x402 safety rules.
 * Pass this into `wrapFetchWithPayment` (see `createHardenedPaidFetch`).
 */
export function createSafeFetch(
  baseFetch: typeof fetch = globalThis.fetch.bind(globalThis),
  maxBodyBytes: number = SAFE_FETCH_MAX_BODY_BYTES
): SafeFetch {
  let challengeHost: string | null = null;

  return async (
    input: RequestInfo | URL,
    init?: RequestInit
  ): Promise<Response> => {
    const request = new Request(input, init);
    const url = requestUrl(request);
    assertAllowedRequestUrl(url);

    const hasPayment = hasPaymentProofHeaders(request.headers);
    if (hasPayment) {
      if (challengeHost !== null && url.host !== challengeHost) {
        stripPaymentProofHeaders(request.headers);
        throw new SafeFetchPaymentHostError(challengeHost, url.host);
      }
      if (challengeHost === null) {
        challengeHost = url.host;
      }
    } else if (challengeHost === null) {
      challengeHost = url.host;
    }

    const response = await baseFetch(request, { redirect: "manual" });

    if (response.status >= 300 && response.status < 400) {
      throw new SafeFetchRedirectError(
        response.status,
        response.headers.get("location")
      );
    }

    return capResponseBody(response, maxBodyBytes);
  };
}
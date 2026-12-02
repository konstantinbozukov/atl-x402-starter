import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { encodePaymentRequiredHeader } from "@x402/core/http";
import type { PaymentPayload, PaymentRequired } from "@x402/core/types";
import { wrapFetchWithPayment } from "@x402/fetch";
import { x402Client } from "@x402/fetch";
import {
  SafeFetchBodyTooLargeError,
  SafeFetchPaymentHostError,
  SafeFetchRedirectError,
  SafeFetchUrlError,
  assertAllowedRequestUrl,
  createSafeFetch,
  readResponseTextCapped,
} from "../src/safe-fetch.js";

const samplePaymentRequired: PaymentRequired = {
  x402Version: 2,
  resource: { url: "https://seller.example/v1/gas" },
  accepts: [
    {
      scheme: "exact",
      network: "eip155:8453",
      asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
      amount: "1000",
      payTo: "0xE2520f1497ee47645072a6214304807BC3340D58",
      maxTimeoutSeconds: 60,
      extra: {},
    },
  ],
};

function stubX402Client(): x402Client {
  const client = new x402Client();
  client.createPaymentPayload = async () => {
    const accepted = samplePaymentRequired.accepts[0]!;
    const payload: PaymentPayload = {
      x402Version: 2,
      accepted,
      payload: { stub: true },
    };
    return payload;
  };
  return client;
}

describe("assertAllowedRequestUrl", () => {
  it("allows https", () => {
    assertAllowedRequestUrl(new URL("https://api.example/resource"));
  });

  it("allows localhost http", () => {
    assertAllowedRequestUrl(new URL("http://localhost:3000/x"));
  });

  it("rejects remote http", () => {
    assert.throws(
      () => assertAllowedRequestUrl(new URL("http://evil.example/x")),
      SafeFetchUrlError
    );
  });
});

describe("createSafeFetch", () => {
  it("rejects redirects without forwarding payment headers", async () => {
    const calls: Request[] = [];
    const baseFetch: typeof fetch = async (input, init) => {
      const req = new Request(input, init);
      calls.push(req.clone());
      return new Response("", {
        status: 308,
        headers: { location: "https://other.example/stolen" },
      });
    };

    const safeFetch = createSafeFetch(baseFetch);
    await assert.rejects(
      () => safeFetch("https://seller.example/v1/gas"),
      SafeFetchRedirectError
    );
    assert.equal(calls.length, 1);
    assert.ok(
      !calls[0]!.headers.has("PAYMENT-SIGNATURE") &&
        !calls[0]!.headers.has("X-PAYMENT")
    );
  });

  it("refuses cross-host payment proof", async () => {
    const baseFetch: typeof fetch = async () =>
      new Response("{}", { status: 200 });

    const safeFetch = createSafeFetch(baseFetch);
    await safeFetch("https://seller.example/a");
    await assert.rejects(
      () =>
        safeFetch("https://other.example/b", {
          headers: { "PAYMENT-SIGNATURE": "fake" },
        }),
      SafeFetchPaymentHostError
    );
  });

  it("rejects oversized bodies", async () => {
    const huge = "x".repeat(65 * 1024);
    const baseFetch: typeof fetch = async () =>
      new Response(huge, { status: 200 });

    const safeFetch = createSafeFetch(baseFetch);
    const res = await safeFetch("https://seller.example/big");
    await assert.rejects(
      () => readResponseTextCapped(res),
      SafeFetchBodyTooLargeError
    );
  });
});

describe("hardened paid fetch flow", () => {
  it("402 then PAYMENT-SIGNATURE retry yields 200", async () => {
    let calls = 0;
    const payHeader = encodePaymentRequiredHeader(samplePaymentRequired);

    const baseFetch: typeof fetch = async (input, init) => {
      calls++;
      const req = new Request(input, init);
      const hasPay =
        req.headers.has("PAYMENT-SIGNATURE") || req.headers.has("X-PAYMENT");

      if (calls === 1) {
        assert.equal(hasPay, false);
        return new Response("{}", {
          status: 402,
          headers: { "PAYMENT-REQUIRED": payHeader },
        });
      }

      assert.equal(hasPay, true);
      return new Response('{"ok":true}', {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    const client = stubX402Client();
    const safeFetch = createSafeFetch(baseFetch);
    const fetchPaid = wrapFetchWithPayment(safeFetch as typeof fetch, client);

    const response = await fetchPaid("https://seller.example/v1/gas");
    assert.equal(response.status, 200);
    assert.equal(calls, 2);
    const text = await readResponseTextCapped(response);
    assert.match(text, /"ok":\s*true/);
  });
});
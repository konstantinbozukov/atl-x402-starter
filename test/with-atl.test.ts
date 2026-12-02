import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ResponseBodyTooLargeError,
  createAtlClient,
  createMemoryLedger,
  withAtl,
} from "agent-trust-layer";

describe("withAtl response body cap", () => {
  it("rejects oversized response bodies", async () => {
    const huge = "x".repeat(65 * 1024);
    const fetchImpl = async () =>
      new Response(huge, {
        status: 402,
        headers: { "content-type": "text/plain" },
      });

    const client = createAtlClient({
      ledger: createMemoryLedger(),
    });

    await assert.rejects(
      () =>
        withAtl(fetchImpl, "https://seller.example/v1/gas", {
          client,
          agentId: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
          seller: "https://seller.example",
          sku: "/v1/gas",
          amountUsd: 0,
          payTo: "0x0000000000000000000000000000000000000000",
          settleAsync: false,
        }),
      ResponseBodyTooLargeError
    );
  });

  it("still parses small JSON bodies", async () => {
    const fetchImpl = async () =>
      new Response('{"ok":true}', {
        status: 402,
        headers: { "content-type": "application/json" },
      });

    const client = createAtlClient({
      ledger: createMemoryLedger(),
    });

    const { body, consult } = await withAtl(fetchImpl, "https://seller.example/x", {
      client,
      agentId: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      seller: "https://seller.example",
      sku: "/x",
      amountUsd: 0,
      payTo: "0x0000000000000000000000000000000000000000",
      settleAsync: false,
    });

    assert.deepEqual(body, { ok: true });
    assert.equal(consult?.verdict, "allow");
  });
});
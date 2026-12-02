import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { encodePaymentRequiredHeader } from "@x402/core/http";
import type { PaymentRequired } from "@x402/core/types";
import { amountUsdFrom402Response } from "../src/x402-challenge.js";

describe("amountUsdFrom402Response", () => {
  it("reads USDC atomic amount from PAYMENT-REQUIRED", () => {
    const pr: PaymentRequired = {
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
    const res = new Response("{}", {
      status: 402,
      headers: { "PAYMENT-REQUIRED": encodePaymentRequiredHeader(pr) },
    });
    assert.equal(amountUsdFrom402Response(res), 0.001);
  });
});
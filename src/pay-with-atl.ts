/**
 * Real x402 pay through withAtl against live Edge Signals /v1/gas.
 * Requires funded Base USDC wallet in X402_BUYER_PRIVATE_KEY.
 */
import "dotenv/config";
import { x402Client, x402HTTPClient } from "@x402/fetch";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { privateKeyToAccount } from "viem/accounts";
import { createAtlClient, createJsonlLedger, withAtl } from "agent-trust-layer";
import {
  createSafeFetch,
  wrapHardenedPaidFetch,
} from "./hardened-paid-fetch.js";
import {
  amountUsdFrom402Response,
  payToFrom402Response,
} from "./x402-challenge.js";

async function main() {
  const pk = process.env.X402_BUYER_PRIVATE_KEY?.trim();
  if (!pk?.startsWith("0x")) {
    throw new Error("Set X402_BUYER_PRIVATE_KEY in .env");
  }

  const account = privateKeyToAccount(pk as `0x${string}`);
  const seller = (
    process.env.SELLER_BASE ?? "https://signals.edge.report"
  ).replace(/\/$/, "");
  const sku = "/v1/gas";
  const url = `${seller}${sku}`;

  const x402 = new x402Client().register("eip155:*", new ExactEvmScheme(account));
  const safeFetch = createSafeFetch();

  const challengeProbe = await safeFetch(url);
  const amountUsd = amountUsdFrom402Response(challengeProbe);
  if (amountUsd === undefined) {
    throw new Error(
      `Expected HTTP 402 with PAYMENT-REQUIRED from ${url}, got HTTP ${challengeProbe.status}`
    );
  }
  const payTo =
    payToFrom402Response(challengeProbe) ??
    process.env.X402_PAY_TO?.trim();
  if (!payTo) {
    throw new Error(
      "No payTo in PAYMENT-REQUIRED and X402_PAY_TO is not set"
    );
  }

  const fetchPaid = wrapHardenedPaidFetch(x402, safeFetch);
  const atl = createAtlClient({
    ledger: createJsonlLedger("./atl-ledger.jsonl"),
  });

  const { response, body, consult, settlementPromise } = await withAtl(
    fetchPaid,
    url,
    {
      client: atl,
      agentId: account.address,
      seller,
      sku,
      amountUsd,
      payTo,
    }
  );

  console.log("consult:", consult);
  console.log(`HTTP ${response.status}`);
  console.log(JSON.stringify(body, null, 2).slice(0, 800));
  try {
    console.log(
      "PAYMENT-RESPONSE:",
      new x402HTTPClient(x402).getPaymentSettleResponse((n) =>
        response.headers.get(n)
      )
    );
  } catch {
    /* optional */
  }
  console.log("ATL settlement:", await settlementPromise);
  if (!response.ok) process.exit(1);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
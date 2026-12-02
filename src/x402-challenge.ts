import { decodePaymentRequiredHeader } from "@x402/core/http";
import type { PaymentRequired, PaymentRequirements } from "@x402/core/types";

/** USDC-style 6-decimal atomic `amount` → USD number for ledger / ATL headers. */
export function atomicUsdcAmountToUsd(amount: string): number {
  const atomic = BigInt(amount);
  return Number(atomic) / 1_000_000;
}

export function paymentRequiredFromResponse(
  res: Response
): PaymentRequired | null {
  const header =
    res.headers.get("PAYMENT-REQUIRED") ??
    res.headers.get("payment-required");
  if (!header) {
    return null;
  }
  return decodePaymentRequiredHeader(header);
}

export function primaryAccept(
  pr: PaymentRequired
): PaymentRequirements | undefined {
  return pr.accepts[0];
}

export function amountUsdFromPaymentRequired(
  pr: PaymentRequired
): number | undefined {
  const accept = primaryAccept(pr);
  if (!accept?.amount) {
    return undefined;
  }
  return atomicUsdcAmountToUsd(accept.amount);
}

export function payToFromPaymentRequired(
  pr: PaymentRequired
): string | undefined {
  return primaryAccept(pr)?.payTo;
}

export function amountUsdFrom402Response(res: Response): number | undefined {
  const pr = paymentRequiredFromResponse(res);
  return pr ? amountUsdFromPaymentRequired(pr) : undefined;
}

export function payToFrom402Response(res: Response): string | undefined {
  const pr = paymentRequiredFromResponse(res);
  return pr ? payToFromPaymentRequired(pr) : undefined;
}
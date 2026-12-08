import { BadRequestException } from '@nestjs/common';

/**
 * Database rules raise errors whose message starts with "LedgerFlow: " (see the migrations).
 * Returns that user-facing part, or undefined for any other error.
 */
export function ledgerflowRuleMessage(error: unknown): string | undefined {
  const text = error instanceof Error ? error.message : String(error);
  const match = /LedgerFlow: ([^\n"]+)/.exec(text);
  return match?.[1]?.trim();
}

/** A database rule violation becomes a 400 with its message; anything else is returned as is. */
export function ruleErrorToHttp(error: unknown): unknown {
  const rule = ledgerflowRuleMessage(error);
  if (!rule) return error;
  return new BadRequestException(rule.charAt(0).toUpperCase() + rule.slice(1));
}

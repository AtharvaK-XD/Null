import { z } from 'zod';

/** Master prompt §30 */
export const ERROR_CODES = [
  'CLI_NOT_FOUND',
  'CLI_AUTH_REQUIRED',
  'PROVIDER_NOT_HEADLESS',
  'RATE_LIMITED',
  'CONTEXT_OVERFLOW',
  'MAX_TURNS',
  'BUDGET_EXCEEDED',
  'TIMEOUT',
  'POLICY_DENIED',
  'APPROVAL_TIMEOUT',
  'CRASHED',
  'PARSE_ERROR',
  'WORKTREE_ERROR',
  'MERGE_CONFLICT',
  'CORE_CRASHED',
  'RELAY_UNAVAILABLE',
  'PAIRING_FAILED',
  'UNAUTHORIZED_DEVICE',
  'INVALID_COMMAND',
  'NOT_FOUND',
  'ALREADY_RESOLVED',
] as const;

export const ErrorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const NullErrorSchema = z.object({
  code: ErrorCodeSchema,
  message: z.string(),
  detail: z.string().optional(),
  retriable: z.boolean(),
  suggestedActions: z.array(z.string()).default([]),
});
export type NullErrorInfo = z.infer<typeof NullErrorSchema>;

const RETRIABLE: ReadonlySet<ErrorCode> = new Set([
  'RATE_LIMITED',
  'TIMEOUT',
  'CRASHED',
  'APPROVAL_TIMEOUT',
  'RELAY_UNAVAILABLE',
  'CORE_CRASHED',
  'MAX_TURNS',
  'BUDGET_EXCEEDED',
]);

export class NullError extends Error {
  readonly code: ErrorCode;
  readonly detail: string | undefined;
  readonly suggestedActions: string[];
  constructor(code: ErrorCode, message: string, opts: { detail?: string; suggestedActions?: string[] } = {}) {
    super(message);
    this.name = 'NullError';
    this.code = code;
    this.detail = opts.detail;
    this.suggestedActions = opts.suggestedActions ?? [];
  }
  toInfo(): NullErrorInfo {
    return {
      code: this.code,
      message: this.message,
      ...(this.detail !== undefined ? { detail: this.detail } : {}),
      retriable: RETRIABLE.has(this.code),
      suggestedActions: this.suggestedActions,
    };
  }
}

export const toErrorInfo = (e: unknown): NullErrorInfo => {
  if (e instanceof NullError) return e.toInfo();
  const msg = e instanceof Error ? e.message : String(e);
  return { code: 'CRASHED', message: msg, retriable: true, suggestedActions: [] };
};

/** Typed errors shared by the app and the CLI (spec section 9.1). */

export type AppErrorCode =
  | "file_type"
  | "file_too_large"
  | "image_decode"
  | "not_a_bill"
  | "unreadable"
  | "no_key"
  | "bad_key"
  | "no_credits"
  | "rate_limited"
  | "model_no_vision"
  | "model_error"
  | "bad_output"
  | "timeout"
  | "offline"
  | "bad_passcode"
  | "demo_quota"
  | "demo_disabled"
  | "aborted"
  // internal: trigger a fallback, never shown to users
  | "tools_unsupported"
  | "format_unsupported";

export type AppErrorAction =
  | "choose_file"
  | "retake"
  | "connect"
  | "retry"
  | "reenter_passcode"
  | "none";

const CATALOGUE: Record<AppErrorCode, { message: string; action: AppErrorAction }> = {
  file_type: { message: "This file type isn't supported. Use a PNG or JPG photo or screenshot.", action: "choose_file" },
  file_too_large: { message: "This image is over 15 MB. Try a screenshot or a smaller photo.", action: "choose_file" },
  image_decode: { message: "This image looks damaged and can't be opened.", action: "choose_file" },
  not_a_bill: { message: "This doesn't look like a K-Electric, LESCO or IESCO bill.", action: "choose_file" },
  unreadable: {
    message: "Most of this bill couldn't be read. Retake the photo flat, in good light, with the whole bill in frame.",
    action: "retake",
  },
  no_key: { message: "Connect an OpenRouter key to read bills.", action: "connect" },
  bad_key: { message: "That API key was rejected. Check it and try again.", action: "connect" },
  no_credits: { message: "This key has run out of credits.", action: "connect" },
  rate_limited: { message: "Too many requests right now. Try again in a moment.", action: "retry" },
  model_no_vision: { message: "The selected model can't read images. Choose a vision model.", action: "connect" },
  model_error: { message: "The AI service had a problem. Your bill is safe; try again.", action: "retry" },
  bad_output: { message: "The AI returned something we couldn't use. Try again.", action: "retry" },
  timeout: { message: "This is taking too long.", action: "retry" },
  offline: { message: "You're offline. Reconnect to continue.", action: "retry" },
  bad_passcode: { message: "That passcode isn't right.", action: "reenter_passcode" },
  demo_quota: { message: "You've used today's demo allowance. Add your own key to continue.", action: "connect" },
  demo_disabled: { message: "Demo access is turned off on this deployment. Use your own key.", action: "connect" },
  aborted: { message: "Cancelled.", action: "none" },
  tools_unsupported: { message: "The model doesn't support tools.", action: "none" },
  format_unsupported: { message: "The model doesn't support structured output.", action: "none" },
};

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly action: AppErrorAction;
  readonly retryAfter?: number;
  readonly status?: number;
  readonly detail?: string;

  constructor(
    code: AppErrorCode,
    opts: { message?: string; retryAfter?: number; status?: number; detail?: string } = {},
  ) {
    const c = CATALOGUE[code];
    super(opts.message ?? c.message);
    this.name = "AppError";
    this.code = code;
    this.action = c.action;
    this.retryAfter = opts.retryAfter;
    this.status = opts.status;
    this.detail = opts.detail;
  }

  toJSON() {
    return { code: this.code, message: this.message, action: this.action };
  }
}

export function isAppError(e: unknown): e is AppError {
  return e instanceof AppError || (typeof e === "object" && e !== null && (e as { name?: string }).name === "AppError");
}

export function toAppError(e: unknown): AppError {
  if (isAppError(e)) return e;
  if (e instanceof DOMException && e.name === "AbortError") return new AppError("aborted");
  if (e instanceof TypeError) return new AppError("offline", { detail: e.message });
  return new AppError("model_error", { detail: e instanceof Error ? e.message : String(e) });
}

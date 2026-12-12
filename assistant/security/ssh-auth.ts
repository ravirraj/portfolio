import crypto from "node:crypto";

const DISABLED_VALUES = new Set(["false", "0", "off", "disabled", "no"]);
const SSH_SESSION_ID_RE = /^[A-Za-z0-9_-]{16,128}$/;

export type AssistantRequestAuth =
  | { mode: "public" }
  | { mode: "ssh"; sshSessionKey: string }
  | { mode: "error"; status: 400 | 401 | 503; code: string; message: string };

/**
 * Separate emergency kill switch for SSH assistant integration (`SSH_ASSISTANT_ENABLED`).
 * Defaults to enabled when unset; disabled when set to false/0/off/disabled/no.
 */
export function isSshAssistantEnabled(): boolean {
  const raw = process.env.SSH_ASSISTANT_ENABLED?.trim().toLowerCase();
  if (!raw) return true;
  return !DISABLED_VALUES.has(raw);
}

/**
 * Returns configured high-entropy SSH Bearer tokens from `ASSISTANT_SSH_API_KEYS`
 * (comma-separated for zero-downtime key rotation).
 */
export function getConfiguredSshApiKeys(): string[] {
  const raw = process.env.ASSISTANT_SSH_API_KEYS;
  if (!raw) return [];
  return raw
    .split(",")
    .map((k) => k.trim())
    .filter((k) => k.length > 0);
}

/**
 * Constant-time Bearer token verification using fixed-length SHA-256 digests
 * so token length differences never short-circuit timing.
 */
export function verifySshBearerToken(
  token: string,
  configuredKeys: readonly string[],
): boolean {
  if (!token || configuredKeys.length === 0) return false;
  const candidateDigest = crypto.createHash("sha256").update(token).digest();
  let matched = false;
  for (const key of configuredKeys) {
    const keyDigest = crypto.createHash("sha256").update(key).digest();
    if (crypto.timingSafeEqual(candidateDigest, keyDigest)) {
      matched = true;
    }
  }
  return matched;
}

/**
 * Validates and HMAC-hashes an opaque SSH session ID so raw session IDs
 * are never persisted in Redis keys or logs.
 */
export function hashSshSessionId(
  rawSessionId: string,
  secret: string,
): string | null {
  const trimmed = rawSessionId.trim();
  if (!SSH_SESSION_ID_RE.test(trimmed)) {
    return null;
  }
  return crypto
    .createHmac("sha256", secret)
    .update(`ssh-session:${trimmed}`)
    .digest("hex")
    .slice(0, 16);
}

/**
 * Explicitly separates public website requests from authenticated SSH service requests.
 * Any request supplying `Authorization` or `X-Assistant-Client` is handled strictly as
 * an internal client request and NEVER falls back to public mode.
 */
export function authenticateAssistantRequest(
  request: Request,
  hmacSecret: string,
): AssistantRequestAuth {
  const authHeader = request.headers.get("authorization");
  const clientHeader = request.headers.get("x-assistant-client");

  if (!authHeader && !clientHeader) {
    return { mode: "public" };
  }

  if (clientHeader !== null && clientHeader.trim().toLowerCase() !== "ssh") {
    return {
      mode: "error",
      status: 400,
      code: "INVALID_CLIENT_HEADER",
      message: "Unsupported X-Assistant-Client value.",
    };
  }

  if (!isSshAssistantEnabled()) {
    return {
      mode: "error",
      status: 503,
      code: "SSH_ASSISTANT_DISABLED",
      message: "SSH assistant integration is temporarily disabled.",
    };
  }

  const configuredKeys = getConfiguredSshApiKeys();
  if (configuredKeys.length === 0) {
    return {
      mode: "error",
      status: 503,
      code: "SSH_AUTH_UNCONFIGURED",
      message: "SSH assistant authentication is not configured.",
    };
  }

  if (!authHeader) {
    return {
      mode: "error",
      status: 401,
      code: "MISSING_CREDENTIALS",
      message: "Missing Authorization Bearer credential.",
    };
  }

  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match || !verifySshBearerToken(match[1].trim(), configuredKeys)) {
    return {
      mode: "error",
      status: 401,
      code: "INVALID_CREDENTIALS",
      message: "Invalid SSH service credentials.",
    };
  }

  const rawSessionId = request.headers.get("x-ssh-session-id") ?? "";
  const sshSessionKey = hashSshSessionId(rawSessionId, hmacSecret);
  if (!sshSessionKey) {
    return {
      mode: "error",
      status: 400,
      code: "INVALID_SSH_SESSION_ID",
      message:
        "Missing or malformed X-SSH-Session-ID (expected 16-128 [A-Za-z0-9_-]).",
    };
  }

  return { mode: "ssh", sshSessionKey };
}

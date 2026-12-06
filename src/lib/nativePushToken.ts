// Rules for the push token a phone hands the app. Shared by the browser code
// that saves the device and the server code that prepares an iPhone token.

/** Apple device tokens arrive as plain hexadecimal (32 bytes today). */
export const APNS_TOKEN_PATTERN = /^[0-9a-fA-F]{64,200}$/;

/** How long to wait for the phone to answer a registration request. */
export const NATIVE_PUSH_TIMEOUT_MS = 20_000;

export function isApnsDeviceToken(value: unknown): value is string {
  return typeof value === "string" && APNS_TOKEN_PATTERN.test(value);
}

export type ApnsExchangeResult = { ok: true; token: string } | { ok: false; reason: string };

/**
 * Turns the token the phone reports into the one notifications are sent to.
 * Android already reports a Firebase token. An iPhone reports Apple's device
 * token, which the sender cannot use until the server exchanges it.
 */
export async function resolveNativePushToken(
  platform: string,
  value: string,
  exchange: (apnsToken: string) => Promise<ApnsExchangeResult>,
): Promise<string> {
  const token = value.trim();
  if (!token) throw new Error("The phone returned an empty push token");
  if (platform !== "ios" || !isApnsDeviceToken(token)) return token;
  const result = await exchange(token.toLowerCase());
  if (!result.ok) throw new Error(result.reason);
  if (!result.token) throw new Error("The push service returned no token for this iPhone");
  return result.token;
}

/** Devices are saved as "<platform>://<token>", which the sender routes to phones. */
export function nativePushEndpoint(platform: string, token: string): string {
  return `${platform}://${token}`;
}

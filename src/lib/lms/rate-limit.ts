import { isIP } from "node:net";

// Rules of the public registration limits (pure; the counters are in server/rate-limit.ts).

const MINUTE = 60_000;

export interface RateLimitRule {
  id: string;
  max: number;
  windowMs: number;
}

export const GUEST_REGISTRATION_LIMITS = {
  network: [
    { id: "guest-reg-net", max: 20, windowMs: 15 * MINUTE },
    { id: "guest-reg-net-day", max: 100, windowMs: 24 * 60 * MINUTE },
  ],
  email: [{ id: "guest-reg-email", max: 10, windowMs: 60 * MINUTE }],
} as const satisfies Record<string, readonly RateLimitRule[]>;

/** Expands an IPv6 address to its first four groups (the /64 one household or device normally holds). */
function ipv6Network(ip: string): string {
  const [head, tail] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const gap = ip.includes("::") ? Array<string>(Math.max(8 - left.length - right.length, 0)).fill("0") : [];
  return [...left, ...gap, ...right].slice(0, 4).map((g) => (parseInt(g, 16) || 0).toString(16)).join(":");
}

/**
 * The network a request comes from, or null when it cannot be trusted. On Vercel
 * these headers are always overwritten by the platform, so a visitor cannot choose
 * them; anywhere else they could be forged, so they are ignored.
 * IPv6 visitors can pick any address inside their /64, so that whole range is one network.
 */
export function clientNetwork(requestHeaders: Pick<Headers, "get">, onVercel = process.env.VERCEL === "1"): string | null {
  if (!onVercel) return null;
  const raw = requestHeaders.get("x-vercel-forwarded-for") ?? requestHeaders.get("x-forwarded-for") ?? "";
  const ip = raw.split(",")[0].trim().toLowerCase();
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)?.[1];
  if (mapped && isIP(mapped) === 4) return mapped;
  if (isIP(ip) === 4) return ip;
  return isIP(ip) === 6 ? `${ipv6Network(ip)}::/64` : null;
}

/** "about 5 minutes", "about 2 hours": rounded up, so trying again then always works. */
export function waitLabel(ms: number): string {
  const minutes = Math.max(Math.ceil(ms / MINUTE), 1);
  if (minutes < 60) return minutes === 1 ? "about a minute" : `about ${minutes} minutes`;
  const hours = Math.ceil(minutes / 60);
  return hours === 1 ? "about an hour" : `about ${hours} hours`;
}

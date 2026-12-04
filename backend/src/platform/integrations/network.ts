import { BlockList, isIP } from "node:net";

/** An IPv4-mapped IPv6 address (::ffff:1.2.3.4) as the IPv4 address it is. */
function plain(address: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  return mapped ? mapped[1]! : address;
}

/**
 * Parses an IP address or CIDR range ("203.0.113.7", "203.0.113.0/24",
 * "2001:db8::/32"). Undefined when it is neither.
 */
export function parseCidr(raw: string): { address: string; prefix: number; family: "ipv4" | "ipv6" } | undefined {
  const [address = "", bits, extra] = raw.trim().split("/");
  if (extra !== undefined) return undefined;
  const version = isIP(address);
  if (version === 0) return undefined;
  const max = version === 4 ? 32 : 128;
  const prefix = bits === undefined ? max : Number(bits);
  if (!/^\d{1,3}$/.test(bits ?? String(max)) || prefix < 0 || prefix > max) return undefined;
  return { address, prefix, family: version === 4 ? "ipv4" : "ipv6" };
}

/** Normalises an allow-list; throws on the first entry that is not an address or range. */
export function normalizeAllowList(entries: string[]): string[] {
  return entries.map((entry) => {
    const parsed = parseCidr(entry);
    if (!parsed) throw new Error(`"${entry}" is not an IP address or CIDR range.`);
    return `${parsed.address}/${parsed.prefix}`;
  });
}

/** Whether `address` falls in one of the ranges; an empty list allows every address. */
export function ipAllowed(address: string, allowList: string[]): boolean {
  if (allowList.length === 0) return true;
  const list = new BlockList();
  for (const entry of allowList) {
    const parsed = parseCidr(entry);
    if (parsed) list.addSubnet(parsed.address, parsed.prefix, parsed.family);
  }
  const ip = plain(address);
  const version = isIP(ip);
  if (version === 0) return false;
  return list.check(ip, version === 4 ? "ipv4" : "ipv6");
}

/**
 * Loopback, private, link-local (cloud metadata), carrier-grade NAT,
 * unique-local and unspecified addresses: never a webhook's destination,
 * or a customer could make the platform call its own internals.
 */
const PRIVATE = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  PRIVATE.addSubnet(address, prefix, "ipv4");
}
for (const [address, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  PRIVATE.addSubnet(address, prefix, "ipv6");
}

export function isPrivateAddress(address: string): boolean {
  const ip = plain(address);
  const version = isIP(ip);
  if (version === 0) return true;
  return PRIVATE.check(ip, version === 4 ? "ipv4" : "ipv6");
}

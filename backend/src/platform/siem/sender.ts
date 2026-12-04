import { createSocket, type Socket as UdpSocket } from "node:dgram";
import { connect as tcpConnect, type Socket } from "node:net";
import { connect as tlsConnect } from "node:tls";

import type { Logger } from "../../itop/client.js";
import { frame } from "./formats.js";
import type { SiemDestination } from "./siem.config.js";

export interface SenderStats {
  sent: number;
  dropped: number;
  queued: number;
  connected: boolean;
}

/** Puts formatted lines on the wire to one destination. Never throws at the caller, never blocks it. */
export interface LineSender {
  send(line: string): void;
  close(): Promise<void>;
  stats(): SenderStats;
}

/** UDP: one datagram per message, no delivery guarantee (the protocol's own). */
export class UdpSender implements LineSender {
  private readonly socket: UdpSocket;
  private sent = 0;
  private dropped = 0;

  constructor(
    private readonly dest: SiemDestination,
    private readonly log?: Logger,
  ) {
    this.socket = createSocket(dest.host.includes(":") ? "udp6" : "udp4");
    this.socket.on("error", (error) => this.log?.warn({ err: error, siem: dest.host }, "SIEM export: UDP error"));
    this.socket.unref();
  }

  send(line: string): void {
    this.socket.send(Buffer.from(line, "utf8"), this.dest.port, this.dest.host, (error) => {
      if (error) this.dropped++;
      else this.sent++;
    });
  }

  async close(): Promise<void> {
    await new Promise<void>((resolve) => this.socket.close(() => resolve()));
  }

  stats(): SenderStats {
    return { sent: this.sent, dropped: this.dropped, queued: 0, connected: true };
  }
}

const MIN_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 60_000;

/**
 * TCP or TLS: one connection, opened on the first event and reopened after
 * a failure (1 s, doubling to 60 s). Events wait in a bounded queue while it
 * is down; past `queueLimit` the oldest are dropped and counted.
 */
export class StreamSender implements LineSender {
  private socket?: Socket;
  private connecting = false;
  private writable = false;
  private queue: string[] = [];
  private sent = 0;
  private dropped = 0;
  private backoff = MIN_BACKOFF_MS;
  private retry?: NodeJS.Timeout;
  private closed = false;
  private reportedDown = false;

  constructor(
    private readonly dest: SiemDestination,
    private readonly queueLimit: number,
    private readonly log?: Logger,
    private readonly connector: (dest: SiemDestination) => Socket = defaultConnector,
  ) {}

  send(line: string): void {
    if (this.closed) return;
    this.queue.push(frame(line, this.dest.framing));
    while (this.queue.length > this.queueLimit) {
      this.queue.shift();
      this.dropped++;
    }
    if (this.writable) this.flush();
    else this.open();
  }

  private open(): void {
    if (this.socket || this.connecting || this.retry || this.closed) return;
    this.connecting = true;
    const socket = this.connector(this.dest);
    this.socket = socket;
    socket.setKeepAlive(true, 30_000);
    socket.unref();
    const ready = this.dest.transport === "tls" ? "secureConnect" : "connect";
    socket.once(ready, () => {
      this.connecting = false;
      this.writable = true;
      this.backoff = MIN_BACKOFF_MS;
      if (this.reportedDown) this.log?.info?.({ siem: this.dest.host }, "SIEM export: connected again");
      this.reportedDown = false;
      this.flush();
    });
    socket.on("drain", () => {
      this.writable = true;
      this.flush();
    });
    socket.on("error", (error) => {
      if (!this.reportedDown) {
        this.log?.warn({ err: error, siem: this.dest.host, port: this.dest.port }, "SIEM export: cannot reach the collector; events are queued");
        this.reportedDown = true;
      }
    });
    socket.on("close", () => this.down());
  }

  private flush(): void {
    const socket = this.socket;
    if (!socket) return;
    while (this.writable && this.queue.length > 0) {
      const chunk = this.queue.shift()!;
      this.sent++;
      if (!socket.write(chunk)) this.writable = false;
    }
  }

  private down(): void {
    this.socket?.removeAllListeners();
    this.socket = undefined;
    this.connecting = false;
    this.writable = false;
    if (this.closed) return;
    this.retry = setTimeout(() => {
      this.retry = undefined;
      if (this.queue.length > 0) this.open();
    }, this.backoff);
    this.retry.unref();
    this.backoff = Math.min(this.backoff * 2, MAX_BACKOFF_MS);
  }

  /** Writes what it can for up to `waitMs`, then closes. */
  async close(waitMs = 2_000): Promise<void> {
    this.closed = true;
    if (this.retry) clearTimeout(this.retry);
    const socket = this.socket;
    if (!socket) return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        socket.destroy();
        resolve();
      }, waitMs);
      socket.end(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  stats(): SenderStats {
    return { sent: this.sent, dropped: this.dropped, queued: this.queue.length, connected: this.writable };
  }
}

function defaultConnector(dest: SiemDestination): Socket {
  if (dest.transport === "tls") {
    return tlsConnect({
      host: dest.host,
      port: dest.port,
      servername: /^[\d.:]+$/.test(dest.host) ? undefined : dest.host,
      ...(dest.ca ? { ca: dest.ca } : {}),
      // Always verified: a SIEM collector with a self-signed certificate gets its CA in caFile.
      rejectUnauthorized: true,
      minVersion: "TLSv1.2",
    });
  }
  return tcpConnect({ host: dest.host, port: dest.port });
}

export function createSender(dest: SiemDestination, queueLimit: number, log?: Logger): LineSender {
  return dest.transport === "udp" ? new UdpSender(dest, log) : new StreamSender(dest, queueLimit, log);
}

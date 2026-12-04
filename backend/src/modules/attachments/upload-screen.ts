import { connect } from "node:net";

import { AppError } from "../../core/errors.js";
import { DEFAULT_UPLOAD_EXTENSIONS, type UploadPolicyConfig } from "../../config/security-env.js";
import type { AttachmentUpload } from "./attachments.types.js";

/**
 * What a scanner says about a file: clean, infected (with the signature's
 * name), or that it could not tell.
 */
export type ScanVerdict = { clean: true } | { clean: false; signature: string };

export interface MalwareScanner {
  scan(content: Buffer): Promise<ScanVerdict>;
}

/**
 * ClamAV's daemon over TCP, with the INSTREAM command: the file goes in
 * chunks, each prefixed by its length, then a zero-length chunk ends it.
 * clamd answers "stream: OK" or "stream: <signature> FOUND".
 * https://docs.clamav.net/manual/Usage/Scanning.html#clamd
 */
export class ClamdScanner implements MalwareScanner {
  constructor(private readonly options: { host: string; port: number; timeoutMs: number }) {}

  scan(content: Buffer): Promise<ScanVerdict> {
    return new Promise((resolve, reject) => {
      const socket = connect({ host: this.options.host, port: this.options.port });
      const chunks: Buffer[] = [];
      let settled = false;
      const finish = (error: Error | undefined, verdict?: ScanVerdict) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        if (error) reject(error);
        else resolve(verdict!);
      };
      socket.setTimeout(this.options.timeoutMs, () => finish(new Error("the malware scanner timed out")));
      socket.on("error", (error) => finish(error));
      socket.on("data", (data) => chunks.push(data));
      socket.on("end", () => {
        const answer = Buffer.concat(chunks).toString("utf8").replace(/\0/g, "").trim();
        const found = /^stream: (.+) FOUND$/m.exec(answer);
        if (found) return finish(undefined, { clean: false, signature: found[1]! });
        if (/^stream: OK$/m.test(answer)) return finish(undefined, { clean: true });
        finish(new Error(`the malware scanner answered "${answer.slice(0, 200)}"`));
      });
      socket.on("connect", () => {
        socket.write("zINSTREAM\0");
        const size = 64 * 1024;
        for (let offset = 0; offset < content.length; offset += size) {
          const part = content.subarray(offset, offset + size);
          const length = Buffer.alloc(4);
          length.writeUInt32BE(part.length);
          socket.write(length);
          socket.write(part);
        }
        socket.end(Buffer.alloc(4));
      });
    });
  }
}

/** Content that is a program whatever its name says: Windows PE, ELF, Mach-O, a script with #!. */
function executableMagic(content: Buffer): string | undefined {
  if (content.length >= 2 && content[0] === 0x4d && content[1] === 0x5a) return "a Windows program";
  if (content.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))) return "a Linux program";
  const mach = content.length >= 4 ? content.readUInt32BE(0) : 0;
  if ([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe].includes(mach)) return "a macOS program";
  if (content.subarray(0, 2).toString("latin1") === "#!") return "a script";
  return undefined;
}

export function extensionOf(filename: string): string {
  const dot = filename.lastIndexOf(".");
  return dot > 0 ? filename.slice(dot + 1).toLowerCase() : "";
}

/**
 * Every upload passes here before it is stored (SEC-13): its type must be
 * on the allow-list, its content must not be a program in disguise, and with
 * UPLOAD_SCAN=clamav ClamAV must call it clean. A scanner that cannot be
 * reached refuses the upload unless UPLOAD_SCAN_ON_ERROR=allow.
 */
export class UploadScreen {
  readonly policy: UploadPolicyConfig;
  private readonly scanner?: MalwareScanner;

  constructor(policy?: UploadPolicyConfig, scanner?: MalwareScanner) {
    this.policy = policy ?? {
      allowedExtensions: DEFAULT_UPLOAD_EXTENSIONS,
      scan: "off",
      clamav: { host: "clamav", port: 3310, timeoutMs: 30_000 },
      onScanError: "refuse",
    };
    this.scanner = scanner ?? (this.policy.scan === "clamav" ? new ClamdScanner(this.policy.clamav) : undefined);
  }

  async check(upload: AttachmentUpload, log?: { warn(obj: unknown, msg?: string): void; error(obj: unknown, msg?: string): void }): Promise<void> {
    const extension = extensionOf(upload.filename);
    if (!extension || !this.policy.allowedExtensions.includes(extension)) {
      throw new AppError(
        "unsupported_media_type",
        `Files of this type (${extension ? `.${extension}` : "no extension"}) cannot be attached. Allowed: ${this.policy.allowedExtensions.map((e) => `.${e}`).join(", ")}.`,
      );
    }
    const magic = executableMagic(upload.content);
    if (magic) {
      throw new AppError("unsupported_media_type", `This file is ${magic}, which cannot be attached.`);
    }
    if (!this.scanner) return;
    let verdict: ScanVerdict;
    try {
      verdict = await this.scanner.scan(upload.content);
    } catch (error) {
      log?.error({ err: error, event: "upload_scan_failed" }, "The malware scanner could not check an upload");
      if (this.policy.onScanError === "allow") return;
      throw new AppError("upstream_unavailable", "The file could not be checked for malware right now. Try again in a moment.");
    }
    if (!verdict.clean) {
      log?.warn({ event: "upload_malware_refused", signature: verdict.signature, bytes: upload.content.length }, "Upload refused: malware found");
      throw new AppError("bad_request", `This file was refused: the malware scanner found ${verdict.signature}.`, {
        details: { malware: verdict.signature },
      });
    }
  }
}

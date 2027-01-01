/**
 * Gzip envelope for full backups.
 *
 * The backup document itself is unchanged (formatVersion 1, same checksum).
 * Compression only wraps the exported JSON bytes in a standard gzip member so
 * the downloaded file is smaller and any gzip tool can open it.
 *
 * The plugin runtime (QuickJS) has no Node zlib and no CompressionStream, but
 * the host injects:
 *   - zlib.deflate(string | { _hex })  -> zlib-wrapped deflate (RFC 1950)
 *   - __go_raw_inflate(hex)            -> raw DEFLATE inflate (RFC 1951)
 *   - Buffer / __go_buffer_*          -> hex <-> utf8 / base64
 * A zlib stream is a 2-byte header + raw deflate + 4-byte Adler-32, so the raw
 * deflate payload can be re-framed as gzip (10-byte header + deflate + CRC32 +
 * ISIZE). Decompression uses the raw inflater and verifies CRC32 and size.
 */

/** Largest decompressed backup accepted on import (guards against zip bombs). */
export const GZIP_MAX_DECOMPRESSED_BYTES = 256 * 1024 * 1024;

export type GzipResult = { ok: true; bytes: Uint8Array } | { ok: false; error: string };
export type GunzipTextResult = { ok: true; text: string } | { ok: false; error: string };

type BufferLike = {
  _hex?: unknown;
  length?: unknown;
  toString?: (fmt?: string) => string;
};

type HostGlobals = {
  zlib?: { deflate?: (input: unknown) => unknown; inflate?: (input: unknown) => unknown };
  Buffer?: { from?: (data: unknown, encoding?: string) => BufferLike };
  __go_raw_inflate?: (dataHex: string) => string;
  __go_buffer_from?: (data: string, encoding: string) => string;
  __go_buffer_to_string?: (dataHex: string, encoding: string) => string;
  btoa?: (data: string) => string;
  atob?: (data: string) => string;
};

function host(): HostGlobals {
  return globalThis as unknown as HostGlobals;
}

const HEX = "0123456789abcdef";

function bytesToLatin1(bytes: Uint8Array): string {
  let out = "";
  const chunk = 0x2000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, i + chunk);
    let part = "";
    for (let j = 0; j < slice.length; j++) part += String.fromCharCode(slice[j]);
    out += part;
  }
  return out;
}

function latin1ToBytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xff;
  return out;
}

/**
 * Hex for the host bridge. Prefers the native latin1 -> hex conversion, which
 * is far faster than a per-byte JS loop on multi-megabyte backups.
 */
export function bytesToHex(bytes: Uint8Array): string {
  const from = host().__go_buffer_from;
  if (typeof from === "function") {
    try {
      const hex = from(bytesToLatin1(bytes), "latin1");
      if (isHex(hex) && hex.length === bytes.length * 2) return hex;
    } catch {
      /* fall back to the JS loop */
    }
  }
  const parts: string[] = new Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    parts[i] = HEX[b >> 4] + HEX[b & 15];
  }
  return parts.join("");
}

export function hexToBytes(hex: string): Uint8Array | null {
  if (typeof hex !== "string" || hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) return null;
  const toString = host().__go_buffer_to_string;
  if (typeof toString === "function") {
    try {
      const latin1 = toString(hex, "latin1");
      if (typeof latin1 === "string" && latin1.length === hex.length / 2) return latin1ToBytes(latin1);
    } catch {
      /* fall back to the JS loop */
    }
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

function isHex(value: unknown): value is string {
  return typeof value === "string" && value.length % 2 === 0 && /^[0-9a-fA-F]*$/.test(value);
}

function utf8Encode(text: string): Uint8Array {
  // The host TextEncoder builds hex and parses it byte by byte in JS.
  // Buffer's native UTF-8 -> latin1 path is several times faster on large backups.
  const B = host().Buffer;
  if (B && typeof B.from === "function") {
    try {
      const buf = B.from(text, "utf8");
      if (buf && typeof buf.toString === "function") {
        const latin1 = buf.toString("latin1");
        if (typeof latin1 === "string") return latin1ToBytes(latin1);
      }
    } catch {
      /* fall through */
    }
  }
  return new TextEncoder().encode(text);
}

function bufferFromUtf8(text: string): BufferLike | string {
  const B = host().Buffer;
  if (B && typeof B.from === "function") return B.from(text, "utf8");
  return text;
}

function hexOfBuffer(value: unknown): string | null {
  if (typeof value === "string") return isHex(value) ? value : null;
  if (value && typeof value === "object") {
    const buf = value as BufferLike;
    if (isHex(buf._hex)) return buf._hex;
  }
  return null;
}

/** True when the host exposes the native zlib compressor. */
export function hostGzipCompressAvailable(): boolean {
  const z = host().zlib;
  return !!z && typeof z.deflate === "function";
}

export function hostGzipDecompressAvailable(): boolean {
  return typeof host().__go_raw_inflate === "function";
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

const HEX_VALUE = (() => {
  const table = new Int16Array(128).fill(-1);
  for (let i = 0; i < 10; i++) table[48 + i] = i;
  for (let i = 0; i < 6; i++) {
    table[97 + i] = 10 + i;
    table[65 + i] = 10 + i;
  }
  return table;
})();

/** CRC32 over bytes represented as hex, without building a byte array. */
export function crc32Hex(hex: string): number {
  let c = 0xffffffff;
  for (let i = 0; i < hex.length; i += 2) {
    const hi = HEX_VALUE[hex.charCodeAt(i)];
    const lo = HEX_VALUE[hex.charCodeAt(i + 1)];
    const b = (hi << 4) | lo;
    c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function readU32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0
  );
}

function writeU32LE(out: Uint8Array, offset: number, value: number): void {
  out[offset] = value & 0xff;
  out[offset + 1] = (value >>> 8) & 0xff;
  out[offset + 2] = (value >>> 16) & 0xff;
  out[offset + 3] = (value >>> 24) & 0xff;
}

/** Wrap a raw DEFLATE payload as a single gzip member. */
export function wrapRawDeflateAsGzip(rawDeflate: Uint8Array, original: Uint8Array): Uint8Array {
  const out = new Uint8Array(10 + rawDeflate.length + 8);
  out[0] = 0x1f;
  out[1] = 0x8b;
  out[2] = 0x08; // CM = deflate
  out[3] = 0x00; // FLG
  // MTIME 0, XFL 0
  out[9] = 0xff; // OS unknown
  out.set(rawDeflate, 10);
  writeU32LE(out, 10 + rawDeflate.length, crc32(original));
  writeU32LE(out, 14 + rawDeflate.length, original.length >>> 0);
  return out;
}

/**
 * Compress UTF-8 text into gzip bytes with the host zlib.
 * Fails explicitly when the host compressor is missing or returns nothing.
 */
export function gzipText(text: string): GzipResult {
  const z = host().zlib;
  if (!z || typeof z.deflate !== "function") {
    return { ok: false, error: "宿主未提供压缩接口，无法生成压缩备份" };
  }
  let compressedHex: string | null = null;
  try {
    compressedHex = hexOfBuffer(z.deflate(bufferFromUtf8(text)));
  } catch {
    compressedHex = null;
  }
  const zlibBytes = compressedHex ? hexToBytes(compressedHex) : null;
  // zlib stream: 2-byte header + deflate data + 4-byte Adler-32.
  if (!zlibBytes || zlibBytes.length < 6) {
    return { ok: false, error: "备份压缩失败" };
  }
  const cmf = zlibBytes[0];
  const flg = zlibBytes[1];
  if ((cmf & 0x0f) !== 8 || (flg & 0x20) !== 0 || ((cmf << 8) | flg) % 31 !== 0) {
    return { ok: false, error: "备份压缩失败" };
  }
  const raw = zlibBytes.subarray(2, zlibBytes.length - 4);
  return { ok: true, bytes: wrapRawDeflateAsGzip(raw, utf8Encode(text)) };
}

export function isGzipBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

const GZIP_BAD = "压缩备份文件已损坏或不是有效的 gzip 文件，已拒绝导入";

type GzipMember = { deflate: Uint8Array; crc: number; isize: number };

/** Parse one gzip member, honouring optional header fields. */
function parseGzipMember(bytes: Uint8Array): GzipMember | null {
  if (bytes.length < 18) return null;
  if (!isGzipBytes(bytes)) return null;
  if (bytes[2] !== 8) return null;
  const flags = bytes[3];
  if (flags & 0xe0) return null; // reserved bits must be zero
  let pos = 10;
  if (flags & 0x04) {
    if (pos + 2 > bytes.length) return null;
    const xlen = bytes[pos] | (bytes[pos + 1] << 8);
    pos += 2 + xlen;
  }
  if (flags & 0x08) {
    while (pos < bytes.length && bytes[pos] !== 0) pos++;
    pos++;
  }
  if (flags & 0x10) {
    while (pos < bytes.length && bytes[pos] !== 0) pos++;
    pos++;
  }
  if (flags & 0x02) pos += 2;
  const end = bytes.length - 8;
  if (pos > end) return null;
  return {
    deflate: bytes.subarray(pos, end),
    crc: readU32LE(bytes, end),
    isize: readU32LE(bytes, end + 4),
  };
}

function rawInflateHex(deflate: Uint8Array): string | null {
  const fn = host().__go_raw_inflate;
  if (typeof fn !== "function") return null;
  try {
    const hex = fn(bytesToHex(deflate));
    if (!isHex(hex)) return null;
    return hex;
  } catch {
    return null;
  }
}

function decodeUtf8Hex(hex: string): string | null {
  const toString = host().__go_buffer_to_string;
  if (typeof toString === "function") {
    try {
      const text = toString(hex, "utf8");
      if (typeof text === "string") return text;
    } catch {
      /* fall through */
    }
  }
  const bytes = hexToBytes(hex);
  if (!bytes) return null;
  try {
    return new TextDecoder("utf-8").decode(bytes);
  } catch {
    return null;
  }
}

function decodeUtf8(bytes: Uint8Array, knownHex?: string): string | null {
  // Prefer native hex -> UTF-8. The host TextDecoder ignores the fatal flag,
  // and gzip CRC32 already rejects damaged payloads.
  const toString = host().__go_buffer_to_string;
  if (typeof toString === "function") {
    try {
      const text = toString(knownHex ?? bytesToHex(bytes), "utf8");
      if (typeof text === "string") return text;
    } catch {
      /* fall through */
    }
  }
  try {
    return new TextDecoder("utf-8").decode(bytes);
  } catch {
    return null;
  }
}

/** Decompress gzip bytes and decode the result as UTF-8 text. */
export function gunzipToText(bytes: Uint8Array): GunzipTextResult {
  if (!hostGzipDecompressAvailable()) {
    return { ok: false, error: "宿主未提供解压接口，无法读取压缩备份" };
  }
  const member = parseGzipMember(bytes);
  if (!member) return { ok: false, error: GZIP_BAD };
  if (member.isize > GZIP_MAX_DECOMPRESSED_BYTES) {
    return { ok: false, error: "压缩备份解压后过大，已拒绝导入" };
  }
  const outHex = rawInflateHex(member.deflate);
  if (outHex == null) return { ok: false, error: GZIP_BAD };
  const outLength = outHex.length / 2;
  if (outLength > GZIP_MAX_DECOMPRESSED_BYTES) {
    return { ok: false, error: "压缩备份解压后过大，已拒绝导入" };
  }
  if ((outLength >>> 0) !== member.isize || crc32Hex(outHex) !== member.crc) {
    return { ok: false, error: GZIP_BAD };
  }
  const text = decodeUtf8Hex(outHex);
  if (text == null) return { ok: false, error: GZIP_BAD };
  return { ok: true, text };
}

export function bytesToBase64(bytes: Uint8Array): string {
  const B = host().Buffer;
  if (B && typeof B.from === "function") {
    const buf = B.from(bytes);
    if (buf && typeof buf.toString === "function") {
      const encoded = buf.toString("base64");
      if (typeof encoded === "string" && encoded.length > 0) return encoded;
    }
  }
  let binary = "";
  const chunk = 0x2000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, i + chunk);
    let part = "";
    for (let j = 0; j < slice.length; j++) part += String.fromCharCode(slice[j]);
    binary += part;
  }
  const btoaFn = host().btoa;
  if (typeof btoaFn !== "function") throw new Error("base64 编码不可用");
  return btoaFn(binary);
}

/** Strict standard base64 decode. Returns null for malformed input. */
export function base64ToBytes(input: string): Uint8Array | null {
  const text = String(input ?? "").replace(/\s+/g, "");
  if (!text || text.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) return null;
  const B = host().Buffer;
  if (B && typeof B.from === "function") {
    try {
      const buf = B.from(text, "base64");
      const hex = hexOfBuffer(buf);
      if (hex != null) {
        const bytes = hexToBytes(hex);
        // Round-trip guards against permissive decoders accepting bad input.
        if (bytes && bytesToBase64(bytes) === text) return bytes;
        return null;
      }
    } catch {
      /* fall through to atob */
    }
  }
  const atobFn = host().atob;
  if (typeof atobFn !== "function") return null;
  try {
    const binary = atobFn(text);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i) & 0xff;
    return out;
  } catch {
    return null;
  }
}

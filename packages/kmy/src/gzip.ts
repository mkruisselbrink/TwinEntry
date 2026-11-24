// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Zero-dependency gzip compression and decompression using standard Web Streams
 * (`CompressionStream` / `DecompressionStream`), available natively in modern browsers
 * and Node.js 22+.
 */

interface ByteTransformStreamLike {
  readonly readable: {
    getReader(): {
      read(): Promise<{ readonly done: boolean; readonly value?: Uint8Array }>;
    };
  };
  readonly writable: {
    getWriter(): {
      write(chunk: Uint8Array): Promise<void>;
      close(): Promise<void>;
    };
  };
}

type StreamConstructorLike = new (format: 'gzip') => ByteTransformStreamLike;

export function isGzipBytes(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

async function runByteStreamTransform(
  input: Uint8Array,
  stream: ByteTransformStreamLike
): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();

  const writePromise = (async () => {
    await writer.write(input);
    await writer.close();
  })();

  const chunks: Uint8Array[] = [];
  let totalLength = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) {
      chunks.push(value);
      totalLength += value.byteLength;
    }
  }

  await writePromise;

  const out = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function gunzipBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const DecompressionCtor = (
    globalThis as unknown as { DecompressionStream?: StreamConstructorLike }
  ).DecompressionStream;
  if (!DecompressionCtor) {
    throw new Error('DecompressionStream("gzip") is unavailable in this runtime');
  }
  return runByteStreamTransform(bytes, new DecompressionCtor('gzip'));
}

export async function gzipBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const CompressionCtor = (
    globalThis as unknown as { CompressionStream?: StreamConstructorLike }
  ).CompressionStream;
  if (!CompressionCtor) {
    throw new Error('CompressionStream("gzip") is unavailable in this runtime');
  }
  return runByteStreamTransform(bytes, new CompressionCtor('gzip'));
}

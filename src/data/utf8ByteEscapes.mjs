const BYTE_ESCAPE_RUN = /(?:<[0-9a-f]{2}>)+/gi;

export function decodeUtf8ByteEscapes(value) {
  return value.replace(BYTE_ESCAPE_RUN, (escaped) => {
    const bytes = [...escaped.matchAll(/<([0-9a-f]{2})>/gi)].map(([, byte]) => Number.parseInt(byte, 16));
    if (!bytes.some((byte) => byte >= 0x80)) return escaped;

    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bytes));
    } catch {
      return escaped;
    }
  });
}

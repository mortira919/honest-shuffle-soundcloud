/**
 * Minimal ID3v2.3 writer (text frames + optional cover).
 * Prepends a tag to raw MP3 bytes for Quick Download metadata.
 */
(function (global) {
  function encodeUtf16BE(str) {
    // encoding byte 1 = UTF-16 with BOM FE FF
    const bom = [0xfe, 0xff];
    const chars = [];
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      chars.push((c >> 8) & 0xff, c & 0xff);
    }
    return new Uint8Array([1, ...bom, ...chars]);
  }

  function textFrame(id, text) {
    const idBytes = [...id].map((c) => c.charCodeAt(0));
    const payload = encodeUtf16BE(String(text || "").slice(0, 200));
    const size = payload.length;
    const header = new Uint8Array([
      ...idBytes,
      (size >> 24) & 0xff,
      (size >> 16) & 0xff,
      (size >> 8) & 0xff,
      size & 0xff,
      0,
      0, // flags
    ]);
    const out = new Uint8Array(header.length + payload.length);
    out.set(header, 0);
    out.set(payload, header.length);
    return out;
  }

  function apicFrame(jpegBytes, mime = "image/jpeg") {
    // encoding | mime\0 | picture type | desc\0 | data
    const mimeBytes = [...mime].map((c) => c.charCodeAt(0));
    const parts = [
      0, // ISO-8859-1
      ...mimeBytes,
      0,
      3, // cover (front)
      0, // empty description
      ...jpegBytes,
    ];
    const payload = new Uint8Array(parts);
    const size = payload.length;
    const idBytes = [0x41, 0x50, 0x49, 0x43]; // APIC
    const header = new Uint8Array([
      ...idBytes,
      (size >> 24) & 0xff,
      (size >> 16) & 0xff,
      (size >> 8) & 0xff,
      size & 0xff,
      0,
      0,
    ]);
    const out = new Uint8Array(header.length + payload.length);
    out.set(header, 0);
    out.set(payload, header.length);
    return out;
  }

  function buildTag(frames) {
    let total = 0;
    for (const f of frames) total += f.length;
    // header 10 + frames; size is synchsafe in v2.4 but v2.3 uses plain size
    const size = total;
    const header = new Uint8Array([
      0x49,
      0x44,
      0x33, // ID3
      3,
      0, // v2.3.0
      0, // flags
      (size >> 24) & 0xff,
      (size >> 16) & 0xff,
      (size >> 8) & 0xff,
      size & 0xff,
    ]);
    const out = new Uint8Array(10 + total);
    out.set(header, 0);
    let off = 10;
    for (const f of frames) {
      out.set(f, off);
      off += f.length;
    }
    return out;
  }

  async function tagMp3Buffer(arrayBuffer, meta = {}) {
    const frames = [
      textFrame("TIT2", meta.title || "Unknown"),
      textFrame("TPE1", meta.artist || "Unknown"),
    ];
    if (meta.album) frames.push(textFrame("TALB", meta.album));

    if (meta.artworkUrl) {
      try {
        const res = await fetch(meta.artworkUrl);
        if (res.ok) {
          const img = new Uint8Array(await res.arrayBuffer());
          const mime = (res.headers.get("content-type") || "image/jpeg").split(
            ";"
          )[0];
          if (img.byteLength && img.byteLength < 2_000_000) {
            frames.push(apicFrame(img, mime.includes("png") ? "image/png" : "image/jpeg"));
          }
        }
      } catch {
        /* artwork optional */
      }
    }

    const tag = buildTag(frames);
    const body = new Uint8Array(arrayBuffer);
    // strip existing ID3 if present
    let start = 0;
    if (
      body.length > 10 &&
      body[0] === 0x49 &&
      body[1] === 0x44 &&
      body[2] === 0x33
    ) {
      const sz =
        ((body[6] & 0x7f) << 21) |
        ((body[7] & 0x7f) << 14) |
        ((body[8] & 0x7f) << 7) |
        (body[9] & 0x7f);
      start = 10 + sz;
    }
    const audio = body.subarray(start);
    const out = new Uint8Array(tag.length + audio.length);
    out.set(tag, 0);
    out.set(audio, tag.length);
    return out;
  }

  global.HSId3 = { tagMp3Buffer };
})(typeof window !== "undefined" ? window : globalThis);

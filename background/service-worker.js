/**
 * Background service worker — downloads with extension privileges.
 */

/** Minimal ID3v2.3 (title/artist) for downloaded blobs */
function encodeUtf16BE(str) {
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
    0,
  ]);
  const out = new Uint8Array(header.length + payload.length);
  out.set(header, 0);
  out.set(payload, header.length);
  return out;
}

function buildId3(meta = {}) {
  const frames = [
    textFrame("TIT2", meta.title || "Unknown"),
    textFrame("TPE1", meta.artist || "Unknown"),
  ];
  let total = 0;
  for (const f of frames) total += f.length;
  const size = total;
  const header = new Uint8Array([
    0x49, 0x44, 0x33, 3, 0, 0,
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

function concatTag(mp3Buf, meta) {
  try {
    const body = new Uint8Array(mp3Buf);
    let start = 0;
    if (body.length > 10 && body[0] === 0x49 && body[1] === 0x44 && body[2] === 0x33) {
      const sz =
        ((body[6] & 0x7f) << 21) |
        ((body[7] & 0x7f) << 14) |
        ((body[8] & 0x7f) << 7) |
        (body[9] & 0x7f);
      start = 10 + sz;
    }
    const tag = buildId3(meta);
    const audio = body.subarray(start);
    const out = new Uint8Array(tag.length + audio.length);
    out.set(tag, 0);
    out.set(audio, tag.length);
    return out;
  } catch {
    return new Uint8Array(mp3Buf);
  }
}

async function downloadViaFetch(url, filename, meta) {
  const res = await fetch(url, { credentials: "omit", redirect: "follow" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  let buf = await res.arrayBuffer();
  if (meta && (meta.title || meta.artist)) {
    buf = concatTag(buf, meta).buffer;
  }
  const blob = new Blob([buf], { type: "audio/mpeg" });
  const blobUrl = URL.createObjectURL(blob);
  try {
    const id = await chrome.downloads.download({
      url: blobUrl,
      filename: `HonestShuffle/${filename}`,
      saveAs: false,
      conflictAction: "uniquify",
    });
    setTimeout(() => URL.revokeObjectURL(blobUrl), 120_000);
    return { ok: true, id, mode: "blob" };
  } catch (e) {
    URL.revokeObjectURL(blobUrl);
    throw e;
  }
}

async function downloadDirect(url, filename) {
  const id = await chrome.downloads.download({
    url,
    filename: `HonestShuffle/${filename}`,
    saveAs: false,
    conflictAction: "uniquify",
  });
  return { ok: true, id, mode: "direct" };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "HS_DOWNLOAD" || msg?.type === "HS_DOWNLOAD_STREAM") {
    const filename = (msg.filename || "track.mp3").replace(/[/\\]/g, "-");
    const url = msg.url;
    if (!url) {
      sendResponse({ ok: false, error: "Нет URL" });
      return false;
    }

    (async () => {
      try {
        // Prefer fetch+blob so we control filename/ID3; fallback direct URL
        try {
          const r = await downloadViaFetch(url, filename, msg.meta);
          sendResponse(r);
        } catch (e1) {
          console.warn("[HS] fetch dl failed", e1);
          const r = await downloadDirect(url, filename);
          sendResponse(r);
        }
      } catch (e) {
        sendResponse({ ok: false, error: String(e.message || e) });
      }
    })();
    return true;
  }
});

async function sendToActiveScTab(message) {
  const tabs = await chrome.tabs.query({
    active: true,
    currentWindow: true,
    url: ["https://soundcloud.com/*", "https://m.soundcloud.com/*"],
  });
  const tab = tabs[0];
  if (!tab?.id) return { ok: false, error: "Откройте вкладку SoundCloud" };
  return chrome.tabs.sendMessage(tab.id, message);
}

chrome.commands.onCommand.addListener(async (command) => {
  if (command === "honest-shuffle") {
    await sendToActiveScTab({ type: "HS_CMD_SHUFFLE" });
  } else if (command === "download-current") {
    await sendToActiveScTab({ type: "HS_CMD_DOWNLOAD" });
  } else if (command === "copy-link") {
    await sendToActiveScTab({ type: "HS_CMD_COPY_LINK" });
  }
});

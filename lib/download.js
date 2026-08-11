/**
 * Downloads via background SW (host_permissions) — content-script fetch often CORS-blocked.
 */
(function (global) {
  function safeFilename(name) {
    return String(name || "track")
      .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120) || "track";
  }

  function trackFilename(track) {
    return `${safeFilename(track.user?.username || "artist")} - ${safeFilename(track.title)}.mp3`;
  }

  function sendDownload(payload) {
    return new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage({ type: "HS_DOWNLOAD_STREAM", ...payload }, (res) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
            return;
          }
          if (!res?.ok) {
            reject(new Error(res?.error || "Скачивание не удалось"));
            return;
          }
          resolve(res);
        });
      } catch (e) {
        reject(e);
      }
    });
  }

  async function resolveTrackForDownload(track) {
    if (!track) return null;
    // Ensure we have progressive/media info
    if (track.id && !track.progressive_url) {
      try {
        const full = await global.HSApi.getTrack(track.id);
        if (full) return full;
      } catch {
        /* keep original */
      }
    }
    return track;
  }

  async function downloadTrack(track) {
    if (!track) throw new Error("Нет трека");
    track = await resolveTrackForDownload(track);
    const filename = trackFilename(track);

    // 1) Official free download when artist enabled it
    if (track.downloadable) {
      try {
        const clientId = await global.HSApi.ensureClientId();
        const url = `https://api-v2.soundcloud.com/tracks/${track.id}/download?client_id=${clientId}`;
        const res = await sendDownload({
          url,
          filename,
          meta: {
            title: track.title,
            artist: track.user?.username,
            artworkUrl: track.artwork_url,
          },
        });
        return { ok: true, mode: "official", ...res };
      } catch {
        /* fall through */
      }
    }

    // 2) Playable stream URL → SW download
    const streamUrl = await global.HSApi.getPlayableStream(track);
    if (!streamUrl) {
      throw new Error(
        "Нет MP3-потока (Go+/HLS). Открой трек на SC или используй «Для yt-dlp»."
      );
    }

    const res = await sendDownload({
      url: streamUrl,
      filename,
      meta: {
        title: track.title,
        artist: track.user?.username,
        artworkUrl: track.artwork_url,
      },
    });
    return { ok: true, mode: "stream", ...res };
  }

  async function downloadCurrentFromPlayer() {
    const track =
      global.HSPlayer?.getCurrentTrack?.() ||
      global.HSQueue?.getState?.()?.current;

    if (track?.id || track?.permalink_url) {
      return downloadTrack(track);
    }

    const link =
      document.querySelector(".playbackSoundBadge__titleLink") ||
      document.querySelector(".playControls__soundBadge a[href]");
    if (link?.href) {
      const resolved = await global.HSApi.apiGet("/resolve", {
        url: link.href.split("?")[0],
      });
      if (resolved?.id) {
        const t = await global.HSApi.getTrack(resolved.id);
        return downloadTrack(t);
      }
    }
    throw new Error("Сейчас ничего не играет — сначала включи трек");
  }

  global.HSDownload = {
    downloadTrack,
    downloadCurrentFromPlayer,
    safeFilename,
    trackFilename,
  };
})(typeof window !== "undefined" ? window : globalThis);

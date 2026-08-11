(function (global) {
  function toTxt(tracks) {
    return tracks
      .map(
        (t, i) =>
          `${i + 1}. ${t.user?.username || "unknown"} — ${t.title}\n${t.permalink_url}`
      )
      .join("\n\n");
  }

  function toJson(tracks) {
    return JSON.stringify(
      tracks.map((t) => ({
        id: t.id,
        title: t.title,
        artist: t.user?.username,
        url: t.permalink_url,
        duration_ms: t.duration,
        genre: t.genre,
        likes: t.likes_count,
        plays: t.playback_count,
        liked_at: t.liked_at,
      })),
      null,
      2
    );
  }

  function toYtDlp(tracks) {
    const urls = tracks.map((t) => t.permalink_url).filter(Boolean);
    const list = urls.join("\n");
    // One-shot command + URL list header
    return [
      "# Honest Shuffle — yt-dlp batch",
      "# Save this file as likes.txt then run:",
      "# yt-dlp -a likes.txt -x --audio-format mp3 --embed-thumbnail --add-metadata",
      "",
      ...urls,
      "",
      "# Or single command (may hit arg limits on huge lists):",
      `yt-dlp ${urls
        .slice(0, 30)
        .map((u) => `"${u}"`)
        .join(" ")} -x --audio-format mp3 --embed-thumbnail --add-metadata`,
    ].join("\n");
  }

  function tuneMyMusicHint(tracks) {
    // TuneMyMusic accepts paste of URLs / titles
    const lines = tracks
      .map((t) => `${t.user?.username || ""} - ${t.title}`)
      .join("\n");
    return {
      url: "https://www.tunemymusic.com/transfer",
      payload: lines,
      note: "Скопируйте список и вставьте в TuneMyMusic (Source → Free Text / Text File).",
    };
  }

  function downloadBlob(filename, text, mime = "text/plain") {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      return true;
    }
  }

  function spotifySearchUrl(track) {
    const q = encodeURIComponent(
      `${track.user?.username || ""} ${track.title}`.trim()
    );
    return `https://open.spotify.com/search/${q}`;
  }

  function youtubeSearchUrl(track) {
    const q = encodeURIComponent(
      `${track.user?.username || ""} ${track.title}`.trim()
    );
    return `https://www.youtube.com/results?search_query=${q}`;
  }

  global.HSExport = {
    toTxt,
    toJson,
    toYtDlp,
    tuneMyMusicHint,
    downloadBlob,
    copyText,
    spotifySearchUrl,
    youtubeSearchUrl,
  };
})(typeof window !== "undefined" ? window : globalThis);

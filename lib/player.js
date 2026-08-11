/**
 * Real playback engine.
 * Default path: plain HTML5 Audio (no WebAudio) — reliable sound.
 * EQ graph only hooks when user enables EQ/normalizer.
 */
(function (global) {
  let audio = null;
  let mode = "none";
  let unlocked = false;
  let durationTimer = 0;
  let progressTimer = 0;
  let currentTrack = null;
  let audioGen = 0;

  function wireAudio(a) {
    a.preload = "auto";
    a.volume = 1;
    a.muted = false;
    a.addEventListener("ended", () => {
      if (a !== audio) return;
      global.HSQueue?.__onTrackEnded?.();
    });
    a.addEventListener("error", () => {
      const err = a.error;
      console.warn("[HS] audio error", err?.code, err?.message);
      global.HSPanel?.setStatus?.(
        `Ошибка аудио ${err?.code || ""} — пробую другой способ…`
      );
    });
    a.addEventListener("timeupdate", () => {
      if (a !== audio) return;
      if (!a.duration || !isFinite(a.duration)) return;
      global.HSQueue?.__onProgress?.(a.currentTime / a.duration);
    });
  }

  function getAudio() {
    if (!audio) {
      audio = new Audio();
      wireAudio(audio);
    }
    return audio;
  }

  /** If WebAudio left element in broken state, create a fresh <audio>. */
  function resetAudioElement() {
    try {
      if (audio) {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
      }
    } catch {
      /* */
    }
    audio = new Audio();
    wireAudio(audio);
    audioGen += 1;
    return audio;
  }

  /** Fresh <audio> without MediaElementSource — restores speakers after EQ. */
  function remountAudio({ src, currentTime, play, crossOrigin } = {}) {
    try {
      if (audio) {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
      }
    } catch {
      /* */
    }
    audio = new Audio();
    wireAudio(audio);
    if (crossOrigin) audio.crossOrigin = crossOrigin;
    else audio.removeAttribute("crossorigin");

    if (src && !String(src).startsWith("data:")) {
      // strip our cors cache buster
      const clean = String(src)
        .replace(/([?&])hs_cors=1&?/g, "$1")
        .replace(/[?&]$/, "");
      audio.src = clean;
      audio.load();
      const seek = () => {
        if (currentTime > 0) {
          try {
            audio.currentTime = currentTime;
          } catch {
            /* */
          }
        }
        if (play) audio.play().catch(() => {});
      };
      audio.addEventListener("loadeddata", seek, { once: true });
      // fallback seek
      setTimeout(seek, 400);
    }
    audioGen += 1;
    return audio;
  }

  async function unlock() {
    if (unlocked) return;
    try {
      const a = getAudio();
      a.src =
        "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABAAZGF0YQAAAAA=";
      await a.play().catch(() => {});
      a.pause();
      a.removeAttribute("src");
      a.load();
    } catch {
      /* */
    }
    unlocked = true;
  }

  function ensureBar() {
    let host = document.getElementById("hs-widget-host");
    if (!host) {
      host = document.createElement("div");
      host.id = "hs-widget-host";
      host.className = "hs-widget-host";
      host.innerHTML = `
        <div class="hs-widget-bar">
          <span class="hs-widget-label">Плеер</span>
          <button type="button" class="hs-player-btn" id="hs-player-prev" title="Предыдущий">⏮</button>
          <button type="button" class="hs-player-btn" id="hs-player-toggle" title="Пауза / Play">⏸</button>
          <button type="button" class="hs-player-btn" id="hs-player-next" title="Следующий">⏭</button>
          <button type="button" class="hs-player-btn hs-player-btn-wide" id="hs-player-related" title="Похожие">Похожие</button>
          <button type="button" class="hs-player-btn hs-player-btn-wide" id="hs-player-radio" title="Радио">Радио</button>
          <button type="button" class="hs-player-btn hs-player-btn-wide" id="hs-player-dl" title="Скачать">⬇</button>
          <button type="button" class="hs-player-btn hs-player-btn-wide" id="hs-player-save" title="В мой список">★</button>
          <span class="hs-widget-now" id="hs-widget-now">—</span>
        </div>
        <div id="hs-widget-frame-wrap"></div>
      `;
      document.documentElement.appendChild(host);

      host.querySelector("#hs-player-next")?.addEventListener("click", () => {
        global.HSQueue?.playNext?.();
      });
      host.querySelector("#hs-player-prev")?.addEventListener("click", () => {
        const st = global.HSQueue?.getState?.();
        if (st && st.index > 0) global.HSQueue.playAt(st.index - 1);
      });
      host.querySelector("#hs-player-toggle")?.addEventListener("click", () => {
        const a = getAudio();
        if (mode === "html5") {
          if (a.paused) a.play().catch(() => {});
          else a.pause();
        } else if (mode === "widget") {
          document.getElementById("hs-widget-iframe")?.remove();
          mode = "none";
        }
      });
      host.querySelector("#hs-player-related")?.addEventListener("click", () => {
        global.HSPanel?.runRelated?.("append");
      });
      host.querySelector("#hs-player-radio")?.addEventListener("click", () => {
        global.HSPanel?.runRelated?.("radio");
      });
      host.querySelector("#hs-player-dl")?.addEventListener("click", async () => {
        try {
          global.HSPanel?.setStatus?.("Скачиваю…");
          const r = await global.HSDownload.downloadCurrentFromPlayer();
          global.HSPanel?.setStatus?.(
            `Скачано (${r.mode || "ok"}) → HonestShuffle/`
          );
        } catch (e) {
          global.HSPanel?.setStatus?.(`Скачать: ${e.message}`);
        }
      });
      host.querySelector("#hs-player-save")?.addEventListener("click", async () => {
        try {
          const track =
            global.HSPlayer?.getCurrentTrack?.() ||
            global.HSQueue?.getState?.()?.current;
          if (!track) throw new Error("Нет трека");
          const r = await global.HSMyList.addTrack(track);
          global.HSPanel?.setStatus?.(
            r.added ? `★ ${track.title}` : `Уже в списке`
          );
        } catch (e) {
          global.HSPanel?.setStatus?.(e.message);
        }
      });
    }
    return host;
  }

  function setNowPlaying(track, how) {
    currentTrack = track;
    ensureBar();
    document.getElementById("hs-widget-host")?.classList.add("hs-widget-host--active");
    const now = document.getElementById("hs-widget-now");
    const howRu =
      how === "…"
        ? "…"
        : how === "stream"
          ? "поток"
          : how === "embed" || how === "widget"
            ? "встроенный"
            : how;
    if (now) {
      now.textContent = `♪ ${track.user?.username || ""} — ${track.title} · ${howRu}`;
    }
  }

  function clearTimers() {
    clearTimeout(durationTimer);
    clearInterval(progressTimer);
    durationTimer = 0;
    progressTimer = 0;
  }

  function waitCanPlay(a, ms = 12000) {
    return new Promise((resolve, reject) => {
      if (a.readyState >= 2) {
        resolve();
        return;
      }
      const t = setTimeout(() => {
        cleanup();
        reject(new Error("timeout load"));
      }, ms);
      const ok = () => {
        cleanup();
        resolve();
      };
      const bad = () => {
        cleanup();
        reject(new Error("audio error"));
      };
      const cleanup = () => {
        clearTimeout(t);
        a.removeEventListener("canplay", ok);
        a.removeEventListener("loadeddata", ok);
        a.removeEventListener("error", bad);
      };
      a.addEventListener("canplay", ok);
      a.addEventListener("loadeddata", ok);
      a.addEventListener("error", bad);
    });
  }

  async function playViaHtml5(streamUrl) {
    clearTimers();
    document.getElementById("hs-widget-frame-wrap") &&
      (document.getElementById("hs-widget-frame-wrap").innerHTML = "");

    // Never attach WebAudio first — play must work alone
    let a = getAudio();
    a.pause();
    a.muted = false;
    a.volume = 1;
    a.src = streamUrl;
    a.load();

    try {
      await waitCanPlay(a, 10000);
    } catch {
      // still try play()
    }

    try {
      await a.play();
    } catch (e) {
      console.warn("[HS] play failed, reset audio", e);
      a = resetAudioElement();
      a.src = streamUrl;
      a.load();
      await a.play();
    }

    // Do NOT attach WebAudio here. EQ hooks itself on checkbox via enableGraph().
    mode = "html5";
    return true;
  }

  async function playViaEmbed(track) {
    clearTimers();
    try {
      getAudio().pause();
    } catch {
      /* */
    }

    ensureBar();
    const wrap = document.getElementById("hs-widget-frame-wrap");
    const url =
      track.permalink_url ||
      `https://api.soundcloud.com/tracks/${track.id}`;

    const widgetUrl =
      "https://w.soundcloud.com/player/?url=" +
      encodeURIComponent(url) +
      "&color=%23ff5500&auto_play=true&hide_related=true&show_comments=false&show_user=false&show_reposts=false&show_teaser=false&visual=false";

    wrap.innerHTML = "";
    const iframe = document.createElement("iframe");
    iframe.id = "hs-widget-iframe";
    iframe.allow = "autoplay; encrypted-media";
    iframe.scrolling = "no";
    iframe.frameBorder = "no";
    iframe.width = "100%";
    iframe.height = "120";
    iframe.style.minHeight = "120px";
    iframe.src = widgetUrl;
    wrap.appendChild(iframe);

    const durationMs = Math.max(track.duration || 0, 30_000);
    const started = Date.now();
    progressTimer = setInterval(() => {
      const ratio = Math.min(1, (Date.now() - started) / durationMs);
      global.HSQueue?.__onProgress?.(ratio);
    }, 2000);
    durationTimer = setTimeout(() => {
      clearTimers();
      global.HSQueue?.__onTrackEnded?.();
    }, durationMs + 800);

    mode = "widget";
    return true;
  }

  async function playTrack(track) {
    if (!track) throw new Error("Нет трека");
    await unlock();
    setNowPlaying(track, "…");
    global.HSPanel?.setStatus?.(`Загружаю: ${track.title}…`);

    // Don't pause ALL page <audio> aggressively if it breaks SC — only pause other HS if needed
    try {
      if (audio && !audio.paused) audio.pause();
    } catch {
      /* */
    }

    let lastErr = null;

    // 1) progressive / streams API
    try {
      const streamUrl = await global.HSApi.getPlayableStream(track);
      if (streamUrl) {
        try {
          await playViaHtml5(streamUrl);
          setNowPlaying(track, "stream");
          global.HSPanel?.setStatus?.(
            `♪ ${track.user?.username || ""} — ${track.title}`
          );
          return { ok: true, mode: "html5" };
        } catch (e) {
          lastErr = e;
          console.warn("[HS] html5 failed", e);
        }
      }
    } catch (e) {
      lastErr = e;
      console.warn("[HS] stream resolve failed", e);
    }

    // 2) embed
    try {
      await playViaEmbed(track);
      setNowPlaying(track, "embed");
      global.HSPanel?.setStatus?.(
        `♪ ${track.title} (встроенный плеер — жми ▶ на полоске если надо)`
      );
      return { ok: true, mode: "widget" };
    } catch (e) {
      lastErr = e;
    }

    throw new Error(
      lastErr?.message || "Не удалось включить трек (ни поток, ни embed)"
    );
  }

  function pause() {
    try {
      getAudio().pause();
    } catch {
      /* */
    }
  }

  function resume() {
    if (mode === "html5") getAudio().play().catch(() => {});
  }

  function stop() {
    clearTimers();
    pause();
    try {
      const a = getAudio();
      a.removeAttribute("src");
      a.load();
    } catch {
      /* */
    }
    const wrap = document.getElementById("hs-widget-frame-wrap");
    if (wrap) wrap.innerHTML = "";
    mode = "none";
  }

  function getCurrentTrack() {
    return currentTrack || global.HSQueue?.getState?.()?.current || null;
  }

  global.HSPlayer = {
    unlock,
    playTrack,
    pause,
    resume,
    stop,
    getMode: () => mode,
    getAudio,
    getCurrentTrack,
    resetAudioElement,
    remountAudio,
  };
})(typeof window !== "undefined" ? window : globalThis);

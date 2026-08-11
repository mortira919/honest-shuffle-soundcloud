/**
 * EQ / normalizer via Web Audio.
 * Once createMediaElementSource runs, <audio> only hears through the graph.
 * Needs: running AudioContext + CORS on the stream + solid chain to destination.
 * Turning EQ off recreates a clean <audio> (can't unbind MediaElementSource).
 */
(function (global) {
  let ctx = null;
  let source = null;
  let boundAudio = null;
  let outputGain = null;
  let filters = [];
  let analyser = null;
  let normEnabled = false;
  let normTarget = 0.7;
  let normRaf = 0;
  let eqEnabled = false;
  let attaching = false;

  const BANDS = [
    { id: "bass", label: "Бас", type: "lowshelf", freq: 80, q: 0.7 },
    { id: "lowmid", label: "Низ", type: "peaking", freq: 250, q: 1 },
    { id: "mid", label: "Серед", type: "peaking", freq: 1000, q: 1 },
    { id: "highmid", label: "Верх", type: "peaking", freq: 4000, q: 1 },
    { id: "treble", label: "Яркость", type: "highshelf", freq: 8000, q: 0.7 },
  ];

  const PRESETS = {
    flat: { bass: 0, lowmid: 0, mid: 0, highmid: 0, treble: 0 },
    bass: { bass: 8, lowmid: 3, mid: 0, highmid: -1, treble: -2 },
    vocal: { bass: -2, lowmid: 1, mid: 5, highmid: 4, treble: 2 },
    night: { bass: 3, lowmid: 1, mid: -2, highmid: -3, treble: -4 },
    punch: { bass: 5, lowmid: 2, mid: -1, highmid: 3, treble: 4 },
    soft: { bass: 1, lowmid: 0, mid: -2, highmid: -2, treble: -3 },
  };

  let gainsDb = { ...PRESETS.flat };

  function needsGraph() {
    return !!(eqEnabled || normEnabled);
  }

  function getCtx() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
    }
    return ctx;
  }

  async function resumeCtx() {
    const c = getCtx();
    if (c.state === "suspended") {
      try {
        await c.resume();
      } catch (e) {
        console.warn("[HS] AudioContext.resume", e);
      }
    }
    return c.state === "running" || c.state === "suspended";
  }

  function applyGains() {
    filters.forEach((f, i) => {
      const id = BANDS[i].id;
      const db = eqEnabled ? gainsDb[id] || 0 : 0;
      try {
        f.gain.setTargetAtTime(
          Math.max(-12, Math.min(12, db)),
          getCtx().currentTime,
          0.015
        );
      } catch {
        try {
          f.gain.value = Math.max(-12, Math.min(12, db));
        } catch {
          /* */
        }
      }
    });
  }

  /**
   * Reload stream with CORS so MediaElementSource can output audio.
   * Prefer a fresh CDN URL (signed links hate random query hacks).
   */
  async function prepareCorsAudio(audio) {
    const track = global.HSPlayer?.getCurrentTrack?.();
    const t = audio.currentTime || 0;
    const wasPlaying = !audio.paused;

    let src = null;
    if (track?.id && global.HSApi?.getPlayableStream) {
      try {
        src = await global.HSApi.getPlayableStream(track);
      } catch {
        /* */
      }
    }
    if (!src) {
      src = audio.currentSrc || audio.src;
    }
    if (!src || src.startsWith("data:") || src.startsWith("blob:")) {
      return { ok: false, reason: "нет потока для EQ" };
    }

    // Already live with CORS + graph
    if (
      audio.crossOrigin === "anonymous" &&
      source &&
      boundAudio === audio &&
      !audio.error
    ) {
      await resumeCtx();
      return { ok: true };
    }

    return new Promise((resolve) => {
      let done = false;
      const finish = (result) => {
        if (done) return;
        done = true;
        audio.removeEventListener("canplay", onOk);
        audio.removeEventListener("error", onErr);
        resolve(result);
      };
      const onOk = async () => {
        try {
          if (t > 1 && isFinite(t)) {
            try {
              audio.currentTime = Math.max(0, t - 0.15);
            } catch {
              /* */
            }
          }
          audio.volume = 1;
          audio.muted = false;
          if (wasPlaying) await audio.play().catch(() => {});
          finish({ ok: true });
        } catch (e) {
          finish({ ok: false, reason: String(e.message || e) });
        }
      };
      const onErr = () =>
        finish({
          ok: false,
          reason: "поток без CORS — EQ недоступен на этом треке",
        });

      audio.addEventListener("canplay", onOk, { once: true });
      audio.addEventListener("error", onErr, { once: true });

      try {
        audio.pause();
      } catch {
        /* */
      }

      // MUST set crossOrigin before src
      audio.crossOrigin = "anonymous";
      audio.src = src;
      audio.load();

      setTimeout(() => {
        if (!done && audio.readyState >= 2) onOk();
      }, 2000);
      setTimeout(() => {
        finish({ ok: false, reason: "таймаут CORS-загрузки" });
      }, 12000);
    });
  }

  function buildGraph(audio) {
    const c = getCtx();

    if (source && boundAudio === audio) {
      applyGains();
      return true;
    }

    // Cannot re-create if something else already took this element
    try {
      source = c.createMediaElementSource(audio);
    } catch (e) {
      console.warn("[HS] createMediaElementSource", e);
      return false;
    }

    const inputGain = c.createGain();
    inputGain.gain.value = 1;
    outputGain = c.createGain();
    outputGain.gain.value = 1;
    analyser = c.createAnalyser();
    analyser.fftSize = 2048;

    filters = BANDS.map((b) => {
      const f = c.createBiquadFilter();
      f.type = b.type;
      f.frequency.value = b.freq;
      f.Q.value = b.q;
      f.gain.value = 0;
      return f;
    });

    // source → filters → analyser → out → speakers
    source.connect(inputGain);
    let node = inputGain;
    for (const f of filters) {
      node.connect(f);
      node = f;
    }
    node.connect(analyser);
    analyser.connect(outputGain);
    outputGain.connect(c.destination);

    boundAudio = audio;
    applyGains();
    return true;
  }

  /**
   * Full attach pipeline (async). Call from user gesture when possible.
   */
  async function enableGraph() {
    if (!needsGraph() || attaching) return { ok: false, reason: "noop" };
    attaching = true;
    try {
      const audio = global.HSPlayer?.getAudio?.();
      if (!audio) return { ok: false, reason: "нет audio" };

      await resumeCtx();

      // If already hooked to this element — just resume + gains
      if (source && boundAudio === audio) {
        await resumeCtx();
        applyGains();
        if (normEnabled) startNormLoop();
        if (audio.paused && audio.src) await audio.play().catch(() => {});
        return { ok: true };
      }

      // If another element was bound — migrate player to fresh audio first
      if (source && boundAudio && boundAudio !== audio) {
        // old binding stuck
      }

      // If player element already has MediaElementSource from earlier and
      // our source is null (failed mid-way), HSPlayer must remount.
      const cors = await prepareCorsAudio(audio);
      if (!cors.ok) {
        return {
          ok: false,
          reason: cors.reason || "CORS",
          needRemount: false,
        };
      }

      await resumeCtx();
      const built = buildGraph(audio);
      if (!built) {
        return { ok: false, reason: "graph", needRemount: true };
      }

      await resumeCtx();
      if (audio.paused && (audio.currentSrc || audio.src)) {
        await audio.play().catch(() => {});
      }
      if (normEnabled) startNormLoop();
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: String(e.message || e) };
    } finally {
      attaching = false;
    }
  }

  /**
   * Tear down processing by remounting HTML5 audio without WebAudio.
   */
  async function disableGraphAndRemount() {
    cancelAnimationFrame(normRaf);
    const old = global.HSPlayer?.getAudio?.();
    const src = old?.currentSrc || old?.src || "";
    const t = old?.currentTime || 0;
    const wasPlaying = old && !old.paused;

    // Drop our references (element stays owned by broken source if any)
    source = null;
    boundAudio = null;
    filters = [];
    analyser = null;
    outputGain = null;

    if (!global.HSPlayer?.remountAudio) {
      return { ok: false };
    }

    const a = global.HSPlayer.remountAudio({
      src: src && !src.startsWith("data:") ? src.replace(/([?&])hs_cors=1&?/, "$1").replace(/[?&]$/, "") : src,
      currentTime: t,
      play: wasPlaying,
      crossOrigin: null,
    });

    try {
      if (wasPlaying && a) await a.play();
    } catch {
      /* */
    }
    return { ok: true };
  }

  async function setEqEnabled(on) {
    eqEnabled = !!on;
    if (eqEnabled || normEnabled) {
      const r = await enableGraph();
      if (!r.ok) {
        eqEnabled = false;
        global.HSPanel?.setStatus?.(
          `EQ не включился: ${r.reason || "ошибка"}. Звук без EQ.`
        );
        // If graph half-bound, remount to restore speakers
        if (r.needRemount || source) {
          await disableGraphAndRemount();
          source = null;
        }
        return false;
      }
      global.HSPanel?.setStatus?.("EQ включён");
      return true;
    }
    // turn off — remount clean audio path
    await disableGraphAndRemount();
    global.HSPanel?.setStatus?.("EQ выключен, обычный звук");
    return true;
  }

  function setBand(id, db) {
    gainsDb[id] = Number(db) || 0;
    if (needsGraph()) {
      if (source) applyGains();
      else enableGraph();
    }
  }

  function setAll(map) {
    gainsDb = { ...PRESETS.flat, ...map };
    if (needsGraph()) {
      if (source) applyGains();
      else enableGraph();
    }
  }

  function applyPreset(name) {
    const p = PRESETS[name] || PRESETS.flat;
    setAll(p);
    return { ...gainsDb };
  }

  function getBands() {
    return BANDS.map((b) => ({
      ...b,
      gain: gainsDb[b.id] || 0,
    }));
  }

  function getPresets() {
    return Object.keys(PRESETS);
  }

  function getState() {
    return {
      enabled: eqEnabled,
      gains: { ...gainsDb },
      normEnabled,
      bound: !!source,
      ctx: ctx?.state,
    };
  }

  function startNormLoop() {
    cancelAnimationFrame(normRaf);
    const tick = () => {
      if (!normEnabled || !analyser || !outputGain) return;
      try {
        const data = new Uint8Array(analyser.fftSize);
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / data.length) || 0.0001;
        const desired = Math.min(2.0, Math.max(0.55, normTarget / rms));
        outputGain.gain.value = outputGain.gain.value * 0.9 + desired * 0.1;
      } catch {
        /* */
      }
      normRaf = requestAnimationFrame(tick);
    };
    tick();
  }

  async function setNormalizer(on) {
    normEnabled = !!on;
    cancelAnimationFrame(normRaf);
    if (normEnabled || eqEnabled) {
      const r = await enableGraph();
      if (!r.ok) {
        normEnabled = false;
        global.HSPanel?.setStatus?.(`Нормализация: ${r.reason}`);
        return;
      }
      startNormLoop();
      return;
    }
    await disableGraphAndRemount();
  }

  function setNormTarget(level) {
    normTarget = Math.min(0.95, Math.max(0.2, Number(level) || 0.7));
  }

  // Sync helpers used by player (optional, non-breaking)
  function attachToPlayerAudio() {
    return enableGraph();
  }

  function ensureGraph(audio) {
    if (!needsGraph() || !audio) return false;
    try {
      return buildGraph(audio);
    } catch {
      return false;
    }
  }

  global.HSAudio = {
    attachToPlayerAudio,
    ensureGraph,
    enableGraph,
    setBand,
    setAll,
    applyPreset,
    setEqEnabled,
    getBands,
    getPresets,
    getState,
    needsGraph,
    disableGraphAndRemount,
    resumeCtx,
    PRESETS,
    BANDS,
    setNormalizer,
    setNormTarget,
  };

  global.HSNormalize = {
    setEnabled: (on) => {
      setNormalizer(on);
    },
    setTarget: setNormTarget,
  };
})(typeof window !== "undefined" ? window : globalThis);

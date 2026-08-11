/**
 * Simple volume normalizer / booster via Web Audio over the playing <audio>.
 */
(function (global) {
  let ctx = null;
  let source = null;
  let gain = null;
  let analyser = null;
  let raf = 0;
  let enabled = false;
  let target = 0.7;
  let boundAudio = null;

  function ensureGraph(audio) {
    if (boundAudio === audio && gain) return;
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      if (source) {
        try {
          source.disconnect();
        } catch {
          /* */
        }
      }
      source = ctx.createMediaElementSource(audio);
      gain = ctx.createGain();
      analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(gain);
      gain.connect(analyser);
      analyser.connect(ctx.destination);
      boundAudio = audio;
    } catch (e) {
      // createMediaElementSource can only be called once per element
      console.warn("[HS] volume graph:", e);
    }
  }

  function tick() {
    if (!enabled || !analyser || !gain) return;
    const data = new Uint8Array(analyser.fftSize);
    analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) {
      const v = (data[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / data.length) || 0.0001;
    const desired = Math.min(2.5, Math.max(0.4, target / rms));
    // smooth
    gain.gain.value = gain.gain.value * 0.9 + desired * 0.1;
    raf = requestAnimationFrame(tick);
  }

  function setEnabled(on) {
    enabled = !!on;
    cancelAnimationFrame(raf);
    if (!enabled) {
      if (gain) gain.gain.value = 1;
      return;
    }
    const audio = document.querySelector("audio");
    if (!audio) return;
    ensureGraph(audio);
    ctx?.resume?.();
    tick();
  }

  function setTarget(level) {
    target = Math.min(0.95, Math.max(0.2, Number(level) || 0.7));
  }

  global.HSNormalize = { setEnabled, setTarget };
})(typeof window !== "undefined" ? window : globalThis);

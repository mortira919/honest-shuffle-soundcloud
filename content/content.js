/**
 * Content script entry — UI, hotkeys, SPA observers.
 */
(function () {
  const boot = () => {
    HSPanel.buildPanel();
    HSQueue.bindAudioProgress();
    // panel.js already wires onChange → status + queue list
    HSPanel.enhanceTrackRows();
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }

  // SPA route changes
  let lastUrl = location.href;
  const mo = new MutationObserver(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      setTimeout(() => HSPanel.enhanceTrackRows(), 800);
    }
    HSPanel.enhanceTrackRows();
  });
  mo.observe(document.documentElement, { childList: true, subtree: true });

  // In-page hotkeys (commands may also fire via background)
  window.addEventListener(
    "keydown",
    (e) => {
      if (!e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
      const tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || e.target?.isContentEditable) return;

      const k = e.key.toLowerCase();
      if (k === "s") {
        e.preventDefault();
        HSPanel.runHonestShuffle();
      } else if (k === "d") {
        e.preventDefault();
        HSDownload.downloadCurrentFromPlayer()
          .then(() => HSPanel.setStatus("Скачивание…"))
          .catch((err) => HSPanel.setStatus(err.message));
      } else if (k === "l") {
        e.preventDefault();
        copyCurrentLink();
      } else if (k === "r") {
        e.preventDefault();
        HSPanel.runRelated("radio");
      }
    },
    true
  );

  async function copyCurrentLink() {
    try {
      const st = HSQueue.getState();
      let url = st.current?.permalink_url;
      if (!url) {
        const link =
          document.querySelector(".playbackSoundBadge__titleLink") ||
          document.querySelector(".playControls__soundBadge a[href]");
        url = link?.href?.split("?")[0];
      }
      if (!url) throw new Error("Нет ссылки на трек");
      await HSExport.copyText(url);
      HSPanel.setStatus("Ссылка скопирована");
    } catch (e) {
      HSPanel.setStatus(e.message);
    }
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !msg.type) return;

    if (msg.type === "HS_CMD_SHUFFLE") {
      HSPanel.runHonestShuffle().finally(() => sendResponse({ ok: true }));
      return true;
    }
    if (msg.type === "HS_CMD_DOWNLOAD") {
      HSDownload.downloadCurrentFromPlayer()
        .then(() => sendResponse({ ok: true }))
        .catch((e) => sendResponse({ ok: false, error: e.message }));
      return true;
    }
    if (msg.type === "HS_CMD_COPY_LINK") {
      copyCurrentLink()
        .then(() => sendResponse({ ok: true }))
        .catch((e) => sendResponse({ ok: false, error: e.message }));
      return true;
    }
    if (msg.type === "HS_TOGGLE_PANEL") {
      document.getElementById("hs-panel")?.classList.toggle("hs-hidden");
      sendResponse({ ok: true });
    }
  });
})();

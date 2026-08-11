// Early bridge injector — runs at document_start so we patch fetch/XHR
// before SoundCloud's own network calls fire.
(function () {
  try {
    const s = document.createElement("script");
    s.src = chrome.runtime.getURL("page/page-bridge.js");
    s.async = false;
    (document.documentElement || document.head || document).appendChild(s);
    s.onload = () => s.remove();
  } catch (e) {
    console.warn("[HS] bridge inject failed", e);
  }
})();

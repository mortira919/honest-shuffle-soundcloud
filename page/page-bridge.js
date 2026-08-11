/**
 * Runs in PAGE context at document_start.
 * 1) Captures client_id / oauth from live network traffic
 * 2) Bridges play / prebuffer messages
 */
(function () {
  if (window.__HS_PAGE_BRIDGE__) return;
  window.__HS_PAGE_BRIDGE__ = true;

  const HS = {
    clientId: null,
    oauthToken: null,
  };
  window.__HS_CAPTURE__ = HS;

  function grabFromUrl(url) {
    if (!url || typeof url !== "string") return;
    try {
      const u = url.startsWith("http")
        ? new URL(url)
        : new URL(url, location.origin);
      const cid =
        u.searchParams.get("client_id") ||
        u.searchParams.get("clientId");
      if (cid && /^[A-Za-z0-9]{16,40}$/.test(cid)) {
        if (HS.clientId !== cid) {
          HS.clientId = cid;
          window.postMessage(
            { source: "hs-page", type: "HS_CLIENT_ID", clientId: cid },
            "*"
          );
        }
      }
    } catch {
      /* ignore bad urls */
    }
  }

  function grabFromHeaders(headers) {
    if (!headers) return;
    try {
      let auth = null;
      if (typeof headers.get === "function") {
        auth = headers.get("Authorization") || headers.get("authorization");
      } else if (Array.isArray(headers)) {
        for (const h of headers) {
          if (/^authorization$/i.test(h[0])) auth = h[1];
        }
      } else if (typeof headers === "object") {
        auth =
          headers.Authorization ||
          headers.authorization ||
          headers.AUTHORIZATION;
      }
      if (auth && /oauth\s+/i.test(auth)) {
        HS.oauthToken = auth.replace(/^oauth\s+/i, "").trim();
      }
    } catch {
      /* */
    }
  }

  // --- intercept fetch ---
  const origFetch = window.fetch;
  window.fetch = function (input, init) {
    try {
      const url =
        typeof input === "string"
          ? input
          : input && input.url
            ? input.url
            : String(input);
      grabFromUrl(url);
      if (init?.headers) grabFromHeaders(init.headers);
      if (input && typeof input === "object" && input.headers) {
        grabFromHeaders(input.headers);
      }
    } catch {
      /* */
    }
    return origFetch.apply(this, arguments);
  };

  // --- intercept XHR ---
  const origOpen = XMLHttpRequest.prototype.open;
  const origSetHeader = XMLHttpRequest.prototype.setRequestHeader;
  XMLHttpRequest.prototype.open = function (method, url) {
    try {
      grabFromUrl(String(url));
    } catch {
      /* */
    }
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
    if (/^authorization$/i.test(name) && /oauth/i.test(value)) {
      HS.oauthToken = String(value).replace(/^oauth\s+/i, "").trim();
    }
    return origSetHeader.apply(this, arguments);
  };

  // Scan already-requested resources (if bridge loads late)
  try {
    performance.getEntriesByType("resource").forEach((e) => grabFromUrl(e.name));
  } catch {
    /* */
  }

  // Periodic resource scan while SPA loads more JS/API
  let scans = 0;
  const scanTimer = setInterval(() => {
    scans += 1;
    try {
      performance.getEntriesByType("resource").forEach((e) => grabFromUrl(e.name));
    } catch {
      /* */
    }
    if (HS.clientId || scans > 40) clearInterval(scanTimer);
  }, 500);

  function findPlayableController() {
    try {
      if (window.SC?.get?.("audioManager")) return window.SC.get("audioManager");
    } catch {
      /* */
    }
    return null;
  }

  async function playViaDom(permalink) {
    if (!permalink) return false;
    const path = new URL(permalink, location.origin).pathname;
    const sel = [`a[href="${path}"]`, `a[href^="${path}?"]`];
    for (const s of sel) {
      const el = document.querySelector(s);
      if (!el) continue;
      const row = el.closest(".sound, .trackItem, .soundList__item, li");
      const playBtn = row?.querySelector(
        'button[title*="Play"], .sc-button-play, button.playButton, .soundTitle__playButton'
      );
      if (playBtn) {
        playBtn.click();
        return true;
      }
    }
    return false;
  }

  const prebufferAudio = new Audio();
  prebufferAudio.preload = "auto";
  prebufferAudio.volume = 0;

  window.addEventListener("message", async (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== "hs-extension") return;

    if (data.type === "HS_GET_CAPTURE") {
      // Also rescan resources right now
      try {
        performance.getEntriesByType("resource").forEach((e) => grabFromUrl(e.name));
      } catch {
        /* */
      }
      window.postMessage(
        {
          source: "hs-page",
          type: "HS_CAPTURE",
          clientId: HS.clientId,
          oauthToken: HS.oauthToken,
        },
        "*"
      );
      return;
    }

    if (data.type === "HS_PLAY_TRACK") {
      const ok = await playViaDom(data.permalink_url);
      if (!ok && data.permalink_url) {
        const path = new URL(data.permalink_url).pathname;
        window.history.pushState({}, "", path);
        window.dispatchEvent(new PopStateEvent("popstate"));
        setTimeout(async () => {
          const still = await playViaDom(data.permalink_url);
          if (!still) document.querySelector(".playControl")?.click();
        }, 900);
      }
      window.postMessage(
        { source: "hs-page", type: "HS_PLAY_ACK", id: data.id, viaDom: ok },
        "*"
      );
    }

    if (data.type === "HS_PREBUFFER" && data.url) {
      try {
        prebufferAudio.src = data.url;
        prebufferAudio.load();
      } catch {
        /* */
      }
    }

    if (data.type === "HS_PING") {
      window.postMessage(
        {
          source: "hs-page",
          type: "HS_PONG",
          hasSc: !!window.SC,
          ctrl: !!findPlayableController(),
          clientId: HS.clientId,
        },
        "*"
      );
    }
  });
})();

/**
 * SoundCloud API-v2 client used by Honest Shuffle.
 * Discovers client_id from the live site (same mechanism browsers use).
 */
(function (global) {
  const STATE = {
    clientId: null,
    oauthToken: null,
    userId: null,
  };

  const CACHE_KEY = "hs_sc_meta";

  async function loadCachedMeta() {
    try {
      const data = await chrome.storage.local.get(CACHE_KEY);
      if (data[CACHE_KEY]) {
        Object.assign(STATE, data[CACHE_KEY]);
      }
    } catch {
      /* ignore */
    }
  }

  async function saveCachedMeta() {
    try {
      await chrome.storage.local.set({
        [CACHE_KEY]: {
          clientId: STATE.clientId,
          userId: STATE.userId,
        },
      });
    } catch {
      /* ignore */
    }
  }

  function getCookie(name) {
    const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
    return m ? decodeURIComponent(m[1]) : null;
  }

  const CLIENT_ID_RE =
    /(?:client_id|clientId)["'\s:=]+["']?([A-Za-z0-9]{16,40})["']?/;

  function matchClientId(text) {
    if (!text) return null;
    // Prefer explicit client_id= / client_id: forms
    const patterns = [
      /client_id\s*[:=]\s*["']([A-Za-z0-9]{16,40})["']/,
      /clientId\s*[:=]\s*["']([A-Za-z0-9]{16,40})["']/,
      /["']client_id["']\s*:\s*["']([A-Za-z0-9]{16,40})["']/,
      /client_id=([A-Za-z0-9]{16,40})/,
      /clientId=([A-Za-z0-9]{16,40})/,
      CLIENT_ID_RE,
    ];
    for (const re of patterns) {
      const m = text.match(re);
      if (m?.[1]) return m[1];
    }
    return null;
  }

  function extractFromPerformance() {
    try {
      for (const e of performance.getEntriesByType("resource")) {
        const id = matchClientId(e.name) || matchClientId(decodeURIComponent(e.name));
        if (id) return id;
        try {
          const u = new URL(e.name);
          const cid = u.searchParams.get("client_id") || u.searchParams.get("clientId");
          if (cid && /^[A-Za-z0-9]{16,40}$/.test(cid)) return cid;
        } catch {
          /* */
        }
      }
    } catch {
      /* */
    }
    return null;
  }

  function askPageCapture(timeoutMs = 1500) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (val) => {
        if (done) return;
        done = true;
        window.removeEventListener("message", onMsg);
        resolve(val);
      };
      const onMsg = (event) => {
        if (event.source !== window) return;
        const d = event.data;
        if (!d || d.source !== "hs-page") return;
        if (d.type === "HS_CAPTURE" || d.type === "HS_CLIENT_ID") {
          finish(d.clientId || null);
        }
      };
      window.addEventListener("message", onMsg);
      window.postMessage({ source: "hs-extension", type: "HS_GET_CAPTURE" }, "*");
      setTimeout(() => finish(null), timeoutMs);
    });
  }

  async function waitForPageClientId(maxWaitMs = 8000) {
    const start = Date.now();
    while (Date.now() - start < maxWaitMs) {
      const fromPerf = extractFromPerformance();
      if (fromPerf) return fromPerf;
      const fromPage = await askPageCapture(600);
      if (fromPage) return fromPage;
      await sleep(400);
    }
    return null;
  }

  async function extractClientIdFromScripts() {
    // 1) Network already seen by page / performance
    let id = extractFromPerformance();
    if (id) return id;

    id = await askPageCapture(800);
    if (id) return id;

    // 2) Inline page HTML / hydration
    id = matchClientId(document.documentElement.innerHTML);
    if (id) return id;

    // 3) Download SC JS bundles and grep
    const scripts = [...document.querySelectorAll("script[src]")];
    const candidates = scripts
      .map((s) => s.src)
      .filter((src) => /sndcdn\.com|soundcloud\.com/i.test(src));

    // Prefer larger webpack chunks (often contain API config)
    const ordered = [
      ...candidates.filter((s) => /assets\/~|vendor|app|index|47-|49-|main/i.test(s)),
      ...candidates,
    ];
    const seen = new Set();
    for (const src of ordered) {
      if (seen.has(src) || seen.size > 20) continue;
      seen.add(src);
      try {
        const res = await fetch(src, { credentials: "omit", cache: "force-cache" });
        if (!res.ok) continue;
        const text = await res.text();
        const found = matchClientId(text);
        if (found) return found;
        // Some builds split: client_id","XXXX
        const m2 = text.match(/client_id["',\s]+["']([A-Za-z0-9]{16,40})["']/);
        if (m2) return m2[1];
      } catch {
        /* try next */
      }
    }

    // 4) Wait for SPA XHR (user is on live SC — play one track forces API)
    id = await waitForPageClientId(6000);
    if (id) return id;

    return null;
  }

  async function validateClientId(clientId) {
    if (!clientId) return false;
    try {
      const url = new URL("https://api-v2.soundcloud.com/search/queries");
      url.searchParams.set("q", "a");
      url.searchParams.set("client_id", clientId);
      url.searchParams.set("limit", "1");
      const res = await fetch(url.toString(), {
        credentials: "include",
        headers: { Accept: "application/json" },
      });
      // 401/403 → bad id; 404 might mean endpoint moved but id accepted
      return res.status !== 401 && res.status !== 403;
    } catch {
      return true; // network blip — keep candidate
    }
  }

  function extractOauthFromPage() {
    // Prefer cookie session for authenticated calls
    const oauth = getCookie("oauth_token");
    if (oauth) return oauth;

    try {
      const raw = localStorage.getItem("auth");
      if (raw) {
        const parsed = JSON.parse(raw);
        return parsed?.accessToken || parsed?.oauth_token || null;
      }
    } catch {
      /* ignore */
    }
    return null;
  }

  function extractUserIdFromPage() {
    if (STATE.userId) return STATE.userId;

    const meLink =
      document.querySelector('a[href*="/you/"]') ||
      document.querySelector(".header__userNavUsernameButton");
    // hydrate blobs
    const html = document.documentElement.innerHTML;
    const m =
      html.match(/"id":(\d{5,}),"kind":"user"/) ||
      html.match(/"user_id":(\d{5,})/) ||
      html.match(/soundcloud:users:(\d+)/);
    if (m) return Number(m[1]);

    if (meLink?.href) {
      // username only — resolve later
      return null;
    }
    return null;
  }

  function extractUsernameFromUrl() {
    const path = location.pathname.replace(/\/+$/, "");
    // /you/likes
    if (path.startsWith("/you/")) return null;
    // /user/likes, /user/sets/slug, /user
    const parts = path.split("/").filter(Boolean);
    if (!parts.length) return null;
    const reserved = new Set([
      "discover",
      "stream",
      "search",
      "upload",
      "messages",
      "notifications",
      "settings",
      "pages",
      "charts",
      "you",
    ]);
    if (reserved.has(parts[0])) return null;
    return parts[0];
  }

  function detectListContext() {
    const path = location.pathname.replace(/\/+$/, "");
    const parts = path.split("/").filter(Boolean);

    // /you/likes
    if (parts[0] === "you" && parts[1] === "likes") {
      return { type: "likes", scope: "me" };
    }
    // /you/sets or playlist library
    if (parts[0] === "you" && (parts[1] === "sets" || parts[1] === "library")) {
      return { type: "library", scope: "me" };
    }
    // /username/likes
    if (parts.length === 2 && parts[1] === "likes") {
      return { type: "likes", scope: "user", username: parts[0] };
    }
    // /username/sets/playlist-slug
    if (parts.length >= 3 && parts[1] === "sets") {
      return {
        type: "playlist",
        scope: "user",
        username: parts[0],
        playlistSlug: parts[2],
      };
    }
    // track page
    if (parts.length === 2 && parts[1] !== "tracks") {
      return { type: "track", username: parts[0], trackSlug: parts[1] };
    }
    return { type: "unknown" };
  }

  async function ensureClientId(force = false) {
    await loadCachedMeta();
    if (!force && STATE.clientId) {
      const ok = await validateClientId(STATE.clientId);
      if (ok) return STATE.clientId;
      STATE.clientId = null;
    }

    const found = await extractClientIdFromScripts();
    if (found) {
      const ok = await validateClientId(found);
      if (ok) {
        STATE.clientId = found;
        await saveCachedMeta();
        return STATE.clientId;
      }
    }

    // Last try: longer wait while SC makes its own API calls
    const waited = await waitForPageClientId(10000);
    if (waited) {
      STATE.clientId = waited;
      await saveCachedMeta();
      return STATE.clientId;
    }

    throw new Error(
      "Не удалось найти client_id SoundCloud. Обновите страницу (F5), подождите 2–3 сек пока SC загрузится, затем снова Load API. Если не поможет — поставьте любой трек на play и повторите."
    );
  }

  function authHeaders() {
    const h = { Accept: "application/json, text/javascript, */*; q=0.01" };
    STATE.oauthToken = STATE.oauthToken || extractOauthFromPage();
    if (STATE.oauthToken) {
      h.Authorization = `OAuth ${STATE.oauthToken}`;
    }
    return h;
  }

  async function apiGet(path, params = {}) {
    const clientId = await ensureClientId();
    const url = new URL(
      path.startsWith("http") ? path : `https://api-v2.soundcloud.com${path}`
    );
    // next_href already includes client_id sometimes
    if (!url.searchParams.has("client_id")) {
      url.searchParams.set("client_id", clientId);
    }
    for (const [k, v] of Object.entries(params)) {
      if (v != null && v !== "") url.searchParams.set(k, String(v));
    }

    let res = await fetch(url.toString(), {
      credentials: "include",
      headers: authHeaders(),
    });

    // stale client_id → refresh once
    if (res.status === 401 || res.status === 403) {
      STATE.clientId = null;
      try {
        await chrome.storage.local.remove(CACHE_KEY);
      } catch {
        /* */
      }
      const fresh = await ensureClientId(true);
      url.searchParams.set("client_id", fresh);
      res = await fetch(url.toString(), {
        credentials: "include",
        headers: authHeaders(),
      });
    }

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`API ${res.status}: ${body.slice(0, 160) || res.statusText}`);
    }
    return res.json();
  }

  async function resolveUserId() {
    if (STATE.userId) return STATE.userId;
    const fromPage = extractUserIdFromPage();
    if (fromPage) {
      STATE.userId = fromPage;
      await saveCachedMeta();
      return fromPage;
    }

    // /me requires OAuth
    try {
      const me = await apiGet("/me");
      if (me?.id) {
        STATE.userId = me.id;
        await saveCachedMeta();
        return me.id;
      }
    } catch {
      /* fall through */
    }

    const username = extractUsernameFromUrl();
    if (username) {
      const user = await apiGet("/resolve", {
        url: `https://soundcloud.com/${username}`,
      });
      if (user?.id) {
        STATE.userId = user.id;
        await saveCachedMeta();
        return user.id;
      }
    }
    throw new Error("Не удалось определить пользователя. Откройте /you/likes будучи залогинены.");
  }

  async function resolveUsername(username) {
    const data = await apiGet("/resolve", {
      url: `https://soundcloud.com/${username}`,
    });
    return data;
  }

  /**
   * Paginate linked_partitioning collections until exhausted.
   */
  async function fetchAllCollection(firstPath, firstParams = {}, onProgress) {
    const items = [];
    let next = null;
    let page = 0;

    const first = await apiGet(firstPath, {
      limit: 200,
      linked_partitioning: 1,
      ...firstParams,
    });
    if (Array.isArray(first.collection)) items.push(...first.collection);
    else if (Array.isArray(first)) items.push(...first);
    next = first.next_href || null;
    page = 1;
    onProgress?.({ page, count: items.length, done: !next });

    while (next) {
      const data = await apiGet(next);
      if (Array.isArray(data.collection)) items.push(...data.collection);
      next = data.next_href || null;
      page += 1;
      onProgress?.({ page, count: items.length, done: !next });
      // gentle rate limit
      await sleep(80);
    }
    return items;
  }

  function normalizeTrack(entry) {
    // likes return { created_at, track } or sometimes plain track
    const track = entry?.track || entry;
    if (!track || !track.id) return null;
    if (track.kind && track.kind !== "track") return null;

    const media = track.media?.transcodings || [];
    const progressive = media.find(
      (t) => t.format?.protocol === "progressive" && t.format?.mime_type?.includes("mpeg")
    );
    const hls = media.find((t) => t.format?.protocol === "hls");

    return {
      id: track.id,
      urn: track.urn || `soundcloud:tracks:${track.id}`,
      title: track.title || "Unknown",
      permalink_url: track.permalink_url,
      artwork_url: (track.artwork_url || track.user?.avatar_url || "").replace(
        "-large",
        "-t500x500"
      ),
      duration: track.duration || 0,
      genre: track.genre || "",
      tag_list: track.tag_list || "",
      playback_count: track.playback_count || 0,
      likes_count: track.likes_count || 0,
      created_at: track.created_at || entry?.created_at || null,
      liked_at: entry?.created_at || null,
      policy: track.policy || "",
      streamable: track.streamable !== false,
      downloadable: !!track.downloadable,
      has_downloads_left: track.has_downloads_left,
      user: {
        id: track.user?.id,
        username: track.user?.username,
        permalink_url: track.user?.permalink_url,
      },
      progressive_url: progressive?.url || null,
      hls_url: hls?.url || null,
      // Only real Go+ snips (policy SNIP or duration << full_duration)
      is_preview:
        track.policy === "SNIP" ||
        !!(
          track.full_duration &&
          track.duration &&
          track.full_duration > 40_000 &&
          track.duration < track.full_duration * 0.9
        ),
      // Missing media in likes payload is normal incomplete data, not a block
      is_blocked: track.policy === "BLOCK" || track.streamable === false,
    };
  }

  async function fetchMyLikes(onProgress) {
    const userId = await resolveUserId();
    const raw = await fetchAllCollection(
      `/users/${userId}/likes`,
      {},
      onProgress
    );
    return raw.map(normalizeTrack).filter(Boolean);
  }

  async function fetchUserLikes(username, onProgress) {
    const user = await resolveUsername(username);
    const raw = await fetchAllCollection(
      `/users/${user.id}/likes`,
      {},
      onProgress
    );
    return raw.map(normalizeTrack).filter(Boolean);
  }

  async function fetchPlaylistByUrl(username, slug, onProgress) {
    const resolved = await apiGet("/resolve", {
      url: `https://soundcloud.com/${username}/sets/${slug}`,
    });
    const tracks = [];
    if (Array.isArray(resolved.tracks) && resolved.tracks.length) {
      // incomplete tracks may only have id
      const full = [];
      for (const t of resolved.tracks) {
        if (t.title && t.media) {
          full.push(t);
        } else if (t.id) {
          try {
            const tr = await apiGet(`/tracks/${t.id}`);
            full.push(tr);
            await sleep(40);
          } catch {
            full.push(t);
          }
        }
        onProgress?.({
          page: full.length,
          count: full.length,
          done: full.length >= resolved.tracks.length,
        });
      }
      tracks.push(...full.map((t) => normalizeTrack(t)).filter(Boolean));
    } else if (resolved.id) {
      const raw = await fetchAllCollection(
        `/playlists/${resolved.id}/tracks`,
        {},
        onProgress
      );
      tracks.push(...raw.map((t) => normalizeTrack(t)).filter(Boolean));
    }
    return tracks;
  }

  async function fetchCurrentList(onProgress) {
    const ctx = detectListContext();
    if (ctx.type === "likes" && ctx.scope === "me") {
      return { ctx, tracks: await fetchMyLikes(onProgress) };
    }
    if (ctx.type === "likes" && ctx.scope === "user") {
      return { ctx, tracks: await fetchUserLikes(ctx.username, onProgress) };
    }
    if (ctx.type === "playlist") {
      return {
        ctx,
        tracks: await fetchPlaylistByUrl(ctx.username, ctx.playlistSlug, onProgress),
      };
    }
    // Default: current user's likes if logged in
    try {
      return { ctx: { type: "likes", scope: "me", fallback: true }, tracks: await fetchMyLikes(onProgress) };
    } catch (e) {
      throw new Error(
        `Откройте страницу Likes или плейлиста. (${e.message})`
      );
    }
  }

  async function resolveStreamUrl(transcodingUrl) {
    if (!transcodingUrl) return null;
    const data = await apiGet(transcodingUrl);
    return data?.url || null;
  }

  /**
   * Best-effort playable MP3/progressive URL for a track.
   */
  async function getPlayableStream(track) {
    if (!track?.id && !track?.progressive_url) return null;

    // 1) known progressive transcoding
    if (track.progressive_url) {
      try {
        const u = await resolveStreamUrl(track.progressive_url);
        if (u) return u;
      } catch {
        /* */
      }
    }

    // 2) refetch full track (likes often miss media)
    try {
      const full = await getTrack(track.id || track);
      if (full?.progressive_url) {
        track.progressive_url = full.progressive_url;
        const u = await resolveStreamUrl(full.progressive_url);
        if (u) return u;
      }
      // also try any progressive in media if normalize lost it
    } catch {
      /* */
    }

    // 3) /tracks/{id}/streams (legacy-friendly)
    try {
      const id = track.id;
      const streams = await apiGet(`/tracks/${id}/streams`);
      const u =
        streams.http_mp3_128_url ||
        streams.hls_mp3_128_url ||
        streams.preview_mp3_128_url ||
        null;
      // hls_mp3 won't work in plain Audio easily — only use http progressive
      if (streams.http_mp3_128_url) return streams.http_mp3_128_url;
      if (streams.preview_mp3_128_url) return streams.preview_mp3_128_url;
      if (u && !String(u).includes(".m3u8")) return u;
    } catch {
      /* */
    }

    return null;
  }

  async function getProgressiveStream(track) {
    return getPlayableStream(track);
  }

  async function getTrack(id) {
    const tid = typeof id === "object" ? id.id : id;
    const t = await apiGet(`/tracks/${tid}`);
    return normalizeTrack(t);
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  global.HSApi = {
    STATE,
    ensureClientId,
    detectListContext,
    fetchCurrentList,
    fetchMyLikes,
    getProgressiveStream,
    getPlayableStream,
    resolveStreamUrl,
    getTrack,
    apiGet,
    extractOauthFromPage,
  };
})(typeof window !== "undefined" ? window : globalThis);

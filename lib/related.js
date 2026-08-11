/**
 * Related tracks / station radio from SoundCloud api-v2 (whole network, not only likes).
 */
(function (global) {
  async function fetchRelated(trackId, limit = 50) {
    if (!trackId) throw new Error("Нет id трека");

    // Primary: classic related endpoint
    try {
      const data = await global.HSApi.apiGet(`/tracks/${trackId}/related`, {
        limit,
        linked_partitioning: 1,
      });
      const raw = Array.isArray(data.collection)
        ? data.collection
        : Array.isArray(data)
          ? data
          : [];
      if (raw.length) {
        return raw
          .map((t) => normalizeLoose(t))
          .filter(Boolean);
      }
    } catch (e) {
      console.warn("[HS] related failed", e);
    }

    // Fallback: related system playlists / stations style
    try {
      const data = await global.HSApi.apiGet(
        `/tracks/${trackId}/related`,
        { limit: Math.min(limit, 20) }
      );
      const raw = data?.collection || [];
      return raw.map((t) => normalizeLoose(t)).filter(Boolean);
    } catch (e) {
      throw new Error(
        `Похожие не найдены: ${e.message || e}. Попробуй другой трек.`
      );
    }
  }

  // Prefer full getTrack via normalize when available
  function normalizeLoose(t) {
    if (!t) return null;
    const track = t.track || t;
    if (!track.id) return null;
    if (track.kind && track.kind !== "track") return null;

    // If HSApi exposed something — use getTrack path later in hydrate
    try {
      // Calls public shape from sc-api normalize if we poke via getTrack only
    } catch {
      /* */
    }

    const media = track.media?.transcodings || [];
    const progressive = media.find(
      (x) =>
        x.format?.protocol === "progressive" &&
        x.format?.mime_type?.includes("mpeg")
    );
    const hls = media.find((x) => x.format?.protocol === "hls");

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
      created_at: track.created_at || null,
      liked_at: null,
      policy: track.policy || "",
      streamable: track.streamable !== false,
      downloadable: !!track.downloadable,
      user: {
        id: track.user?.id,
        username: track.user?.username,
        permalink_url: track.user?.permalink_url,
      },
      progressive_url: progressive?.url || null,
      hls_url: hls?.url || null,
      is_preview:
        track.policy === "SNIP" ||
        !!(
          track.full_duration &&
          track.duration &&
          track.full_duration > 40_000 &&
          track.duration < track.full_duration * 0.9
        ),
      is_blocked: track.policy === "BLOCK" || track.streamable === false,
      _related: true,
    };
  }

  async function hydrateTracks(tracks, max = 40) {
    const out = [];
    for (const t of tracks.slice(0, max)) {
      if (t.progressive_url || t.hls_url) {
        out.push(t);
        continue;
      }
      try {
        const full = await global.HSApi.getTrack(t.id);
        if (full) out.push(full);
        else out.push(t);
        await new Promise((r) => setTimeout(r, 40));
      } catch {
        out.push(t);
      }
    }
    return out;
  }

  /**
   * @param {'append'|'radio'} mode
   * append — add after current queue position
   * radio — new queue: seed track + related shuffled
   */
  async function startFromRelated(seedTrack, mode = "radio") {
    if (!seedTrack?.id) throw new Error("Нет текущего трека");
    let related = await fetchRelated(seedTrack.id, 50);
    related = related.filter((t) => t.id !== seedTrack.id);
    related = await hydrateTracks(related, 45);
    related = global.HSFilters.applyFilters(related, {
      hidePreviews: true,
      hideBlocked: true,
      genre: "",
      sort: "default",
    });
    related = global.HSShuffle.fisherYatesShuffle(related);

    if (!related.length) {
      throw new Error("SoundCloud не вернул похожих треков");
    }

    if (mode === "append") {
      const st = global.HSQueue.getState();
      if (!st.items.length || st.index < 0) {
        // No active queue — start radio-like queue with seed
        const queue = [seedTrack, ...related];
        global.HSQueue.setQueue(queue, 0);
        await global.HSPlayer.unlock();
        await global.HSQueue.start();
        global.HSPanel?.renderQueue?.(global.HSQueue.getState());
        return { count: related.length, mode: "append", total: queue.length };
      }
      const head = st.items.slice(0, st.index + 1);
      const tail = st.items.slice(st.index + 1);
      const next = head.concat(related, tail);
      const keep = st.index >= 0 ? st.index : 0;
      global.HSQueue.setQueue(next, keep, { keepPlaying: true });
      if (st.playing) global.HSQueue.setPlayingFlag(true);
      global.HSPanel?.renderQueue?.(global.HSQueue.getState());
      return { count: related.length, mode: "append" };
    }

    // radio: seed first, then related
    const queue = [seedTrack, ...related];
    global.HSQueue.setQueue(queue, 0);
    await global.HSPlayer.unlock();
    // if already playing seed — play next related; else start
    const st = global.HSQueue.getState();
    if (st.current?.id === seedTrack.id && st.playing) {
      await global.HSQueue.playAt(0); // re-affirm
    } else {
      await global.HSQueue.start();
    }
    global.HSPanel?.renderQueue?.(global.HSQueue.getState());
    return { count: related.length, mode: "radio", total: queue.length };
  }

  global.HSRelated = {
    fetchRelated,
    startFromRelated,
    hydrateTracks,
  };
})(typeof window !== "undefined" ? window : globalThis);

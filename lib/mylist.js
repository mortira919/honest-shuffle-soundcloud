/**
 * Personal list saved in chrome.storage — add tracks you like, shuffle later.
 */
(function (global) {
  const KEY = "hs_my_list_v1";

  function slim(track) {
    if (!track?.id) return null;
    return {
      id: track.id,
      title: track.title || "Unknown",
      permalink_url: track.permalink_url || null,
      artwork_url: track.artwork_url || null,
      duration: track.duration || 0,
      genre: track.genre || "",
      user: {
        id: track.user?.id,
        username: track.user?.username || "unknown",
      },
      progressive_url: track.progressive_url || null,
      addedAt: Date.now(),
    };
  }

  async function getAll() {
    try {
      const data = await chrome.storage.local.get(KEY);
      return Array.isArray(data[KEY]) ? data[KEY] : [];
    } catch {
      return [];
    }
  }

  async function saveAll(list) {
    await chrome.storage.local.set({ [KEY]: list });
    return list;
  }

  async function addTrack(track) {
    const item = slim(track);
    if (!item) throw new Error("Нет трека");
    const list = await getAll();
    if (list.some((t) => t.id === item.id)) {
      return { list, added: false, reason: "already" };
    }
    list.unshift(item);
    // hard cap
    if (list.length > 2000) list.length = 2000;
    await saveAll(list);
    return { list, added: true };
  }

  async function addMany(tracks) {
    let list = await getAll();
    let n = 0;
    const have = new Set(list.map((t) => t.id));
    for (const t of tracks || []) {
      const item = slim(t);
      if (!item || have.has(item.id)) continue;
      list.unshift(item);
      have.add(item.id);
      n += 1;
    }
    if (list.length > 2000) list.length = 2000;
    await saveAll(list);
    return { list, added: n };
  }

  async function removeId(id) {
    let list = await getAll();
    list = list.filter((t) => t.id !== id);
    await saveAll(list);
    return list;
  }

  async function clear() {
    await saveAll([]);
    return [];
  }

  async function count() {
    return (await getAll()).length;
  }

  /**
   * Hydrate + play as queue (optionally shuffled).
   */
  async function playList(shuffle = true) {
    let list = await getAll();
    if (!list.length) throw new Error("Мой список пуст");

    // Prefer fresh track objects when possible
    const hydrated = [];
    for (const t of list.slice(0, 500)) {
      try {
        if (global.HSApi?.getTrack) {
          const full = await global.HSApi.getTrack(t.id);
          if (full) {
            hydrated.push(full);
            continue;
          }
        }
      } catch {
        /* use slim */
      }
      hydrated.push({
        ...t,
        streamable: true,
        is_preview: false,
        is_blocked: false,
      });
    }

    const queue = shuffle
      ? global.HSShuffle.fisherYatesShuffle(hydrated)
      : hydrated;
    global.HSQueue.setQueue(queue, 0);
    await global.HSPlayer.unlock();
    await global.HSQueue.start();
    global.HSPanel?.renderQueue?.(global.HSQueue.getState());
    return { count: queue.length };
  }

  global.HSMyList = {
    getAll,
    addTrack,
    addMany,
    removeId,
    clear,
    count,
    playList,
    KEY,
  };
})(typeof window !== "undefined" ? window : globalThis);

(function (global) {
  function parseTags(tagList) {
    if (!tagList) return [];
    // SoundCloud tag_list: 'foo "bar baz" phonk'
    const tags = [];
    const re = /"([^"]+)"|(\S+)/g;
    let m;
    while ((m = re.exec(tagList))) {
      tags.push((m[1] || m[2]).toLowerCase());
    }
    return tags;
  }

  function trackMatchesGenre(track, genreQuery) {
    if (!genreQuery) return true;
    const q = genreQuery.toLowerCase().trim();
    const genre = (track.genre || "").toLowerCase();
    const tags = parseTags(track.tag_list);
    const title = (track.title || "").toLowerCase();
    return (
      genre.includes(q) ||
      tags.some((t) => t.includes(q)) ||
      title.includes(q)
    );
  }

  function applyFilters(tracks, options = {}) {
    const {
      hidePreviews = false,
      hideBlocked = true,
      genre = "",
      sort = "default",
    } = options;

    let list = tracks.slice();

    if (hidePreviews) {
      list = list.filter((t) => !t.is_preview);
    }
    if (hideBlocked) {
      list = list.filter((t) => !t.is_blocked && t.streamable !== false);
    }
    if (genre) {
      list = list.filter((t) => trackMatchesGenre(t, genre));
    }

    switch (sort) {
      case "oldest":
        list.sort((a, b) => {
          const da = new Date(a.liked_at || a.created_at || 0).getTime();
          const db = new Date(b.liked_at || b.created_at || 0).getTime();
          return da - db;
        });
        break;
      case "newest":
        list.sort((a, b) => {
          const da = new Date(a.liked_at || a.created_at || 0).getTime();
          const db = new Date(b.liked_at || b.created_at || 0).getTime();
          return db - da;
        });
        break;
      case "duration_asc":
        list.sort((a, b) => (a.duration || 0) - (b.duration || 0));
        break;
      case "duration_desc":
        list.sort((a, b) => (b.duration || 0) - (a.duration || 0));
        break;
      case "popularity":
        list.sort(
          (a, b) =>
            (b.likes_count || 0) + (b.playback_count || 0) / 100 -
            ((a.likes_count || 0) + (a.playback_count || 0) / 100)
        );
        break;
      default:
        break;
    }

    return list;
  }

  function collectGenres(tracks, limit = 24) {
    const map = new Map();
    for (const t of tracks) {
      if (t.genre) {
        const g = t.genre.trim();
        if (g) map.set(g, (map.get(g) || 0) + 1);
      }
      for (const tag of parseTags(t.tag_list)) {
        map.set(tag, (map.get(tag) || 0) + 1);
      }
    }
    return [...map.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([name, count]) => ({ name, count }));
  }

  global.HSFilters = { applyFilters, collectGenres, parseTags };
})(typeof window !== "undefined" ? window : globalThis);

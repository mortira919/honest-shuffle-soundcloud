/**
 * Smart Queue — real playback via HSPlayer (stream / widget).
 * No more "only navigate to track page".
 */
(function (global) {
  const Queue = {
    items: [],
    index: -1,
    playing: false,
    prebuffered: null,
    onChange: null,
  };

  function setQueue(tracks, startIndex = 0, opts = {}) {
    Queue.items = tracks.slice();
    Queue.index =
      tracks.length === 0
        ? -1
        : Math.min(Math.max(0, startIndex), tracks.length - 1);
    if (startIndex < 0) Queue.index = -1;
    if (!opts.keepPlaying) {
      Queue.playing = false;
    }
    Queue.prebuffered = null;
    emit();
  }

  function current() {
    if (Queue.index < 0 || Queue.index >= Queue.items.length) return null;
    return Queue.items[Queue.index];
  }

  function nextTrack() {
    if (Queue.index + 1 >= Queue.items.length) return null;
    return Queue.items[Queue.index + 1];
  }

  function emit() {
    Queue.onChange?.({
      items: Queue.items,
      index: Queue.index,
      current: current(),
      playing: Queue.playing,
    });
  }

  async function playAt(index) {
    if (index < 0 || index >= Queue.items.length) return;
    Queue.index = index;
    Queue.playing = true;
    Queue.prebuffered = null;
    const track = current();
    emit();

    try {
      // Pause native SC player so it doesn't fight us
      document.querySelectorAll("audio").forEach((a) => {
        if (a !== global.HSPlayer?.getAudio?.()) {
          try {
            a.pause();
          } catch {
            /* */
          }
        }
      });

      const result = await global.HSPlayer.playTrack(track);
      emit();
      return result;
    } catch (e) {
      console.error("[HS] playAt failed", e);
      global.HSPanel?.setStatus?.(`Не играет: ${e.message}`);
      Queue.playing = false;
      emit();
      // Try next track once if this one is blocked
      if (Queue.index + 1 < Queue.items.length) {
        global.HSPanel?.setStatus?.("Пробую следующий трек…");
        return playAt(Queue.index + 1);
      }
      throw e;
    }
  }

  async function playNext() {
    if (Queue.index + 1 >= Queue.items.length) {
      Queue.playing = false;
      emit();
      global.HSPanel?.setStatus?.("Очередь закончилась");
      return;
    }
    await playAt(Queue.index + 1);
  }

  async function start() {
    if (!Queue.items.length) return;
    await global.HSPlayer.unlock();
    // If index already valid from setQueue, play there; else 0
    const i = Queue.index >= 0 ? Queue.index : 0;
    await playAt(i);
  }

  async function maybePrebuffer(progressRatio) {
    if (progressRatio < 0.8) return;
    const next = nextTrack();
    if (!next || Queue.prebuffered === next.id) return;
    Queue.prebuffered = next.id;
    try {
      const url = await global.HSApi.getProgressiveStream(next);
      if (!url) return;
      fetch(url, { method: "GET", credentials: "include", mode: "cors" }).catch(
        () => {}
      );
    } catch {
      /* silent */
    }
  }

  // hooks from HSPlayer
  function __onTrackEnded() {
    if (Queue.playing) playNext();
  }

  function __onProgress(ratio) {
    maybePrebuffer(ratio);
  }

  function bindAudioProgress() {
    // kept for compatibility — real progress comes from HSPlayer
  }

  function getState() {
    return {
      items: Queue.items,
      index: Queue.index,
      current: current(),
      playing: Queue.playing,
      remaining: Math.max(0, Queue.items.length - Queue.index - 1),
    };
  }

  function setPlayingFlag(on) {
    Queue.playing = !!on;
    emit();
  }

  global.HSQueue = {
    setQueue,
    start,
    playNext,
    playAt,
    getState,
    bindAudioProgress,
    setPlayingFlag,
    __onTrackEnded,
    __onProgress,
    get items() {
      return Queue.items;
    },
    set onChange(fn) {
      Queue.onChange = fn;
    },
  };
})(typeof window !== "undefined" ? window : globalThis);

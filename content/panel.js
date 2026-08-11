/**
 * Floating panel UI for Honest Shuffle
 */
(function (global) {
  const IDS = {
    root: "hs-root",
    toggle: "hs-fab",
    panel: "hs-panel",
  };

  let cache = {
    tracks: [],
    filtered: [],
    status: "Готов",
    loading: false,
  };

  function el(tag, cls, html) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }

  function setStatus(text) {
    cache.status = text;
    const s = document.querySelector("#hs-status");
    if (s) s.textContent = text;
  }

  function getOptions() {
    return {
      hidePreviews: document.querySelector("#hs-hide-preview")?.checked ?? true,
      hideBlocked: document.querySelector("#hs-hide-blocked")?.checked ?? true,
      genre: document.querySelector("#hs-genre")?.value?.trim() || "",
      sort: document.querySelector("#hs-sort")?.value || "default",
    };
  }

  function recompute() {
    const opts = getOptions();
    const all = cache.tracks;
    let previewN = 0;
    let blockedN = 0;
    for (const t of all) {
      if (t.is_preview) previewN += 1;
      if (t.is_blocked || t.streamable === false) blockedN += 1;
    }
    cache.filtered = global.HSFilters.applyFilters(all, opts);
    const count = document.querySelector("#hs-count");
    if (count) {
      const hidden = all.length - cache.filtered.length;
      let hint = `${cache.filtered.length} из ${all.length} в shuffle`;
      if (hidden > 0) {
        const bits = [];
        if (opts.hidePreviews && previewN) bits.push(`превью ${previewN}`);
        if (opts.hideBlocked && blockedN) bits.push(`недоступны ${blockedN}`);
        if (opts.genre) bits.push(`фильтр «${opts.genre}»`);
        hint += hidden
          ? ` · скрыто ${hidden}${bits.length ? ` (${bits.join(", ")})` : ""}`
          : "";
      }
      count.textContent = hint;
    }
    const chips = document.querySelector("#hs-genre-chips");
    if (chips) {
      const genres = global.HSFilters.collectGenres(cache.tracks, 12);
      chips.innerHTML = "";
      for (const g of genres) {
        const b = el("button", "hs-chip", `${g.name}`);
        b.title = `${g.count}`;
        b.type = "button";
        b.addEventListener("click", () => {
          const input = document.querySelector("#hs-genre");
          if (input) input.value = g.name;
          recompute();
        });
        chips.appendChild(b);
      }
    }
  }

  async function loadList() {
    if (cache.loading) return;
    cache.loading = true;
    setStatus("Загрузка списка…");
    try {
      const { tracks, ctx } = await global.HSApi.fetchCurrentList((p) => {
        setStatus(`Загрузка… страница ${p.page}, уже ${p.count} треков`);
      });
      cache.tracks = tracks;
      recompute();
      const what =
        ctx.type === "likes"
          ? "лайки"
          : ctx.type === "playlist"
            ? "плейлист"
            : ctx.type;
      setStatus(`Готово: ${tracks.length} треков (${what})`);
    } catch (e) {
      setStatus(`Ошибка: ${e.message}`);
      throw e;
    } finally {
      cache.loading = false;
    }
  }

  function formatDuration(ms) {
    if (!ms || ms < 0) return "—";
    const s = Math.round(ms / 1000);
    const m = Math.floor(s / 60);
    const r = s % 60;
    if (m >= 60) {
      const h = Math.floor(m / 60);
      return `${h}:${String(m % 60).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
    }
    return `${m}:${String(r).padStart(2, "0")}`;
  }

  /**
   * Renders full shuffle queue. Windowed DOM for 1000+ tracks.
   */
  function renderQueue(state) {
    const listEl = document.getElementById("hs-queue-list");
    const metaEl = document.getElementById("hs-queue-meta");
    const emptyEl = document.getElementById("hs-queue-empty");
    if (!listEl || !metaEl) return;

    const st = state || global.HSQueue?.getState?.();
    if (!st || !st.items?.length) {
      metaEl.textContent = "Очередь пуста — нажми «Перемешать»";
      listEl.innerHTML = "";
      listEl.classList.add("hs-hidden");
      emptyEl?.classList.remove("hs-hidden");
      return;
    }

    emptyEl?.classList.add("hs-hidden");
    listEl.classList.remove("hs-hidden");

    const remaining = Math.max(0, st.items.length - st.index - 1);
    metaEl.textContent = `${st.index + 1} из ${st.items.length} · осталось ${remaining} · клик = включить`;

    // Virtual window: only paint ~viewport around current (±80 is plenty)
    const WINDOW = 120;
    const start = Math.max(0, st.index - 20);
    const end = Math.min(st.items.length, Math.max(start + WINDOW, st.index + 80));

    const frag = document.createDocumentFragment();

    if (start > 0) {
      const more = el(
        "div",
        "hs-queue-more",
        `▲ ещё ${start} выше — «К текущему» или листай`
      );
      frag.appendChild(more);
    }

    for (let i = start; i < end; i++) {
      const t = st.items[i];
      const row = el("button", "hs-queue-item");
      row.type = "button";
      row.dataset.index = String(i);
      if (i === st.index) row.classList.add("hs-queue-item--current");
      else if (i < st.index) row.classList.add("hs-queue-item--played");

      const num = el("span", "hs-queue-num", String(i + 1));
      const body = el("span", "hs-queue-body");
      const title = el(
        "span",
        "hs-queue-title",
        t.title || "Untitled"
      );
      const artist = el(
        "span",
        "hs-queue-artist",
        t.user?.username || "unknown"
      );
      body.appendChild(title);
      body.appendChild(artist);
      const dur = el("span", "hs-queue-dur", formatDuration(t.duration));

      row.appendChild(num);
      row.appendChild(body);
      row.appendChild(dur);

      row.addEventListener("click", () => {
        global.HSQueue.playAt(i).catch((e) => setStatus(e.message));
      });
      frag.appendChild(row);
    }

    if (end < st.items.length) {
      const more = el(
        "button",
        "hs-queue-more hs-queue-more--btn",
        `▼ показать все до ${st.items.length}`
      );
      more.type = "button";
      more.addEventListener("click", () => {
        renderQueueFull(st);
      });
      frag.appendChild(more);
    }

    listEl.innerHTML = "";
    listEl.appendChild(frag);

    // scroll current into view inside queue list
    const cur = listEl.querySelector(".hs-queue-item--current");
    if (cur) {
      cur.scrollIntoView({ block: "nearest" });
    }
  }

  /** Full list without windowing (for user request when list is huge). */
  function renderQueueFull(st) {
    const listEl = document.getElementById("hs-queue-list");
    if (!listEl || !st?.items?.length) return;
    listEl.innerHTML = "";
    const frag = document.createDocumentFragment();
    for (let i = 0; i < st.items.length; i++) {
      const t = st.items[i];
      const row = el("button", "hs-queue-item");
      row.type = "button";
      row.dataset.index = String(i);
      if (i === st.index) row.classList.add("hs-queue-item--current");
      else if (i < st.index) row.classList.add("hs-queue-item--played");
      const num = el("span", "hs-queue-num", String(i + 1));
      const body = el("span", "hs-queue-body");
      body.appendChild(el("span", "hs-queue-title", t.title || "Untitled"));
      body.appendChild(
        el("span", "hs-queue-artist", t.user?.username || "unknown")
      );
      row.appendChild(num);
      row.appendChild(body);
      row.appendChild(el("span", "hs-queue-dur", formatDuration(t.duration)));
      row.addEventListener("click", () => {
        global.HSQueue.playAt(i).catch((e) => setStatus(e.message));
      });
      frag.appendChild(row);
    }
    listEl.appendChild(frag);
    listEl.querySelector(".hs-queue-item--current")?.scrollIntoView({
      block: "center",
    });
  }

  function onQueueChange(st) {
    if (st?.current) {
      setStatus(
        `♪ ${st.index + 1} из ${st.items.length}: ${st.current.title}`
      );
    } else if (st?.items?.length === 0) {
      setStatus("Очередь пуста");
    }
    renderQueue(st);
  }

  async function runHonestShuffle() {
    try {
      await global.HSPlayer?.unlock?.();
      if (!cache.tracks.length) await loadList();
      recompute();
      const list = cache.filtered;
      if (!list.length) {
        setStatus("Нет треков после фильтров");
        return;
      }
      // Full playlist shuffle — entire list becomes ordered queue (not one random pick)
      const shuffled = global.HSShuffle.fisherYatesShuffle(list);
      global.HSQueue.setQueue(shuffled);
      setStatus(`Очередь: ${shuffled.length} треков, включаю…`);
      renderQueue(global.HSQueue.getState());
      await global.HSQueue.start();
      const st = global.HSQueue.getState();
      setStatus(
        `♪ ${st.index + 1} из ${st.items.length}: ${st.current?.title || "—"}`
      );
      renderQueue(st);
    } catch (e) {
      setStatus(`Ошибка перемешивания: ${e.message}`);
    }
  }

  async function runRelated(mode = "radio") {
    try {
      await global.HSPlayer?.unlock?.();
      const track =
        global.HSPlayer?.getCurrentTrack?.() ||
        global.HSQueue?.getState?.()?.current;
      if (!track?.id) {
        setStatus("Сначала включи трек (Перемешать или play)");
        return;
      }
      setStatus(
        mode === "radio"
          ? `Радио из «${track.title}»… ищу по всему SC`
          : `Ищу похожие на «${track.title}»…`
      );
      const r = await global.HSRelated.startFromRelated(track, mode);
      if (mode === "radio") {
        setStatus(`Радио: ${r.total} треков (1 своя + ${r.count} похожих)`);
      } else {
        setStatus(`+${r.count} похожих после текущего в очереди`);
      }
      renderQueue(global.HSQueue.getState());
    } catch (e) {
      setStatus(`Похожие: ${e.message}`);
    }
  }

  function buildEqUi(panel) {
    const box = panel.querySelector("#hs-eq-bands");
    if (!box || !global.HSAudio) return;
    box.innerHTML = "";
    for (const band of global.HSAudio.getBands()) {
      const col = el("div", "hs-eq-col");
      const lab = el("label", "hs-eq-lab", band.label);
      const range = document.createElement("input");
      range.type = "range";
      range.min = "-12";
      range.max = "12";
      range.step = "1";
      range.value = String(band.gain);
      range.dataset.band = band.id;
      range.className = "hs-eq-range";
      range.title = `${band.label}: ${band.gain} dB`;
      const val = el("span", "hs-eq-val", `${band.gain > 0 ? "+" : ""}${band.gain}`);
      range.addEventListener("input", async () => {
        const g = Number(range.value);
        global.HSAudio.setBand(band.id, g);
        val.textContent = `${g > 0 ? "+" : ""}${g}`;
        range.title = `${band.label}: ${g} dB`;
        await global.HSAudio.resumeCtx?.();
        if (global.HSAudio.needsGraph?.() && !global.HSAudio.getState?.()?.bound) {
          await global.HSAudio.enableGraph?.();
        }
      });
      col.appendChild(range);
      col.appendChild(val);
      col.appendChild(lab);
      box.appendChild(col);
    }
  }

  function syncEqSliders(panel) {
    if (!global.HSAudio) return;
    const bands = global.HSAudio.getBands();
    panel.querySelectorAll(".hs-eq-range").forEach((range) => {
      const b = bands.find((x) => x.id === range.dataset.band);
      if (!b) return;
      range.value = String(b.gain);
      const val = range.parentElement?.querySelector(".hs-eq-val");
      if (val) val.textContent = `${b.gain > 0 ? "+" : ""}${b.gain}`;
    });
  }

  async function unrollAll() {
    setStatus("Разворачиваю страницу…");
    const scroller =
      document.querySelector(".l-main") ||
      document.scrollingElement ||
      document.documentElement;

    let lastHeight = 0;
    let stable = 0;
    for (let i = 0; i < 80 && stable < 4; i++) {
      const h =
        scroller.scrollHeight || document.documentElement.scrollHeight;
      window.scrollTo(0, h);
      scroller.scrollTop = h;
      await new Promise((r) => setTimeout(r, 350));
      const nh =
        scroller.scrollHeight || document.documentElement.scrollHeight;
      if (nh === lastHeight) stable += 1;
      else {
        stable = 0;
        lastHeight = nh;
      }
      setStatus(`Разворачиваю… шаг ${i + 1}`);
    }
    window.scrollTo(0, 0);
    setStatus("Готово. Для полного списка лучше «Загрузить список».");
  }

  function hideBanners(on) {
    document.documentElement.classList.toggle("hs-hide-upsell", on);
  }

  function buildPanel() {
    if (document.getElementById(IDS.root)) return;

    const root = el("div", "hs-root");
    root.id = IDS.root;

    const fab = el("button", "hs-fab", "HS");
    fab.id = IDS.toggle;
    fab.type = "button";
    fab.title = "Честный Shuffle";

    const panel = el("div", "hs-panel hs-hidden");
    panel.id = IDS.panel;
    panel.innerHTML = `
      <header class="hs-header">
        <div>
          <div class="hs-brand">Честный Shuffle</div>
          <div class="hs-sub">Нормальный random для лайков и плейлистов</div>
        </div>
        <button type="button" class="hs-x" id="hs-close" aria-label="Закрыть">×</button>
      </header>

      <div class="hs-status" id="hs-status">Готов</div>
      <div class="hs-count" id="hs-count">—</div>

      <section class="hs-section">
        <div class="hs-row">
          <button type="button" class="hs-btn hs-primary" id="hs-shuffle" title="Загрузить список, перемешать и играть всю очередь">Перемешать</button>
          <button type="button" class="hs-btn" id="hs-load" title="Скачать полный список треков с SoundCloud">Загрузить список</button>
        </div>
        <div class="hs-row">
          <button type="button" class="hs-btn" id="hs-unroll" title="Прокрутить страницу вниз, чтобы подгрузить треки на экране">Развернуть всё</button>
          <button type="button" class="hs-btn" id="hs-next" title="Следующий трек в очереди">Далее ▶</button>
        </div>
        <div class="hs-row">
          <button type="button" class="hs-btn" id="hs-related" title="Найти похожие на всём SoundCloud и вставить после текущего">+ Похожие</button>
          <button type="button" class="hs-btn hs-btn-accent" id="hs-radio" title="Новая очередь: этот трек + похожие со всего SC">Радио ▶</button>
        </div>
      </section>

      <section class="hs-section hs-queue-section">
        <div class="hs-queue-head">
          <div>
            <div class="hs-label" style="margin:0">Очередь</div>
            <div class="hs-queue-meta" id="hs-queue-meta">Пусто — нажми «Перемешать»</div>
          </div>
          <div class="hs-queue-actions">
            <button type="button" class="hs-btn hs-btn-sm" id="hs-queue-jump" title="К текущему треку">◎</button>
            <button type="button" class="hs-btn hs-btn-sm" id="hs-queue-reshuffle" title="Перемешать только оставшиеся">↻</button>
            <button type="button" class="hs-btn hs-btn-sm" id="hs-queue-clear" title="Очистить очередь">✕</button>
          </div>
        </div>
        <div class="hs-queue-empty" id="hs-queue-empty">После «Перемешать» здесь будет весь список. «Радио» — похожие со всего SoundCloud, не только из лайков.</div>
        <div class="hs-queue-list hs-hidden" id="hs-queue-list"></div>
      </section>

      <section class="hs-section hs-mylist-section">
        <div class="hs-queue-head">
          <div>
            <div class="hs-label" style="margin:0">Мой список</div>
            <div class="hs-queue-meta" id="hs-mylist-meta">0 треков · сохраняется в браузере</div>
          </div>
        </div>
        <div class="hs-row">
          <button type="button" class="hs-btn" id="hs-mylist-add" title="Добавить сейчас играющий трек">+ Текущий</button>
          <button type="button" class="hs-btn" id="hs-mylist-add-queue" title="Добавить всю текущую очередь">+ Очередь</button>
        </div>
        <div class="hs-row">
          <button type="button" class="hs-btn hs-btn-accent" id="hs-mylist-play" title="Играть мой список с перемешиванием">▶ Shuffle список</button>
          <button type="button" class="hs-btn" id="hs-mylist-clear" title="Очистить мой список">Очистить</button>
        </div>
      </section>

      <section class="hs-section">
        <div class="hs-eq-head">
          <label class="hs-check" style="margin:0"><input type="checkbox" id="hs-eq-on" /> Эквалайзер</label>
          <select id="hs-eq-preset" class="hs-select hs-select-sm" title="Пресет">
            <option value="flat">Ровный</option>
            <option value="bass">Бас</option>
            <option value="vocal">Вокал</option>
            <option value="night">Ночь</option>
            <option value="punch">Панч</option>
            <option value="soft">Мягкий</option>
          </select>
        </div>
        <div class="hs-eq-bands" id="hs-eq-bands"></div>
        <p class="hs-eq-hint">Включай EQ, когда трек уже играет. Если стало тихо — сними галочку (звук вернётся). Пресет «Бас» и т.д. — после включения.</p>
      </section>

      <section class="hs-section">
        <label class="hs-label">Сортировка</label>
        <select id="hs-sort" class="hs-select">
          <option value="default">Как в лайках (по умолчанию)</option>
          <option value="oldest">Сначала старые</option>
          <option value="newest">Сначала новые</option>
          <option value="duration_asc">Короткие → длинные</option>
          <option value="duration_desc">Длинные → короткие</option>
          <option value="popularity">По популярности</option>
        </select>

        <label class="hs-check"><input type="checkbox" id="hs-hide-preview" checked /> Скрыть превью (~30 сек)</label>
        <label class="hs-check"><input type="checkbox" id="hs-hide-blocked" checked /> Скрыть недоступные / заблокированные</label>

        <label class="hs-label">Жанр / тег</label>
        <input id="hs-genre" class="hs-input" type="text" placeholder="Phonk, House, Lo-Fi…" />
        <div id="hs-genre-chips" class="hs-chips"></div>
      </section>

      <section class="hs-section">
        <div class="hs-row">
          <button type="button" class="hs-btn" id="hs-export-txt" title="Сохранить список ссылок в текстовый файл">Список .txt</button>
          <button type="button" class="hs-btn" id="hs-export-json" title="Сохранить список в JSON">Список .json</button>
        </div>
        <div class="hs-row">
          <button type="button" class="hs-btn" id="hs-export-ytdlp" title="Файл ссылок для скачивания через yt-dlp на ПК">Для yt-dlp</button>
          <button type="button" class="hs-btn" id="hs-copy-list" title="Скопировать весь список в буфер">Копировать список</button>
        </div>
        <div class="hs-row">
          <button type="button" class="hs-btn" id="hs-tunemy" title="Перенести музыку в Spotify и др. через TuneMyMusic">В другой сервис</button>
          <button type="button" class="hs-btn" id="hs-dl-current" title="Скачать сейчас играющий трек">⬇ Скачать</button>
        </div>
      </section>

      <section class="hs-section">
        <label class="hs-check"><input type="checkbox" id="hs-norm" /> Выровнять громкость</label>
        <label class="hs-check"><input type="checkbox" id="hs-hide-go" checked /> Скрыть рекламу Go+</label>
        <p class="hs-hotkeys">Shift+S — перемешать · Shift+D — скачать · Shift+L — ссылка · Shift+R — радио</p>
      </section>
    `;

    root.appendChild(fab);
    root.appendChild(panel);
    document.documentElement.appendChild(root);

    const toggle = () => panel.classList.toggle("hs-hidden");
    fab.addEventListener("click", toggle);
    panel.querySelector("#hs-close").addEventListener("click", () => panel.classList.add("hs-hidden"));

    panel.querySelector("#hs-shuffle").addEventListener("click", runHonestShuffle);
    panel.querySelector("#hs-load").addEventListener("click", () => loadList().catch(() => {}));
    panel.querySelector("#hs-unroll").addEventListener("click", () => unrollAll());
    panel.querySelector("#hs-next").addEventListener("click", () =>
      global.HSQueue.playNext().catch((e) => setStatus(e.message))
    );
    panel.querySelector("#hs-related")?.addEventListener("click", () =>
      runRelated("append")
    );
    panel.querySelector("#hs-radio")?.addEventListener("click", () =>
      runRelated("radio")
    );

    buildEqUi(panel);
    panel.querySelector("#hs-eq-on")?.addEventListener("change", async (e) => {
      const on = e.target.checked;
      setStatus(on ? "Включаю EQ…" : "Выключаю EQ…");
      const ok = await global.HSAudio?.setEqEnabled?.(on);
      if (on && ok === false) {
        e.target.checked = false;
      }
    });
    panel.querySelector("#hs-eq-preset")?.addEventListener("change", async (e) => {
      const box = panel.querySelector("#hs-eq-on");
      if (box && !box.checked) {
        box.checked = true;
        setStatus("Включаю EQ…");
        const ok = await global.HSAudio?.setEqEnabled?.(true);
        if (ok === false) {
          box.checked = false;
          return;
        }
      }
      global.HSAudio?.applyPreset?.(e.target.value);
      await global.HSAudio?.resumeCtx?.();
      syncEqSliders(panel);
    });

    // Band moves: ensure graph live
    panel.querySelector("#hs-eq-bands")?.addEventListener("input", async () => {
      await global.HSAudio?.resumeCtx?.();
    });

    panel.querySelector("#hs-queue-jump")?.addEventListener("click", () => {
      const st = global.HSQueue.getState();
      renderQueue(st);
      document
        .querySelector(".hs-queue-item--current")
        ?.scrollIntoView({ block: "center" });
    });

    panel.querySelector("#hs-queue-reshuffle")?.addEventListener("click", () => {
      const st = global.HSQueue.getState();
      if (!st.items.length) {
        setStatus("Нечего перемешивать");
        return;
      }
      // Keep already played order, reshuffle only remaining including current
      const head = st.items.slice(0, Math.max(0, st.index));
      const rest = global.HSShuffle.fisherYatesShuffle(st.items.slice(st.index));
      global.HSQueue.setQueue(head.concat(rest), head.length);
      setStatus(`Перемешано оставшееся: ${rest.length}`);
      renderQueue(global.HSQueue.getState());
      global.HSQueue.playAt(head.length).catch((e) => setStatus(e.message));
    });

    panel.querySelector("#hs-queue-clear")?.addEventListener("click", () => {
      global.HSQueue.setQueue([]);
      global.HSPlayer?.stop?.();
      setStatus("Очередь очищена");
      renderQueue(global.HSQueue.getState());
    });

    // Live updates when track changes
    global.HSQueue.onChange = onQueueChange;
    renderQueue(global.HSQueue.getState());

    ["#hs-sort", "#hs-hide-preview", "#hs-hide-blocked", "#hs-genre"].forEach((sel) => {
      panel.querySelector(sel)?.addEventListener("change", recompute);
      panel.querySelector(sel)?.addEventListener("input", recompute);
    });

    panel.querySelector("#hs-export-txt").addEventListener("click", async () => {
      if (!cache.tracks.length) await loadList();
      recompute();
      global.HSExport.downloadBlob(
        "soundcloud-likes.txt",
        global.HSExport.toTxt(cache.filtered)
      );
      setStatus("Сохранено: список.txt");
    });

    panel.querySelector("#hs-export-json").addEventListener("click", async () => {
      if (!cache.tracks.length) await loadList();
      recompute();
      global.HSExport.downloadBlob(
        "soundcloud-likes.json",
        global.HSExport.toJson(cache.filtered),
        "application/json"
      );
      setStatus("Сохранено: список.json");
    });

    panel.querySelector("#hs-export-ytdlp").addEventListener("click", async () => {
      if (!cache.tracks.length) await loadList();
      recompute();
      global.HSExport.downloadBlob(
        "soundcloud-ytdlp.txt",
        global.HSExport.toYtDlp(cache.filtered)
      );
      setStatus("Сохранено: файл для yt-dlp");
    });

    panel.querySelector("#hs-copy-list").addEventListener("click", async () => {
      if (!cache.tracks.length) await loadList();
      recompute();
      await global.HSExport.copyText(global.HSExport.toTxt(cache.filtered));
      setStatus("Список скопирован");
    });

    panel.querySelector("#hs-tunemy").addEventListener("click", async () => {
      if (!cache.tracks.length) await loadList();
      recompute();
      const hint = global.HSExport.tuneMyMusicHint(cache.filtered);
      await global.HSExport.copyText(hint.payload);
      window.open(hint.url, "_blank", "noopener");
      setStatus("Список скопирован — вставь на сайте переноса");
    });

    panel.querySelector("#hs-dl-current").addEventListener("click", async () => {
      try {
        setStatus("Скачиваю…");
        const r = await global.HSDownload.downloadCurrentFromPlayer();
        setStatus(`Скачано (${r.mode || "ok"}) → папка загрузок / HonestShuffle`);
      } catch (e) {
        setStatus(`Скачать: ${e.message}`);
      }
    });

    async function refreshMyListMeta() {
      const n = (await global.HSMyList?.count?.()) || 0;
      const el = document.getElementById("hs-mylist-meta");
      if (el) el.textContent = `${n} треков · сохраняется в браузере`;
    }

    panel.querySelector("#hs-mylist-add")?.addEventListener("click", async () => {
      try {
        const track =
          global.HSPlayer?.getCurrentTrack?.() ||
          global.HSQueue?.getState?.()?.current;
        if (!track) {
          setStatus("Нечего добавлять — включи трек");
          return;
        }
        const r = await global.HSMyList.addTrack(track);
        await refreshMyListMeta();
        setStatus(
          r.added
            ? `В мой список: ${track.title}`
            : `Уже в списке: ${track.title}`
        );
      } catch (e) {
        setStatus(e.message);
      }
    });

    panel.querySelector("#hs-mylist-add-queue")?.addEventListener("click", async () => {
      try {
        const items = global.HSQueue?.getState?.()?.items || [];
        if (!items.length) {
          setStatus("Очередь пуста");
          return;
        }
        const r = await global.HSMyList.addMany(items);
        await refreshMyListMeta();
        setStatus(`В мой список +${r.added} (всего ${r.list.length})`);
      } catch (e) {
        setStatus(e.message);
      }
    });

    panel.querySelector("#hs-mylist-play")?.addEventListener("click", async () => {
      try {
        setStatus("Гружу мой список…");
        await global.HSPlayer?.unlock?.();
        const r = await global.HSMyList.playList(true);
        setStatus(`Мой список: ${r.count} треков, shuffle`);
        renderQueue(global.HSQueue.getState());
      } catch (e) {
        setStatus(e.message);
      }
    });

    panel.querySelector("#hs-mylist-clear")?.addEventListener("click", async () => {
      await global.HSMyList.clear();
      await refreshMyListMeta();
      setStatus("Мой список очищен");
    });

    refreshMyListMeta();

    panel.querySelector("#hs-norm").addEventListener("change", (e) => {
      global.HSAudio?.attachToPlayerAudio?.();
      global.HSNormalize.setEnabled(e.target.checked);
    });

    panel.querySelector("#hs-hide-go").addEventListener("change", (e) => {
      hideBanners(e.target.checked);
      chrome.storage.local.set({ hs_hide_go: e.target.checked });
    });

    hideBanners(true);
    chrome.storage.local.get("hs_hide_go", (d) => {
      const on = d.hs_hide_go !== false;
      const cb = panel.querySelector("#hs-hide-go");
      if (cb) cb.checked = on;
      hideBanners(on);
    });
  }

  function enhanceTrackRows() {
    const nodes = document.querySelectorAll(
      ".soundList__item, .sound, .trackItem, .searchList__item"
    );
    nodes.forEach((row) => {
      if (row.dataset.hsEnhanced) return;
      const titleLink =
        row.querySelector(".soundTitle__title") ||
        row.querySelector('a[href*="/"][class*="title"]') ||
        row.querySelector("a.trackItem__trackTitle") ||
        row.querySelector("a[href]");
      if (!titleLink?.href) return;
      if (!/soundcloud\.com\/[^/]+\/[^/]+/.test(titleLink.href)) return;
      row.dataset.hsEnhanced = "1";

      const actions = el("div", "hs-inline-actions");
      const mk = (label, title, fn) => {
        const b = el("button", "hs-inline-btn", label);
        b.type = "button";
        b.title = title;
        b.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          fn();
        });
        return b;
      };

      const fakeTrack = {
        title: titleLink.textContent?.trim() || "",
        user: { username: "" },
        permalink_url: titleLink.href.split("?")[0],
      };
      const userLink = row.querySelector(".soundTitle__username, a.soundTitle__usernameText");
      if (userLink) fakeTrack.user.username = userLink.textContent.trim();

      actions.appendChild(
        mk("⬇", "Скачать трек", async () => {
          try {
            const resolved = await global.HSApi.apiGet("/resolve", {
              url: fakeTrack.permalink_url,
            });
            const track = await global.HSApi.getTrack(resolved.id);
            await global.HSDownload.downloadTrack(track);
            setStatus(`Скачано: ${track.title}`);
          } catch (e) {
            setStatus(e.message);
          }
        })
      );
      actions.appendChild(
        mk("♫", "Найти в Spotify", () => {
          window.open(global.HSExport.spotifySearchUrl(fakeTrack), "_blank", "noopener");
        })
      );
      actions.appendChild(
        mk("▶", "Найти на YouTube", () => {
          window.open(global.HSExport.youtubeSearchUrl(fakeTrack), "_blank", "noopener");
        })
      );

      const mount =
        row.querySelector(".sound__soundActions, .soundActions") || titleLink.parentElement;
      mount?.appendChild(actions);
    });
  }

  global.HSPanel = {
    buildPanel,
    enhanceTrackRows,
    runHonestShuffle,
    runRelated,
    loadList,
    setStatus,
    renderQueue,
    getCache: () => cache,
  };
})(typeof window !== "undefined" ? window : globalThis);

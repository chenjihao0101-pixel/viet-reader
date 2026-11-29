/* ==========================================================================
   越读 · Việt Đọc
   A zero-dependency, offline-first Vietnamese graded-reader.
   ========================================================================== */
(function () {
  "use strict";

  /* ----------------------------------------------------------------------
     Data & constants
     ---------------------------------------------------------------------- */

  const ARTICLES = Array.isArray(window.VI_ARTICLES) ? window.VI_ARTICLES : [];
  const LEXICON_RAW = window.VI_LEXICON || {};
  const AUDIO_MANIFEST = window.VI_AUDIO || { terms: {}, sentences: {} };
  const ARTICLE_TIMINGS = AUDIO_MANIFEST.articleTimings || {};

  const norm = (s) => String(s || "").normalize("NFC").trim().toLowerCase();
  const fold = (s) =>
    String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/gi, "d")
      .toLowerCase();
  const LEXICON = {};
  Object.keys(LEXICON_RAW).forEach((key) => {
    LEXICON[norm(key)] = LEXICON_RAW[key];
  });

  const BY_ID = new Map(ARTICLES.map((a) => [a.id, a]));
  const LEVELS = ["ALL", "A1", "A2", "B1", "B2"];
  const LEVEL_LABEL = { ALL: "全部", A1: "A1", A2: "A2", B1: "B1", B2: "B2" };
  const RATES = [0.75, 0.9, 1, 1.15, 1.3];
  const BOX_DAYS = { 1: 0, 2: 1, 3: 2, 4: 4, 5: 7, 6: 15 };

  const STORAGE = {
    settings: "viendoc.settings.v1",
    progress: "viendoc.progress.v1",
    words: "viendoc.words.v1",
    stats: "viendoc.stats.v1",
  };

  const DEFAULT_SETTINGS = {
    showZh: true,
    autoSpeak: true,
    readerMode: "study",
    mode: "word",
    fontScale: 1,
    rate: 1,
    theme: "light",
  };

  /* ----------------------------------------------------------------------
     Tiny helpers
     ---------------------------------------------------------------------- */

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  const ESC_MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  const esc = (value) => String(value == null ? "" : value).replace(/[&<>"']/g, (m) => ESC_MAP[m]);

  const cssEscape = (value) =>
    window.CSS && CSS.escape ? CSS.escape(value) : String(value).replace(/["\\]/g, "\\$&");

  const pad2 = (n) => String(n).padStart(2, "0");

  const dayKey = (date) => {
    const d = date ? new Date(date) : new Date();
    return d.toLocaleDateString("en-CA");
  };

  const readJSON = (key, fallback) => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed == null ? fallback : parsed;
    } catch (err) {
      return fallback;
    }
  };

  const writeJSON = (key, value) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (err) {
      /* storage may be unavailable (private mode / file:// restrictions) */
    }
  };

  let settings = Object.assign({}, DEFAULT_SETTINGS, readJSON(STORAGE.settings, {}));
  let progress = readJSON(STORAGE.progress, {});
  const storedWords = readJSON(STORAGE.words, []);
  let words = Array.isArray(storedWords) ? storedWords : [];
  let stats = Object.assign({ streak: 0, lastDay: null }, readJSON(STORAGE.stats, {}));

  if (!["word", "phrase"].includes(settings.mode)) settings.mode = "word";
  if (!["study", "reading"].includes(settings.readerMode)) settings.readerMode = "study";
  if (!["light", "dark", "auto"].includes(settings.theme)) settings.theme = "light";
  settings.fontScale = Math.min(1.35, Math.max(0.85, Number(settings.fontScale) || 1));
  settings.rate = RATES.includes(Number(settings.rate)) ? Number(settings.rate) : 1;

  const saveSettings = () => writeJSON(STORAGE.settings, settings);
  const saveProgress = () => writeJSON(STORAGE.progress, progress);
  const saveWords = () => writeJSON(STORAGE.words, words);
  const saveStats = () => writeJSON(STORAGE.stats, stats);

  const isSaved = (term) => words.some((w) => w.term === term);
  const wordFor = (term) => words.find((w) => w.term === term);

  const completedCount = () => Object.values(progress).filter((p) => p && p.done).length;

  function progressRatio(article, p) {
    if (!p) return 0;
    if (p.done) return 1;
    const studyRatio = (p.seen || 0) / Math.max(1, article.sentences.length);
    return Math.min(1, Math.max(studyRatio, p.readPct || 0));
  }

  const readMinutes = () =>
    ARTICLES.reduce((sum, a) => {
      const p = progress[a.id];
      if (!p) return sum;
      return sum + a.minutes * progressRatio(a, p);
    }, 0);

  const dueWords = () => {
    const now = Date.now();
    return words.filter((w) => (w.due || 0) <= now);
  };

  const continueArticle = () => {
    const entries = Object.keys(progress)
      .filter((id) => BY_ID.has(id) && progress[id] && progress[id].updatedAt)
      .sort((a, b) => (progress[b].updatedAt || 0) - (progress[a].updatedAt || 0));
    for (const id of entries) {
      if (!progress[id].done) return BY_ID.get(id);
    }
    if (entries.length) return BY_ID.get(entries[0]);
    return ARTICLES[0];
  };

  function toast(message) {
    const el = $("#toast");
    if (!el) return;
    el.textContent = message;
    el.classList.add("is-visible");
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => el.classList.remove("is-visible"), 2600);
  }

  function touchStreak() {
    const today = dayKey();
    if (stats.lastDay === today) return;
    const yesterday = dayKey(Date.now() - 86400000);
    stats.streak = stats.lastDay === yesterday ? (stats.streak || 0) + 1 : 1;
    stats.lastDay = today;
    saveStats();
  }

  function applyTheme() {
    const dark =
      settings.theme === "dark" ||
      (settings.theme === "auto" && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", dark ? "#171a16" : "#F6F1E8");
  }

  function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  /* ----------------------------------------------------------------------
     Icons
     ---------------------------------------------------------------------- */

  const ICONS = {
    book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H20"/></svg>',
    bookmark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V21l-6-3.8L6 21z"/></svg>',
    bookmarkFilled: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V21l-6-3.8L6 21z"/></svg>',
    cards: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="7" width="13" height="14" rx="2"/><path d="M8 3h11a2 2 0 0 1 2 2v12"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M5 21a7 7 0 0 1 14 0"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
    volume: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5v5h3.5L13 19V5L7.5 9.5z" fill="currentColor" stroke="none"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/><path d="M19 6a8.5 8.5 0 0 1 0 12"/></svg>',
    arrowLeft: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="m11 18-6-6 6-6"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></svg>',
    flame: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3c.6 3.6-2.2 4.8-2.2 7.4 0 1.2.7 2.2 1.7 2.7-.3-2 .8-3.4 2.1-4.6 1.8 2 3.4 4 3.4 6.7A5.9 5.9 0 0 1 12 21a6 6 0 0 1-6-6c0-3.8 3-7.3 6-12z"/></svg>',
    moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 15.2A8.5 8.5 0 0 1 8.8 4 8.5 8.5 0 1 0 20 15.2z"/></svg>',
    sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/></svg>',
    globe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/></svg>',
    download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M4 20h16"/></svg>',
    spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/></svg>',
    headphones: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="13" width="4" height="7" rx="1.5"/><rect x="17" y="13" width="4" height="7" rx="1.5"/></svg>',
  };

  const icon = (name) => ICONS[name] || "";

  /* ----------------------------------------------------------------------
     Audio engine
     ---------------------------------------------------------------------- */

  const audioEl = new Audio();
  audioEl.preload = "auto";
  if ("preservesPitch" in audioEl) audioEl.preservesPitch = true;

  let audio = { article: null, index: 0, queue: false, playing: false, tts: false, kind: null };
  let audioToken = 0;
  let playerTimer = null;
  let lastFocus = null;
  let viVoice = null;

  const sfx = new Audio();
  if ("preservesPitch" in sfx) sfx.preservesPitch = true;

  function pickVoice() {
    if (!("speechSynthesis" in window)) return;
    const voices = speechSynthesis.getVoices();
    viVoice = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith("vi")) || null;
  }

  if ("speechSynthesis" in window) {
    speechSynthesis.addEventListener("voiceschanged", pickVoice);
    pickVoice();
  }

  function sentenceSrc(article, index) {
    const key = `${article.id}/${pad2(index)}`;
    if (AUDIO_MANIFEST.sentences && AUDIO_MANIFEST.sentences[key]) return AUDIO_MANIFEST.sentences[key];
    return `audio/sentences/${article.id}/${pad2(index)}.mp3`;
  }

  function articleSrc(article) {
    if (AUDIO_MANIFEST.articles && AUDIO_MANIFEST.articles[article.id]) return AUDIO_MANIFEST.articles[article.id];
    return `audio/articles/${article.id}.mp3`;
  }

  function termSrc(term) {
    const key = norm(term);
    return (AUDIO_MANIFEST.terms && AUDIO_MANIFEST.terms[key]) || null;
  }

  function speakText(text, rate, onEnd) {
    if (!("speechSynthesis" in window)) {
      toast("当前浏览器不支持语音合成。");
      if (onEnd) onEnd();
      return false;
    }
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "vi-VN";
      u.rate = Math.max(0.6, Math.min(1.4, rate || 1));
      if (viVoice) u.voice = viVoice;
      if (onEnd) {
        u.onend = onEnd;
        u.onerror = onEnd;
      }
      speechSynthesis.speak(u);
      return true;
    } catch (err) {
      if (onEnd) onEnd();
      return false;
    }
  }

  function playTerm(term, text, button) {
    const key = norm(term);
    const src = termSrc(key);
    const label = text || term;
    if (button) {
      button.classList.add("is-playing");
      setTimeout(() => button.classList.remove("is-playing"), 1400);
    }
    if (src) {
      try {
        sfx.pause();
        sfx.currentTime = 0;
        sfx.src = src;
        sfx.playbackRate = Math.min(1.3, Math.max(0.7, settings.rate));
        const p = sfx.play();
        if (p && p.catch) p.catch(() => speakText(label, settings.rate));
      } catch (err) {
        speakText(label, settings.rate);
      }
      return;
    }
    if (!viVoice) {
      toast("这个发音文件还没生成，浏览器也没有越南语语音。");
      return;
    }
    speakText(label, settings.rate);
  }

  function setActiveSentence(article, index, scroll) {
    $$(".sentence").forEach((el) => {
      const active = el.dataset.article === article.id && Number(el.dataset.index) === index;
      el.classList.toggle("is-playing", active);
      if (active) el.setAttribute("aria-current", "true");
      else el.removeAttribute("aria-current");
    });
    if (scroll && article) {
      const el = document.querySelector(
        `.sentence[data-article="${cssEscape(article.id)}"][data-index="${index}"]`
      );
      if (el) {
        const rect = el.getBoundingClientRect();
        if (rect.top < 80 || rect.bottom > window.innerHeight - 110) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }
    }
  }

  function setReadingActive(index, scroll) {
    let current = null;
    $$(".reading-sentence").forEach((el) => {
      const active = Number(el.dataset.index) === index;
      el.classList.toggle("is-playing", active);
      if (active) current = el;
    });
    if (current && scroll) {
      const rect = current.getBoundingClientRect();
      if (rect.top < 120 || rect.bottom > window.innerHeight - 120) {
        current.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
  }

  function clearReadingActive() {
    $$(".reading-sentence.is-playing").forEach((el) => el.classList.remove("is-playing"));
  }

  function articleSentenceIndex(article, time) {
    const timing = ARTICLE_TIMINGS[article.id];
    if (!timing || !timing.sentences || !timing.sentences.length) return -1;
    const sentences = timing.sentences;
    for (let i = 0; i < sentences.length; i++) {
      if (time < sentences[i].end || i === sentences.length - 1) return i;
    }
    return sentences.length - 1;
  }

  function updatePlayerUI() {
    const player = $("#player");
    if (!player) return;
    if (!audio.article) {
      player.hidden = true;
      document.body.classList.remove("has-player");
      const prev = $("#player-prev");
      const next = $("#player-next");
      if (prev) prev.style.visibility = "";
      if (next) next.style.visibility = "";
      const playAll = $(".btn-play-all");
      if (playAll) {
        playAll.innerHTML = `${icon("play")}<span>播放全文</span>`;
        playAll.setAttribute("aria-label", "播放全文");
      }
      return;
    }
    const total = audio.article.sentences.length;
    const isArticle = audio.kind === "article";
    player.hidden = false;
    player.classList.toggle("is-paused", !audio.playing);
    player.classList.toggle("is-article", isArticle);
    document.body.classList.add("has-player");
    const compact = window.matchMedia && window.matchMedia("(max-width: 520px)").matches;
    let label;
    if (isArticle) {
      const hasTiming = Boolean(ARTICLE_TIMINGS[audio.article.id]);
      const position = hasTiming ? `第 ${audio.index + 1} / ${total} 句` : "";
      label = compact
        ? hasTiming
          ? position
          : "全文朗读"
        : `${audio.playing ? "正在朗读全文" : "全文已暂停"}${position ? ` · ${position}` : ""}`;
    } else {
      label = compact
        ? `第 ${audio.index + 1} / ${total} 句`
        : `${audio.playing ? "正在播放" : "已暂停"} · 第 ${audio.index + 1} / ${total} 句`;
    }
    setText("player-kicker", label);
    setText("player-title", audio.article.title);
    setText("player-speed", `${settings.rate}×`);
    const prev = $("#player-prev");
    const next = $("#player-next");
    if (prev) prev.style.visibility = isArticle ? "hidden" : "";
    if (next) next.style.visibility = isArticle ? "hidden" : "";
    const playAll = $(".btn-play-all");
    if (playAll) {
      const fullPlayback = isArticle || audio.queue;
      const label = fullPlayback ? (audio.playing ? "暂停全文" : "继续全文") : "播放全文";
      playAll.innerHTML = `${icon(fullPlayback && audio.playing ? "pause" : "play")}<span>${label}</span>`;
      playAll.setAttribute("aria-label", label);
    }
    const toggle = $("#player-toggle");
    if (toggle) toggle.setAttribute("aria-label", audio.playing ? "暂停" : "继续播放");
  }

  function markSeen(article, index) {
    const p = progress[article.id] || { seen: 0, done: false, updatedAt: 0 };
    p.seen = Math.max(p.seen || 0, index + 1);
    p.updatedAt = Date.now();
    progress[article.id] = p;
    saveProgress();
    updateReaderProgress(article);
  }

  function updateReaderProgress(article) {
    const bar = $("#reader-progress");
    if (!bar || !article) return;
    const p = progress[article.id] || {};
    const pct = p.done ? 100 : Math.min(100, Math.round(progressRatio(article, p) * 100));
    bar.style.width = `${pct}%`;
  }

  function completeArticle(article, fromAudio) {
    if (!article) return;
    const p = progress[article.id] || { seen: 0 };
    p.done = true;
    p.seen = article.sentences.length;
    p.readPct = 1;
    p.updatedAt = Date.now();
    progress[article.id] = p;
    saveProgress();
    updateReaderProgress(article);
    const finish = $("#finish-btn");
    if (finish) {
      finish.textContent = "已完成 ✓";
      finish.classList.add("is-done");
    }
    touchStreak();
    const reading = settings.readerMode === "reading";
    toast(fromAudio ? "全文听完，进度已记录 🎧" : reading ? "完成阅读，明天见 🌿" : "完成学习，明天见 🌿");
  }

  function handleClipEnd() {
    if (!audio.article) return;
    audio.playing = false;
    if (audio.kind === "article") {
      const finished = audio.article;
      stopPlayer(true);
      completeArticle(finished, true);
      return;
    }
    if (audio.queue) {
      const next = audio.index + 1;
      if (next < audio.article.sentences.length) {
        clearTimeout(playerTimer);
        playerTimer = setTimeout(() => {
          if (audio.article && audio.queue) playSentenceAt(audio.article, next, { queue: true, scroll: true });
        }, 430);
      } else {
        const finished = audio.article;
        stopPlayer(true);
        completeArticle(finished, true);
      }
    } else {
      updatePlayerUI();
    }
  }

  function noteReadingProgress(article, pct) {
    if (!article) return;
    const p = progress[article.id] || { seen: 0, done: false, updatedAt: 0 };
    p.readPct = Math.max(p.readPct || 0, Math.min(0.98, Math.max(0.02, pct || 0.02)));
    p.updatedAt = Date.now();
    progress[article.id] = p;
    saveProgress();
    updateReaderProgress(article);
  }

  function updateReadingScroll() {
    if (currentScreen !== "read" || settings.readerMode !== "reading" || !currentArticle) return;
    const body = $("#reading-body");
    if (!body) return;
    const rect = body.getBoundingClientRect();
    const total = Math.max(1, body.offsetHeight - window.innerHeight + 280);
    const travelled = Math.max(0, -rect.top + 180);
    const pct = Math.min(0.98, Math.max(0.02, travelled / total));
    const p = progress[currentArticle.id] || {};
    if (pct > (p.readPct || 0) + 0.008) {
      noteReadingProgress(currentArticle, pct);
    }
  }

  let readingScrollRaf = 0;
  window.addEventListener(
    "scroll",
    () => {
      if (readingScrollRaf) return;
      readingScrollRaf = requestAnimationFrame(() => {
        readingScrollRaf = 0;
        updateReadingScroll();
      });
    },
    { passive: true }
  );

  function fallbackCurrent() {
    if (!audio.article || audio.tts) return;
    audio.tts = true;
    const text =
      audio.kind === "article"
        ? audio.article.sentences.map((s) => s.vi).join(" ")
        : audio.article.sentences[audio.index].vi;
    const spoken = speakText(text, settings.rate, handleClipEnd);
    if (!spoken) {
      stopPlayer(true);
      toast("这段音频暂时找不到。");
    }
  }

  audioEl.addEventListener("error", fallbackCurrent);

  function playSentenceAt(article, index, opts) {
    const options = opts || {};
    if (!article || index < 0 || index >= article.sentences.length) {
      stopPlayer(true);
      return;
    }
    const token = ++audioToken;
    clearTimeout(playerTimer);
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    audioEl.pause();
    audio = {
      article,
      index,
      queue: Boolean(options.queue),
      playing: true,
      tts: false,
      kind: "sentence",
    };
    markSeen(article, index);
    setActiveSentence(article, index, options.scroll !== false);
    updatePlayerUI();
    const progressBar = $("#player-progress");
    if (progressBar) progressBar.style.width = "0%";
    const src = sentenceSrc(article, index);
    audioEl.src = src;
    audioEl.playbackRate = settings.rate;
    audioEl.currentTime = 0;
    const promise = audioEl.play();
    if (promise && promise.catch) {
      promise.catch(() => {
        if (token !== audioToken) return;
        fallbackCurrent();
      });
    }
  }

  function playArticleAudio(article) {
    if (!article) return;
    const token = ++audioToken;
    clearTimeout(playerTimer);
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    audioEl.pause();
    audio = {
      article,
      index: 0,
      queue: false,
      playing: true,
      tts: false,
      kind: "article",
    };
    $$(".sentence.is-playing").forEach((el) => {
      el.classList.remove("is-playing");
      el.removeAttribute("aria-current");
    });
    if (ARTICLE_TIMINGS[article.id]) setReadingActive(0, false);
    else clearReadingActive();
    noteReadingProgress(article, 0.02);
    updatePlayerUI();
    const progressBar = $("#player-progress");
    if (progressBar) progressBar.style.width = "0%";
    audioEl.src = articleSrc(article);
    audioEl.playbackRate = settings.rate;
    audioEl.currentTime = 0;
    const promise = audioEl.play();
    if (promise && promise.catch) {
      promise.catch(() => {
        if (token !== audioToken) return;
        fallbackCurrent();
      });
    }
  }

  function toggleAudio() {
    if (!audio.article) return;
    if (audio.playing) {
      audio.playing = false;
      clearTimeout(playerTimer);
      playerTimer = null;
      if (audio.tts) speechSynthesis.pause();
      else audioEl.pause();
    } else {
      audio.playing = true;
      if (audio.tts) {
        if (speechSynthesis.paused) speechSynthesis.resume();
        else {
          audio.tts = false;
          if (audio.kind === "article") playArticleAudio(audio.article);
          else playSentenceAt(audio.article, audio.index, { queue: audio.queue });
          return;
        }
      } else {
        const p = audioEl.play();
        if (p && p.catch) p.catch(() => {});
      }
    }
    updatePlayerUI();
  }

  function stopPlayer(hide) {
    clearTimeout(playerTimer);
    playerTimer = null;
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    try {
      sfx.pause();
      sfx.removeAttribute("src");
      audioEl.pause();
      audioEl.removeAttribute("src");
      audioEl.load();
    } catch (err) {
      /* noop */
    }
    audio = { article: null, index: 0, queue: false, playing: false, tts: false, kind: null };
    $$(".sentence.is-playing").forEach((el) => {
      el.classList.remove("is-playing");
      el.removeAttribute("aria-current");
    });
    clearReadingActive();
    updatePlayerUI();
    if (hide) {
      const player = $("#player");
      if (player) player.hidden = true;
      document.body.classList.remove("has-player");
    }
  }

  function stepSentence(delta) {
    if (!audio.article || audio.kind === "article") return;
    const next = audio.index + delta;
    if (next < 0) return;
    if (next >= audio.article.sentences.length) {
      const finished = audio.article;
      stopPlayer(true);
      completeArticle(finished, true);
      return;
    }
    playSentenceAt(audio.article, next, { queue: audio.queue, scroll: true });
  }

  audioEl.addEventListener("ended", handleClipEnd);
  audioEl.addEventListener("timeupdate", () => {
    const bar = $("#player-progress");
    if (bar && audioEl.duration && isFinite(audioEl.duration)) {
      bar.style.width = `${Math.min(100, (audioEl.currentTime / audioEl.duration) * 100)}%`;
    }
    if (audio.kind === "article" && audio.article) {
      const idx = articleSentenceIndex(audio.article, audioEl.currentTime);
      if (idx >= 0 && idx !== audio.index) {
        audio.index = idx;
        setReadingActive(idx, true);
        updatePlayerUI();
        noteReadingProgress(audio.article, Math.min(0.98, (idx + 1) / audio.article.sentences.length));
      }
    }
  });
  audioEl.addEventListener("play", () => {
    audio.playing = true;
    updatePlayerUI();
  });

  /* ----------------------------------------------------------------------
     Progress / vocabulary mutations
     ---------------------------------------------------------------------- */

  function toggleSavedCard(card) {
    const index = words.findIndex((w) => w.term === card.term);
    if (index >= 0) {
      words.splice(index, 1);
      saveWords();
      updateSavedMarkers(card.term);
      toast("已从生词本移除");
      return false;
    }
    words.unshift({
      term: card.term,
      text: card.text || card.term,
      zh: card.zh || "（暂无释义）",
      pos: card.pos || "词语",
      level: card.level || "",
      articleId: card.articleId || "",
      articleTitle: card.articleTitle || "",
      sentenceVi: card.sentenceVi || "",
      sentenceZh: card.sentenceZh || "",
      addedAt: Date.now(),
      due: Date.now(),
      box: 1,
      reviews: 0,
    });
    saveWords();
    updateSavedMarkers(card.term);
    toast("已加入生词本，可在「复习」中巩固");
    return true;
  }

  function updateSavedMarkers(term) {
    const saved = isSaved(term);
    $$('.tok[data-term="' + cssEscape(term) + '"]').forEach((el) => el.classList.toggle("is-saved", saved));
    $$('[data-action="save-gloss"][data-term="' + cssEscape(term) + '"]').forEach((el) => {
      el.classList.toggle("is-saved", saved);
      el.innerHTML = saved ? icon("bookmarkFilled") : icon("bookmark");
      el.setAttribute("aria-label", saved ? "已收藏" : "加入生词本");
    });
    const sheetBtn = $('[data-action="save-current"]');
    if (sheetBtn && activeCard && activeCard.term === term) {
      sheetBtn.classList.toggle("is-saved", saved);
      sheetBtn.textContent = saved ? "已收藏 ✓" : "加入生词本";
      sheetBtn.setAttribute("aria-pressed", String(saved));
    }
  }

  function gradeWord(word, grade) {
    if (!word) return;
    word.reviews = (word.reviews || 0) + 1;
    word.lastReview = Date.now();
    if (grade === "forgot") {
      word.box = 1;
      word.due = Date.now() + 10 * 60 * 1000;
    } else if (grade === "hard") {
      word.box = Math.max(1, word.box || 1);
      word.due = Date.now() + 86400000;
    } else {
      word.box = Math.min(6, (word.box || 1) + 1);
      word.due = Date.now() + (BOX_DAYS[word.box] || 15) * 86400000;
    }
    saveWords();
  }

  /* ----------------------------------------------------------------------
     Routing
     ---------------------------------------------------------------------- */

  let currentScreen = null;
  let currentArticle = null;
  let activeCard = null;
  let lessonTab = "nouns";
  let libraryFilter = { level: "ALL", q: "" };
  let vocabFilter = "all";
  let vocabQuery = "";
  let review = null;

  function route() {
    const raw = location.hash.replace(/^#\/?/, "");
    const parts = raw.split("/");
    return { screen: parts[0] || "library", id: parts[1] || "" };
  }

  function render() {
    const r = route();
    const screen = r.screen;
    const isNewScreen = screen !== currentScreen;
    if (isNewScreen) {
      closeSheet(true);
      closeModal(true);
      document.body.classList.remove("no-scroll");
      stopPlayer(true);
      window.scrollTo({ top: 0, behavior: "auto" });
    }
    currentScreen = screen;
    if (screen !== "read") currentArticle = null;
    if (screen !== "read") document.title = "越读 · Việt Đọc — 用故事读懂越南语";
    document.body.dataset.screen = screen === "read" ? "reader" : "page";

    if (screen === "library") renderLibrary();
    else if (screen === "read") renderReader(r.id);
    else if (screen === "vocab") renderVocab();
    else if (screen === "review") renderReview();
    else if (screen === "profile") renderProfile();
    else renderNotFound();
    updateTabbar(screen);
  }

  function updateTabbar(screen) {
    $$(".tabbar a").forEach((a) => {
      a.classList.toggle("is-active", a.dataset.tab === screen);
    });
  }

  /* ----------------------------------------------------------------------
     Shared shell
     ---------------------------------------------------------------------- */

  function topbar(active) {
    const streak = stats.streak || 0;
    const themeIcon = document.documentElement.dataset.theme === "dark" ? "sun" : "moon";
    return `
      <header class="topbar">
        <a class="brand" href="#/library" aria-label="越读首页">
          <span class="brand-mark">Đ</span>
          <span class="brand-text">
            <span class="brand-name">越读</span>
            <span class="brand-sub">VIỆT ĐỌC</span>
          </span>
        </a>
        <nav class="nav" aria-label="主导航">
          ${navItem("#/library", "library", "图书馆", active)}
          ${navItem("#/vocab", "vocab", "生词本", active)}
          ${navItem("#/review", "review", "复习", active)}
          ${navItem("#/profile", "profile", "我的", active)}
        </nav>
        <div class="top-actions">
          <span class="streak-pill" title="连续学习天数"><span class="flame">🔥</span>${streak} 天</span>
          <button class="icon-btn" data-action="toggle-theme" aria-label="切换深色模式" title="切换深色模式">${icon(themeIcon)}</button>
        </div>
      </header>`;
  }

  function navItem(href, key, label, active) {
    return `<a href="${href}" class="${active === key ? "is-active" : ""}">${label}</a>`;
  }

  function tabbar(active) {
    return `
      <nav class="tabbar" aria-label="底部导航">
        <a href="#/library" data-tab="library" class="${active === "library" ? "is-active" : ""}">${icon("book")}<span>图书馆</span></a>
        <a href="#/vocab" data-tab="vocab" class="${active === "vocab" ? "is-active" : ""}">${icon("bookmark")}<span>生词本</span></a>
        <a href="#/review" data-tab="review" class="${active === "review" ? "is-active" : ""}">${icon("cards")}<span>复习</span></a>
        <a href="#/profile" data-tab="profile" class="${active === "profile" ? "is-active" : ""}">${icon("user")}<span>我的</span></a>
      </nav>`;
  }

  /* ----------------------------------------------------------------------
     Library
     ---------------------------------------------------------------------- */

  function renderLibrary() {
    const art = continueArticle();
    const done = completedCount();
    const due = dueWords().length;
    const started =
      art && progress[art.id] && ((progress[art.id].seen || 0) > 0 || (progress[art.id].readPct || 0) > 0);
    const cards = ARTICLES.map(cardHTML).join("");
    const counts = LEVELS.reduce((acc, l) => {
      acc[l] = l === "ALL" ? ARTICLES.length : ARTICLES.filter((a) => a.level === l).length;
      return acc;
    }, {});

    $("#app").innerHTML = `
      ${topbar("library")}
      <main id="main">
        <section class="hero">
          <div class="hero-copy">
            <span class="eyebrow">Học tiếng Việt mỗi ngày</span>
            <h1>用一篇故事，<br><em>读懂</em>越南语。</h1>
            <p class="hero-lead">从 A1 到 B2 的分级短文。点开任何一个词或短语，听发音、看中文；也可以先听全文，再逐句精读。</p>
            <div class="hero-cta">
              <a class="btn btn-primary" href="#/read/${esc(art.id)}">${icon("play")} ${started ? "继续阅读" : "开始第一篇"}</a>
              <button class="btn btn-ghost" data-action="scroll-library">浏览全部文章</button>
            </div>
          </div>
          <div class="hero-art">
            <span class="orb orb-a"></span>
            <span class="orb orb-b"></span>
            <div class="word-float wf-1">
              <span class="wf-text"><strong>cà phê</strong><small>咖啡</small></span>
              <button class="wf-play" data-action="play-term" data-term="cà phê" aria-label="播放 cà phê">${icon("play")}</button>
            </div>
            <div class="word-float wf-2">
              <span class="wf-text"><strong>bánh mì</strong><small>法棍面包</small></span>
              <button class="wf-play" data-action="play-term" data-term="bánh mì" aria-label="播放 bánh mì">${icon("play")}</button>
            </div>
            <div class="word-float wf-3">
              <span class="wf-text"><strong>thành phố</strong><small>城市</small></span>
              <button class="wf-play" data-action="play-term" data-term="thành phố" aria-label="播放 thành phố">${icon("play")}</button>
            </div>
          </div>
        </section>

        <section class="stats" aria-label="学习统计">
          <div class="stat">
            <span class="stat-icon">${icon("flame")}</span>
            <div><div class="stat-value">${stats.streak || 0}</div><div class="stat-label">连续学习天数</div></div>
          </div>
          <div class="stat">
            <span class="stat-icon jade">${icon("bookmark")}</span>
            <div><div class="stat-value">${words.length}</div><div class="stat-label">生词与短语</div></div>
          </div>
          <div class="stat">
            <span class="stat-icon gold">${icon("book")}</span>
            <div><div class="stat-value">${done} / ${ARTICLES.length}</div><div class="stat-label">已完成文章</div></div>
          </div>
        </section>

        ${due > 0 ? `<section class="due-banner" aria-label="今日复习">
          <span class="due-num">${due}</span>
          <div><h3>今天有 ${due} 个词等待复习</h3><p>花两分钟回忆一下，记忆会牢很多。</p></div>
          <a class="btn btn-primary" href="#/review">去复习</a>
        </section>` : ""}

        <section id="library-section">
          <div class="section-head">
            <div class="section-title"><h2>图书馆</h2><span>${ARTICLES.length} 篇 · A1–B2</span></div>
            <div class="library-tools">
              <div class="search">
                ${icon("search")}
                <input id="lib-search" type="search" placeholder="搜索文章 / 主题" autocomplete="off" aria-label="搜索文章" />
              </div>
            </div>
          </div>
          <div class="filter-row" role="group" aria-label="按等级筛选">
            ${LEVELS.map(
              (l) =>
                `<button class="chip ${libraryFilter.level === l ? "is-active" : ""}" data-action="filter-level" data-level="${l}">${LEVEL_LABEL[l]}<span class="count">${counts[l]}</span></button>`
            ).join("")}
          </div>
          <div class="cards" id="cards">
            ${cards}
            <div class="empty" id="lib-empty" hidden><span class="empty-emoji">🔍</span>没有找到匹配的文章，换个关键词试试。</div>
          </div>
        </section>
      </main>
      ${tabbar("library")}
    `;

    const input = $("#lib-search");
    if (input) {
      input.value = libraryFilter.q;
      input.addEventListener("input", () => {
        libraryFilter.q = fold(input.value.trim());
        applyLibraryFilter();
      });
    }
    applyLibraryFilter();
  }

  function cardHTML(a) {
    const p = progress[a.id] || {};
    const ratio = progressRatio(a, p);
    const pct = p.done ? 100 : Math.min(99, Math.round(ratio * 100));
    const touched = (p.seen || 0) > 0 || (p.readPct || 0) > 0;
    const status = p.done ? "再读一遍" : touched ? "继续阅读" : "开始阅读";
    return `
      <a class="card" href="#/read/${esc(a.id)}" data-level="${esc(a.level)}"
         data-search="${esc(fold(a.title + " " + a.titleZh + " " + a.topic + " " + a.level))}">
        <div class="card-cover" style="--from:${esc(a.cover.from)};--to:${esc(a.cover.to)}">
          <span class="level-badge">${esc(a.level)}</span>
          <span class="card-emoji">${esc(a.cover.emoji)}</span>
          <span class="card-minutes">${icon("clock")} ${a.minutes} 分钟</span>
        </div>
        <div class="card-body">
          <p class="card-kicker">${esc(a.topic)}</p>
          <h3>${esc(a.title)}</h3>
          <p class="card-zh">${esc(a.titleZh)}</p>
          <div class="card-foot">
            <span>${a.sentences.length} 句 · 约 ${a.syllableCount} 词</span>
            <span class="go">${status} →</span>
          </div>
          <div class="progress-track"><i style="width:${pct}%"></i></div>
        </div>
      </a>`;
  }

  function applyLibraryFilter() {
    let visible = 0;
    $$("#cards .card").forEach((card) => {
      const levelOk = libraryFilter.level === "ALL" || card.dataset.level === libraryFilter.level;
      const queryOk = !libraryFilter.q || card.dataset.search.includes(libraryFilter.q);
      const show = levelOk && queryOk;
      card.classList.toggle("is-hidden", !show);
      if (show) visible++;
    });
    const empty = $("#lib-empty");
    if (empty) empty.hidden = visible > 0;
  }

  /* ----------------------------------------------------------------------
     Reader
     ---------------------------------------------------------------------- */

  function renderReader(id) {
    const article = BY_ID.get(id);
    if (!article) {
      renderNotFound();
      return;
    }
    currentArticle = article;
    const p = progress[article.id] || {};
    const pct = p.done ? 100 : Math.min(100, Math.round(progressRatio(article, p) * 100));
    const phraseCount = article.sentences.reduce((n, s) => n + (s.phrases ? s.phrases.length : 0), 0);
    const isReading = settings.readerMode === "reading";

    document.title = `${article.title} · 越读`;

    $("#app").innerHTML = `
      <header class="reader-nav">
        <a class="back" href="#/library" aria-label="返回图书馆">${icon("arrowLeft")}</a>
        <div class="reader-nav-title">
          <small>${esc(article.level)} · ${esc(article.topic)}</small>
          <strong>${esc(article.title)}</strong>
        </div>
        <div class="reader-nav-actions">
          <button class="btn-play-all" data-action="play-all" aria-label="播放全文">${icon("play")}<span>播放全文</span></button>
          <button class="icon-btn" data-action="open-translation" aria-label="整篇翻译" title="整篇翻译">${icon("globe")}</button>
        </div>
      </header>
      <main id="main" class="reader" style="--reader-scale:${settings.fontScale}">
        <div class="reader-progress" aria-hidden="true"><i id="reader-progress" style="width:${pct}%"></i></div>
        <header class="article-head">
          <div class="article-meta-top">
            <span class="pill level">${esc(article.level)}</span>
            <span class="pill">${esc(article.topic)}</span>
            <span class="pill jade">${icon("headphones")} ${phraseCount} 个短语</span>
            <span class="pill">${article.minutes} 分钟</span>
          </div>
          <h1>${esc(article.title)}</h1>
          <p class="article-zh-title">${esc(article.titleZh)}</p>
          <p class="article-summary">${esc(article.summary)}</p>
        </header>

        <div class="reader-toolbar" role="toolbar" aria-label="阅读工具">
          <div class="seg view-seg" role="group" aria-label="阅读模式">
            <button data-action="set-view" data-view="study" class="${!isReading ? "is-active" : ""}" aria-pressed="${!isReading}" title="逐句学习">学习</button>
            <button data-action="set-view" data-view="reading" class="${isReading ? "is-active" : ""}" aria-pressed="${isReading}" title="整篇阅读">阅读</button>
          </div>
          <div class="seg" role="group" aria-label="点击模式">
            <button data-action="set-mode" data-mode="word" class="${settings.mode === "word" ? "is-active" : ""}" aria-pressed="${settings.mode === "word"}">单词</button>
            <button data-action="set-mode" data-mode="phrase" class="${settings.mode === "phrase" ? "is-active" : ""}" aria-pressed="${settings.mode === "phrase"}">短语</button>
          </div>
          ${!isReading ? `<button class="tool-btn ${settings.showZh ? "is-on" : ""}" data-action="toggle-zh" aria-pressed="${settings.showZh}" title="显示 / 隐藏逐句中文">
            <span style="font-weight:800">中</span><span class="label">中文</span>
          </button>` : ""}
          <span class="tool-sep" aria-hidden="true"></span>
          <div class="font-controls" aria-label="字号">
            <button data-action="font-dec" aria-label="缩小字号">A−</button>
            <button data-action="font-inc" aria-label="放大字号">A+</button>
          </div>
          <span class="toolbar-spacer"></span>
          <button class="tool-btn" data-action="open-translation">${icon("globe")}<span class="label">整篇翻译</span></button>
        </div>

        ${isReading ? readingModeHTML(article) : `<div class="sentences" id="sentences">
          ${article.sentences.map((s, i) => sentenceHTML(article, s, i)).join("")}
        </div>`}

        <div class="translation-teaser">
          <span class="tt-icon">译</span>
          <div><h3>读完了，想核对整篇意思？</h3><p>打开全文中文，也可以切换中越对照。</p></div>
          <button class="btn btn-soft" data-action="open-translation">查看</button>
        </div>

        <section class="lesson-panel" aria-label="本课重点">
          <div class="lesson-panel-head">
            <h2>${icon("spark")} 本课重点</h2>
            <div class="lesson-tabs" role="tablist">
              <button data-action="lesson-tab" data-tab="nouns" class="${lessonTab === "nouns" ? "is-active" : ""}">名词</button>
              <button data-action="lesson-tab" data-tab="phrases" class="${lessonTab === "phrases" ? "is-active" : ""}">短语</button>
            </div>
          </div>
          <div id="gloss-nouns" ${lessonTab === "nouns" ? "" : "hidden"}>
            <div class="gloss-list">${article.nouns.map((n) => glossHTML(article, n.vi, n.zh, (LEXICON[n.term] || {}).pos || "名词", n.term)).join("")}</div>
          </div>
          <div id="gloss-phrases" ${lessonTab === "phrases" ? "" : "hidden"}>
            <div class="gloss-list">${allPhrases(article).map((ph) => glossHTML(article, ph.vi, ph.zh, "短语", norm(ph.vi), ph)).join("")}</div>
          </div>
        </section>

        <div class="finish-panel">
          <div>
            <h3>${p.done ? (isReading ? "这篇已经读完了" : "这篇已经学完了") : isReading ? "读完了，给自己一个标记" : "读到这里，给自己一个标记"}</h3>
            <p>${p.done ? "可以再听一遍，或者去复习今天收藏的词。" : "完成会记录进度；之后随时回来重读。"}</p>
          </div>
          <button class="btn ${p.done ? "is-done" : ""}" id="finish-btn" data-action="finish">${p.done ? "已完成 ✓" : isReading ? "完成阅读" : "完成学习"}</button>
        </div>
      </main>
      ${tabbar("")}
    `;

    if (isReading) {
      requestAnimationFrame(updateReadingScroll);
    }
  }

  function readingModeHTML(article) {
    return `<div class="reading-wrap">
      <div class="reading-note"><span>阅读模式</span> 连续排版 · 点单词查义；切到「短语」可点意群 · 整篇音频一次播放</div>
      <div class="reading-body" id="reading-body" lang="vi">${readingBodyInner(article)}</div>
    </div>`;
  }

  function readingBodyInner(article) {
    const groups = [
      [0, 3],
      [3, 7],
      [7, article.sentences.length],
    ];
    return groups
      .filter(([start, end]) => start < end)
      .map(([start, end]) => {
        const parts = [];
        for (let i = start; i < Math.min(end, article.sentences.length); i++) {
          const sentence = article.sentences[i];
          parts.push(
            `<span class="reading-sentence" data-index="${i}">${tokensHTML(sentence, i)}</span>`
          );
        }
        return `<p class="reading-paragraph">${parts.join(" ")}</p>`;
      })
      .join("");
  }

  function sentenceHTML(article, sentence, index) {
    const active = audio.article && audio.article.id === article.id && audio.index === index;
    const playing = active && audio.playing;
    return `
      <div class="sentence ${active ? "is-playing" : ""}" data-article="${esc(article.id)}" data-index="${index}" ${active ? 'aria-current="true"' : ""}>
        <button class="s-play" data-action="play-sentence" data-index="${index}" aria-label="${playing ? "暂停" : "播放"}第 ${index + 1} 句">
          ${icon(playing ? "pause" : "play")}
        </button>
        <div class="sentence-body">
          <p class="vi" lang="vi">${tokensHTML(sentence, index)}</p>
          <p class="zh" ${settings.showZh ? "" : "hidden"}>${esc(sentence.zh)}</p>
        </div>
      </div>`;
  }

  function tokensHTML(sentence, sentenceIndex) {
    if (settings.mode === "phrase") return phraseHTML(sentence, sentenceIndex);
    return sentence.tokens.map((t) => wordTokenHTML(t, sentenceIndex)).join(" ");
  }

  function wordTokenHTML(t, sentenceIndex) {
    const saved = isSaved(t.term);
    const text = esc(t.text);
    return `${esc(t.prefix)}<button class="tok ${saved ? "is-saved" : ""}" data-action="open-word"
      data-term="${esc(t.term)}" data-text="${esc(t.text)}" data-sentence="${sentenceIndex}"
      aria-label="查看 ${esc(t.text)} 的释义">${text}${esc(t.suffix)}</button>`;
  }

  function phraseHTML(sentence, sentenceIndex) {
    const byStart = new Map((sentence.phrases || []).map((p) => [p.start, p]));
    const parts = [];
    let i = 0;
    while (i < sentence.tokens.length) {
      const phrase = byStart.get(i);
      if (phrase) {
        const inner = [];
        for (let j = phrase.start; j <= phrase.end; j++) inner.push(esc(sentence.tokens[j].text));
        parts.push(
          `<span class="chunk" role="button" tabindex="0" data-action="open-phrase" data-sentence="${sentenceIndex}" data-start="${phrase.start}" data-end="${phrase.end}" aria-label="查看短语 ${esc(phrase.vi)} 的翻译">${esc(sentence.tokens[phrase.start].prefix)}${inner.join(" ")}${esc(sentence.tokens[phrase.end].suffix)}</span>`
        );
        i = phrase.end + 1;
      } else {
        parts.push(wordTokenHTML(sentence.tokens[i], sentenceIndex));
        i++;
      }
    }
    return parts.join(" ");
  }

  function glossHTML(article, vi, zh, pos, term, phrase) {
    const saved = isSaved(term);
    const sentenceIndex = phrase
      ? phrase.si
      : article.sentences.findIndex((s) => s.tokens.some((t) => t.term === norm(vi)));
    const contextAttr = sentenceIndex >= 0 ? `data-sentence="${sentenceIndex}"` : "";
    const phraseAttr = phrase ? ` data-phrase-start="${phrase.start}" data-phrase-end="${phrase.end}"` : "";
    return `
      <div class="gloss">
        <button class="gloss-main" data-action="open-word" data-term="${esc(term)}" data-text="${esc(vi)}" data-zh="${esc(zh)}" data-pos="${esc(pos)}" ${contextAttr}${phraseAttr}>
          <strong>${esc(vi)}</strong><small>${esc(zh)}</small>
        </button>
        <button class="gloss-play" data-action="play-term" data-term="${esc(term)}" data-text="${esc(vi)}" aria-label="播放 ${esc(vi)}">${icon("play")}</button>
        <button class="gloss-save ${saved ? "is-saved" : ""}" data-action="save-gloss" data-term="${esc(term)}" data-text="${esc(vi)}" data-zh="${esc(zh)}" data-pos="${esc(pos)}" aria-label="${saved ? "已收藏" : "加入生词本"}">${icon(saved ? "bookmarkFilled" : "bookmark")}</button>
      </div>`;
  }

  function allPhrases(article) {
    const list = [];
    const seen = new Set();
    article.sentences.forEach((s, si) => {
      (s.phrases || []).forEach((p) => {
        const key = norm(p.vi);
        if (seen.has(key)) return;
        seen.add(key);
        list.push({ vi: p.vi, zh: p.zh, si, start: p.start, end: p.end });
      });
    });
    return list;
  }

  /* ----------------------------------------------------------------------
     Word / phrase sheet
     ---------------------------------------------------------------------- */

  function pauseReadingForSheet() {
    if (!audio.article) return;
    clearTimeout(playerTimer);
    playerTimer = null;
    if (audio.playing) toggleAudio();
  }

  function mountSheet(html) {
    const root = $("#sheet-root");
    if (!root) return;
    lastFocus = document.activeElement;
    root.innerHTML = `<div class="sheet-wrap">
      <div class="sheet-backdrop" data-action="close-sheet" aria-hidden="true"></div>
      <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">${html}</div>
    </div>`;
    document.body.classList.add("no-scroll");
    setTimeout(() => {
      const close = $(".sheet-close");
      if (close) close.focus();
    }, 30);
  }

  function closeSheet(silent) {
    const root = $("#sheet-root");
    if (!root || !root.innerHTML) return;
    root.innerHTML = "";
    activeCard = null;
    if (!silent) {
      if (!$("#modal-root").innerHTML) document.body.classList.remove("no-scroll");
      if (lastFocus && lastFocus.focus) lastFocus.focus();
    }
  }

  function openWordSheet(term, text, sentenceIndex, supplied) {
    pauseReadingForSheet();
    const entry = LEXICON[term] || (supplied && supplied.entry) || { pos: "词语", zh: "暂无释义，先听听发音吧。" };
    const article = currentArticle;
    const sentence = article && typeof sentenceIndex === "number" ? article.sentences[sentenceIndex] : null;
    const saved = wordFor(term);
    const display = text || (entry && entry.text) || term;
    const level = (supplied && supplied.level) || (article ? article.level : "");
    const zh = (supplied && supplied.zh) || entry.zh || "暂无释义";
    const pos = (supplied && supplied.pos) || entry.pos || "词语";
    const contextVi = (supplied && supplied.sentenceVi) || (sentence && sentence.vi) || "";
    const contextZh = (supplied && supplied.sentenceZh) || (sentence && sentence.zh) || "";
    const articleTitle = (supplied && supplied.articleTitle) || (article ? article.title : "");

    let relatedHTML = "";
    if (sentence && typeof sentenceIndex === "number") {
      const tokenIndex = sentence.tokens.findIndex((t) => t.term === term);
      const related = (sentence.phrases || []).filter(
        (ph) => tokenIndex >= ph.start && tokenIndex <= ph.end
      );
      if (related.length) {
        relatedHTML = `<p class="breakdown-title">所在短语</p><div class="breakdown">${related
          .map(
            (ph) => `<button class="bd-chip" data-action="open-phrase" data-sentence="${sentenceIndex}" data-start="${ph.start}" data-end="${ph.end}">${esc(ph.vi)}<small>${esc(ph.zh)}</small>${icon("volume")}</button>`
          )
          .join("")}</div>`;
      }
    }

    activeCard = {
      term,
      text: display,
      zh,
      pos,
      level,
      articleId: article ? article.id : "",
      articleTitle,
      sentenceVi: contextVi,
      sentenceZh: contextZh,
    };

    mountSheet(`
      <div class="sheet-head">
        <span class="pos ${pos === "短语" ? "accent" : ""}">${esc(pos)}</span>
        <button class="sheet-close" data-action="close-sheet" aria-label="关闭">${icon("close")}</button>
      </div>
      <div class="word-row">
        <h2 id="sheet-title" lang="vi">${esc(display)}</h2>
        <button class="speak-btn" data-action="play-term" data-term="${esc(term)}" data-text="${esc(display)}" aria-label="播放 ${esc(display)} 的发音">${icon("volume")}</button>
      </div>
      <p class="word-meaning">${esc(zh)}</p>
      ${saved ? `<p class="word-note">已在生词本 · 复习盒 ${saved.box || 1}${articleTitle ? ` · 来自《${esc(articleTitle)}》` : ""}</p>` : articleTitle ? `<p class="word-note">来自《${esc(articleTitle)}》</p>` : ""}
      ${contextVi ? `<div class="context-box"><p class="ctx-vi">${esc(contextVi)}</p>${contextZh ? `<p class="ctx-zh">${esc(contextZh)}</p>` : ""}</div>` : ""}
      ${relatedHTML}
      <div class="sheet-actions">
        <button class="btn btn-save ${saved ? "is-saved" : ""}" data-action="save-current" aria-pressed="${Boolean(saved)}">${saved ? "已收藏 ✓" : "加入生词本"}</button>
      </div>
      <p class="hint">点击喇叭可以反复听 · 收藏后可在「复习」里用间隔重复巩固</p>
    `);
    if (settings.autoSpeak) {
      setTimeout(() => {
        if (activeCard && activeCard.term === term) playTerm(term, display);
      }, 140);
    }
  }

  function openPhraseSheet(sentenceIndex, start, end) {
    pauseReadingForSheet();
    const article = currentArticle;
    if (!article) return;
    const sentence = article.sentences[sentenceIndex];
    if (!sentence) return;
    const phrase = (sentence.phrases || []).find((p) => p.start === start && p.end === end);
    if (!phrase) return;
    const toks = sentence.tokens.slice(phrase.start, phrase.end + 1);
    const saved = wordFor(norm(phrase.vi));
    const breakdown = toks
      .map((t) => {
        const entry = LEXICON[t.term] || {};
        return `<button class="bd-chip" data-action="play-term" data-term="${esc(t.term)}" data-text="${esc(t.text)}">${esc(t.text)}${entry.zh ? `<small>${esc(entry.zh)}</small>` : ""}${icon("volume")}</button>`;
      })
      .join("");

    activeCard = {
      term: norm(phrase.vi),
      text: phrase.vi,
      zh: phrase.zh,
      pos: "短语",
      level: article.level,
      articleId: article.id,
      articleTitle: article.title,
      sentenceVi: sentence.vi,
      sentenceZh: sentence.zh,
    };

    mountSheet(`
      <div class="sheet-head">
        <span class="pos accent">短语</span>
        <button class="sheet-close" data-action="close-sheet" aria-label="关闭">${icon("close")}</button>
      </div>
      <div class="word-row">
        <h2 id="sheet-title">${esc(phrase.vi)}</h2>
        <button class="speak-btn" data-action="play-term" data-term="${esc(phrase.vi)}" data-text="${esc(phrase.vi)}" aria-label="播放 ${esc(phrase.vi)}">${icon("volume")}</button>
      </div>
      <p class="word-meaning">${esc(phrase.zh)}</p>
      <p class="word-note">整块短语的发音 · 点下面的词可以单独听</p>
      <div class="context-box"><p class="ctx-vi">${esc(sentence.vi)}</p><p class="ctx-zh">${esc(sentence.zh)}</p></div>
      <p class="breakdown-title">短语拆解</p>
      <div class="breakdown">${breakdown}</div>
      <div class="sheet-actions">
        <button class="btn btn-save ${saved ? "is-saved" : ""}" data-action="save-current" aria-pressed="${Boolean(saved)}">${saved ? "已收藏 ✓" : "收藏这个短语"}</button>
      </div>
      <p class="hint">短语按意群切分，点击整块即可听完整表达</p>
    `);
    if (settings.autoSpeak) {
      setTimeout(() => {
        if (activeCard && activeCard.term === norm(phrase.vi)) playTerm(phrase.vi, phrase.vi);
      }, 140);
    }
  }

  /* ----------------------------------------------------------------------
     Translation modal
     ---------------------------------------------------------------------- */

  let translationMode = "zh";

  function closeModal(silent) {
    const root = $("#modal-root");
    if (!root || !root.innerHTML) return;
    root.innerHTML = "";
    if (!silent) {
      if (!$("#sheet-root").innerHTML) document.body.classList.remove("no-scroll");
      if (lastFocus && lastFocus.focus) lastFocus.focus();
    }
  }

  function openTranslation() {
    const article = currentArticle;
    if (!article) return;
    translationMode = "zh";
    lastFocus = document.activeElement;
    $("#modal-root").innerHTML = `<div class="modal-wrap">
      <div class="modal-backdrop" data-action="close-modal" aria-hidden="true"></div>
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div class="modal-head">
          <div class="modal-head-text">
            <h2 id="modal-title">整篇翻译</h2>
            <p>${esc(article.title)} · ${esc(article.titleZh)}</p>
          </div>
          <button class="icon-btn" data-action="play-all" aria-label="播放全文" title="播放全文">${icon("play")}</button>
          <button class="icon-btn" data-action="close-modal" aria-label="关闭">${icon("close")}</button>
        </div>
        <div class="modal-body">
          <div class="modal-tabs" role="tablist">
            <button data-action="trans-mode" data-mode="zh" class="is-active">中文</button>
            <button data-action="trans-mode" data-mode="bilingual">中越对照</button>
          </div>
          <div id="trans-body"></div>
        </div>
      </div>
    </div>`;
    document.body.classList.add("no-scroll");
    renderTranslationBody();
    setTimeout(() => {
      const btn = $(".modal-head [data-action='close-modal']");
      if (btn) btn.focus();
    }, 30);
  }

  function renderTranslationBody() {
    const article = currentArticle;
    const body = $("#trans-body");
    if (!article || !body) return;
    if (translationMode === "zh") {
      const paragraphs = [];
      for (let i = 0; i < article.sentences.length; i += 3) {
        paragraphs.push(article.sentences.slice(i, i + 3).map((s) => s.zh).join(""));
      }
      body.innerHTML = `<h3 class="trans-title">${esc(article.titleZh)}</h3>
        <p class="trans-sub">${esc(article.summary)}</p>
        ${paragraphs.map((p) => `<p class="trans-para">${esc(p)}</p>`).join("")}`;
    } else {
      body.innerHTML = article.sentences
        .map(
          (s, i) => `<div class="bi-row">
            <div class="bi-vi"><button class="icon-btn" data-action="play-sentence" data-index="${i}" aria-label="播放第 ${i + 1} 句">${icon("play")}</button><span>${esc(s.vi)}</span></div>
            <div class="bi-zh">${esc(s.zh)}</div>
          </div>`
        )
        .join("");
    }
  }

  /* ----------------------------------------------------------------------
     Vocabulary
     ---------------------------------------------------------------------- */

  function renderVocab() {
    const due = dueWords();
    const list = words.slice().sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
    const items = list.map(vocabItemHTML).join("");
    $("#app").innerHTML = `
      ${topbar("vocab")}
      <main id="main" class="page">
        <div class="page-head">
          <div><h1>生词本</h1><p>${words.length} 个词与短语 · 数据保存在本机</p></div>
          <a class="btn btn-primary" href="#/review">${icon("cards")} 开始复习</a>
        </div>
        ${due.length ? `<div class="due-banner">
          <span class="due-num">${due.length}</span>
          <div><h3>今日到期</h3><p>先回忆，再翻面；忘了也没关系。</p></div>
          <a class="btn btn-primary" href="#/review">复习 ${due.length} 个</a>
        </div>` : ""}
        <div class="vocab-toolbar">
          <div class="filter-row" style="margin:0">
            <button class="chip ${vocabFilter === "all" ? "is-active" : ""}" data-action="vocab-filter" data-filter="all">全部 <span class="count">${words.length}</span></button>
            <button class="chip ${vocabFilter === "due" ? "is-active" : ""}" data-action="vocab-filter" data-filter="due">待复习 <span class="count">${due.length}</span></button>
            <button class="chip ${vocabFilter === "mastered" ? "is-active" : ""}" data-action="vocab-filter" data-filter="mastered">已掌握 <span class="count">${words.filter((w) => (w.box || 1) >= 5).length}</span></button>
          </div>
          <div class="search" style="margin-left:auto">${icon("search")}<input id="vocab-search" type="search" placeholder="搜索生词" autocomplete="off" aria-label="搜索生词" /></div>
        </div>
        ${list.length ? `<div class="vocab-list" id="vocab-list">${items}</div>` : `<div class="empty-state"><span class="emoji">🌱</span><h2>生词本还是空的</h2><p>读文章时点开任意单词或短语，点「加入生词本」，它就会出现在这里。</p><a class="btn btn-primary" href="#/library">去读一篇</a></div>`}
        <div class="empty" id="vocab-empty" hidden><span class="empty-emoji">🔍</span>没有匹配的词，换个筛选或关键词。</div>
        <div class="vocab-foot"><span>共 ${words.length} 个条目</span><span>复习间隔：10 分钟 → 1 天 → 2 天 → 4 天 → 7 天 → 15 天</span></div>
      </main>
      ${tabbar("vocab")}
    `;
    const input = $("#vocab-search");
    if (input) {
      input.value = vocabQuery;
      input.addEventListener("input", () => {
        vocabQuery = fold(input.value.trim());
        applyVocabFilter();
      });
    }
    applyVocabFilter();
  }

  function vocabItemHTML(w) {
    const due = (w.due || 0) <= Date.now();
    const box = w.box || 1;
    return `<div class="vocab-item" data-term="${esc(w.term)}" data-search="${esc(fold((w.text || w.term || "") + " " + (w.zh || "")))}" data-due="${due}" data-box="${box}">
      <button class="vocab-main" data-action="open-saved" data-term="${esc(w.term)}">
        <span class="vocab-top"><strong>${esc(w.text || w.term)}</strong><span class="pos">${esc(w.pos || "词语")}</span></span>
        <span class="vocab-zh">${esc(w.zh || "")}${w.articleTitle ? `<span class="vocab-source">· ${esc(w.articleTitle)}</span>` : ""}</span>
      </button>
      <div class="vocab-actions">
        <button class="icon-btn" data-action="play-term" data-term="${esc(w.term)}" data-text="${esc(w.text || w.term)}" aria-label="播放 ${esc(w.text || w.term)}">${icon("volume")}</button>
        <button class="icon-btn danger" data-action="delete-word" data-term="${esc(w.term)}" aria-label="删除 ${esc(w.text || w.term)}">${icon("trash")}</button>
      </div>
    </div>`;
  }

  function applyVocabFilter() {
    let visible = 0;
    $$("#vocab-list .vocab-item").forEach((row) => {
      const q = vocabQuery;
      const searchOk = !q || row.dataset.search.includes(q);
      const box = Number(row.dataset.box) || 1;
      let filterOk = true;
      if (vocabFilter === "due") filterOk = row.dataset.due === "true";
      if (vocabFilter === "mastered") filterOk = box >= 5;
      const show = searchOk && filterOk;
      row.classList.toggle("is-hidden", !show);
      if (show) visible++;
    });
    const list = $("#vocab-list");
    if (list) list.dataset.visible = String(visible);
    const empty = $("#vocab-empty");
    if (empty) empty.hidden = !(words.length && visible === 0);
  }

  /* ----------------------------------------------------------------------
     Review
     ---------------------------------------------------------------------- */

  function startReview(all) {
    const pool = (all ? words.slice() : dueWords()).slice().sort((a, b) => (a.due || 0) - (b.due || 0));
    if (!pool.length) {
      toast(all ? "生词本还是空的。" : "今天没有到期的词，试试「复习全部」。");
      return;
    }
    review = {
      queue: pool.map((w) => w.term),
      index: 0,
      revealed: false,
      counts: { forgot: 0, hard: 0, good: 0 },
      startedAt: Date.now(),
    };
    render();
  }

  function renderReview() {
    const due = dueWords().length;
    if (!review) {
      $("#app").innerHTML = `
        ${topbar("review")}
        <main id="main" class="review-shell">
          <div class="review-top">
            <a class="back" href="#/vocab" aria-label="返回生词本">${icon("arrowLeft")}</a>
            <h1>复习</h1>
          </div>
          ${words.length ? `<div class="empty-state">
            <span class="emoji">🃏</span>
            <h2>${due ? `今天有 ${due} 个词到期` : "今天的复习完成了"}</h2>
            <p>先看越南语，试着回忆中文，再翻面检查。忘了就回到第一盒，记得就往前走一盒。</p>
            ${due ? `<button class="btn btn-primary" data-action="start-review" data-all="false">复习 ${due} 个到期词</button>` : `<button class="btn btn-primary" data-action="start-review" data-all="true">复习全部 ${words.length} 个</button>`}
            ${due ? `<button class="btn btn-ghost" style="margin-left:8px" data-action="start-review" data-all="true">全部 ${words.length} 个</button>` : ""}
          </div>` : `<div class="empty-state"><span class="emoji">🌱</span><h2>还没有可复习的词</h2><p>先去读一篇文章，点开不认识的词，把它收进生词本。</p><a class="btn btn-primary" href="#/library">去图书馆</a></div>`}
        </main>
        ${tabbar("review")}`;
      return;
    }

    if (review.index >= review.queue.length) {
      const c = review.counts;
      $("#app").innerHTML = `
        ${topbar("review")}
        <main id="main" class="review-shell">
          <div class="review-done">
            <span class="big">🌿</span>
            <h2>这一轮完成了</h2>
            <p>记得 ${c.good} 个 · 模糊 ${c.hard} 个 · 忘了 ${c.forgot} 个</p>
            <p>已按记忆程度安排下一次复习。</p>
            <button class="btn btn-primary" data-action="restart-review">再来一轮</button>
            <a class="btn btn-ghost" style="margin-left:8px" href="#/vocab">回生词本</a>
          </div>
        </main>
        ${tabbar("review")}`;
      return;
    }

    const word = wordFor(review.queue[review.index]);
    if (!word) {
      review.index++;
      renderReview();
      return;
    }
    const total = review.queue.length;
    const pct = Math.round((review.index / total) * 100);
    $("#app").innerHTML = `
      ${topbar("review")}
      <main id="main" class="review-shell">
        <div class="review-top">
          <a class="back" href="#/vocab" aria-label="结束复习">${icon("arrowLeft")}</a>
          <h1>复习</h1>
          <span class="pill">${review.index + 1} / ${total}</span>
        </div>
        <div class="review-progress" aria-hidden="true"><i style="width:${pct}%"></i></div>
        <div class="review-card">
          <span class="review-kicker">${esc(word.pos || "词语")} · 第 ${review.index + 1} 张</span>
          <div class="review-term" lang="vi">${esc(word.text || word.term)}</div>
          <button class="btn btn-soft review-audio" data-action="play-term" data-term="${esc(word.term)}" data-text="${esc(word.text || word.term)}">${icon("volume")} 听发音</button>
          ${review.revealed
            ? `<div class="review-answer">
                <div class="review-meaning">${esc(word.zh || "")}</div>
                <div class="review-pos">${esc(word.pos || "")}</div>
                ${word.sentenceVi ? `<p class="review-context">${esc(word.sentenceVi)}${word.sentenceZh ? `<br>${esc(word.sentenceZh)}` : ""}</p>` : ""}
              </div>
              <div class="review-grades" style="width:100%">
                <button class="grade forgot" data-action="grade" data-grade="forgot"><strong>忘了</strong><small>10 分钟后再来</small></button>
                <button class="grade hard" data-action="grade" data-grade="hard"><strong>模糊</strong><small>明天再来</small></button>
                <button class="grade good" data-action="grade" data-grade="good"><strong>记得</strong><small>进入下一盒</small></button>
              </div>`
            : `<button class="btn btn-primary review-reveal" data-action="reveal">显示答案</button>`}
        </div>
        <p class="hint">按自己的真实感受选择，间隔会随之调整。</p>
      </main>
      ${tabbar("review")}`;
  }

  /* ----------------------------------------------------------------------
     Profile / settings
     ---------------------------------------------------------------------- */

  function renderProfile() {
    const done = completedCount();
    const minutes = Math.round(readMinutes());
    $("#app").innerHTML = `
      ${topbar("profile")}
      <main id="main" class="page">
        <div class="page-head">
          <div><h1>我的学习</h1><p>所有数据只保存在这台设备上，不需要账号。</p></div>
        </div>
        <div class="profile-grid">
          <div>
            <section class="panel">
              <h2>学习概览</h2>
              <div class="big-stats">
                <div class="big-stat"><strong>${stats.streak || 0}</strong><span>连续学习天数</span></div>
                <div class="big-stat"><strong>${done} / ${ARTICLES.length}</strong><span>已完成文章</span></div>
                <div class="big-stat"><strong>${words.length}</strong><span>生词与短语</span></div>
                <div class="big-stat"><strong>${minutes}</strong><span>累计阅读分钟</span></div>
              </div>
            </section>

            <section class="panel">
              <h2>阅读设置</h2>
              <div class="setting-row">
                <div class="setting-text"><strong>默认显示逐句中文</strong><small>阅读时可以随时用工具栏切换</small></div>
                <button class="switch ${settings.showZh ? "is-on" : ""}" data-action="toggle-setting" data-key="showZh" aria-pressed="${settings.showZh}" aria-label="默认显示逐句中文"></button>
              </div>
              <div class="setting-row">
                <div class="setting-text"><strong>点词自动发音</strong><small>打开单词卡或短语卡时自动播放一次</small></div>
                <button class="switch ${settings.autoSpeak ? "is-on" : ""}" data-action="toggle-setting" data-key="autoSpeak" aria-pressed="${settings.autoSpeak}" aria-label="点词自动发音"></button>
              </div>
              <div class="setting-row">
                <div class="setting-text"><strong>正文字号</strong><small>阅读器内的越南语字号</small></div>
                <div class="mini-seg">
                  ${[0.9, 1, 1.15, 1.3].map((s) => `<button data-action="set-font" data-value="${s}" class="${Math.abs(settings.fontScale - s) < 0.01 ? "is-active" : ""}">${s === 1 ? "标准" : s < 1 ? "小" : s === 1.15 ? "大" : "特大"}</button>`).join("")}
                </div>
              </div>
              <div class="setting-row">
                <div class="setting-text"><strong>播放语速</strong><small>全文连播与单词发音共用</small></div>
                <div class="mini-seg">
                  ${RATES.map((r) => `<button data-action="set-rate" data-value="${r}" class="${settings.rate === r ? "is-active" : ""}">${r}×</button>`).join("")}
                </div>
              </div>
              <div class="setting-row">
                <div class="setting-text"><strong>外观</strong><small>深色模式适合夜间阅读</small></div>
                <div class="mini-seg">
                  <button data-action="set-theme" data-value="light" class="${settings.theme === "light" ? "is-active" : ""}">浅色</button>
                  <button data-action="set-theme" data-value="dark" class="${settings.theme === "dark" ? "is-active" : ""}">深色</button>
                  <button data-action="set-theme" data-value="auto" class="${settings.theme === "auto" ? "is-active" : ""}">跟随系统</button>
                </div>
              </div>
            </section>
          </div>

          <div>
            <section class="panel">
              <h2>数据</h2>
              <div class="setting-row">
                <div class="setting-text"><strong>导出学习数据</strong><small>生词、进度与设置的 JSON 备份</small></div>
                <button class="icon-btn" data-action="export-data" aria-label="导出学习数据">${icon("download")}</button>
              </div>
              <div class="setting-row">
                <div class="setting-text"><strong>连续学习</strong><small>每天打开或完成学习都会记录</small></div>
                <span class="pill">🔥 ${stats.streak || 0} 天</span>
              </div>
              <div class="danger-zone">
                <button class="link-danger" data-action="reset-data">清空全部学习数据</button>
              </div>
            </section>

            <section class="panel">
              <h2>关于越读</h2>
              <p class="about-note">越读是一个「先读故事，再记单词」的越南语学习工具。文章为原创分级短文；发音由神经语音预生成，离线也能听。阅读记录与生词只保存在浏览器本机，不会上传。</p>
              <p class="about-note">当前版本：0.3 · A1–B2 · ${ARTICLES.length} 篇 · ${ARTICLES.reduce((n, a) => n + a.sentences.length, 0)} 句</p>
            </section>
          </div>
        </div>
      </main>
      ${tabbar("profile")}`;
  }

  function renderNotFound() {
    $("#app").innerHTML = `
      ${topbar("")}
      <main id="main" class="page">
        <div class="empty-state" style="margin-top:40px">
          <span class="emoji">🧭</span>
          <h2>这个页面不存在</h2>
          <p>可能是链接不完整。回到图书馆，挑一篇故事继续。</p>
          <a class="btn btn-primary" href="#/library">回图书馆</a>
        </div>
      </main>
      ${tabbar("")}`;
  }

  /* ----------------------------------------------------------------------
     Actions
     ---------------------------------------------------------------------- */

  function setMode(mode) {
    if (!["word", "phrase"].includes(mode) || settings.mode === mode) return;
    settings.mode = mode;
    saveSettings();
    $$('[data-action="set-mode"]').forEach((btn) => {
      const active = btn.dataset.mode === mode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
    if (currentArticle) {
      if (settings.readerMode === "reading") {
        const body = $("#reading-body");
        if (body) {
          body.innerHTML = readingBodyInner(currentArticle);
          if (audio.kind === "article" && audio.article && audio.article.id === currentArticle.id) {
            setReadingActive(audio.index, false);
          }
        }
      } else {
        const container = $("#sentences");
        if (container) {
          container.innerHTML = currentArticle.sentences.map((s, i) => sentenceHTML(currentArticle, s, i)).join("");
        }
      }
    }
  }

  function setView(view) {
    if (!["study", "reading"].includes(view) || settings.readerMode === view) return;
    const article = currentArticle;
    stopPlayer(true);
    settings.readerMode = view;
    saveSettings();
    if (view === "reading" && article) {
      noteReadingProgress(article, 0.02);
    }
    render();
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function setShowZh(show) {
    settings.showZh = Boolean(show);
    saveSettings();
    $$(".zh").forEach((el) => {
      el.hidden = !settings.showZh;
    });
    const btn = $('[data-action="toggle-zh"]');
    if (btn) {
      btn.classList.toggle("is-on", settings.showZh);
      btn.setAttribute("aria-pressed", String(settings.showZh));
    }
  }

  function adjustFont(delta) {
    const next = Math.min(1.35, Math.max(0.85, Math.round((settings.fontScale + delta) * 100) / 100));
    if (next === settings.fontScale) return;
    settings.fontScale = next;
    saveSettings();
    const reader = $(".reader");
    if (reader) reader.style.setProperty("--reader-scale", String(next));
    toast(`字号 ${Math.round(next * 100)}%`);
  }

  function setRate(rate) {
    settings.rate = Number(rate);
    saveSettings();
    audioEl.playbackRate = settings.rate;
    updatePlayerUI();
    if (currentScreen === "profile") render();
    toast(`播放速度 ${settings.rate}×`);
  }

  function openSavedWord(term) {
    const w = wordFor(term);
    if (!w) return;
    const article = BY_ID.get(w.articleId);
    openWordSheet(term, w.text, undefined, {
      zh: w.zh,
      pos: w.pos,
      sentenceVi: w.sentenceVi,
      sentenceZh: w.sentenceZh,
      articleTitle: w.articleTitle || (article ? article.title : ""),
      level: w.level || (article ? article.level : ""),
    });
  }

  function handleAction(el, event) {
    const action = el.dataset.action;
    switch (action) {
      case "scroll-library": {
        const section = $("#library-section");
        if (section) section.scrollIntoView({ behavior: "smooth", block: "start" });
        break;
      }
      case "filter-level": {
        libraryFilter.level = el.dataset.level;
        $$('[data-action="filter-level"]').forEach((b) => b.classList.toggle("is-active", b === el));
        applyLibraryFilter();
        break;
      }
      case "play-term": {
        event.preventDefault();
        if (audio.article) {
          clearTimeout(playerTimer);
          playerTimer = null;
          if (audio.playing) toggleAudio();
        }
        playTerm(el.dataset.term, el.dataset.text || el.dataset.term, el);
        break;
      }
      case "open-word": {
        event.preventDefault();
        const term = el.dataset.term;
        const text = el.dataset.text || term;
        const isPhraseGloss = el.dataset.phraseStart != null && el.dataset.sentence != null && currentArticle;
        if (isPhraseGloss) {
          openPhraseSheet(Number(el.dataset.sentence), Number(el.dataset.phraseStart), Number(el.dataset.phraseEnd));
        } else {
          const si = el.dataset.sentence != null ? Number(el.dataset.sentence) : undefined;
          openWordSheet(term, text, si, {
            zh: el.dataset.zh,
            pos: el.dataset.pos,
          });
        }
        break;
      }
      case "open-saved": {
        openSavedWord(el.dataset.term);
        break;
      }
      case "open-phrase": {
        if (!currentArticle) break;
        openPhraseSheet(Number(el.dataset.sentence), Number(el.dataset.start), Number(el.dataset.end));
        break;
      }
      case "close-sheet": {
        closeSheet();
        break;
      }
      case "close-modal": {
        closeModal();
        break;
      }
      case "save-current": {
        if (!activeCard) break;
        toggleSavedCard(activeCard);
        break;
      }
      case "save-gloss": {
        const term = el.dataset.term;
        toggleSavedCard({
          term,
          text: el.dataset.text || term,
          zh: el.dataset.zh || "暂无释义",
          pos: el.dataset.pos || "词语",
          level: currentArticle ? currentArticle.level : "",
          articleId: currentArticle ? currentArticle.id : "",
          articleTitle: currentArticle ? currentArticle.title : "",
          sentenceVi: "",
          sentenceZh: "",
        });
        break;
      }
      case "play-sentence": {
        if (!currentArticle) break;
        const idx = Number(el.dataset.index);
        if (audio.article && audio.article.id === currentArticle.id && audio.index === idx) {
          toggleAudio();
        } else {
          playSentenceAt(currentArticle, idx, { queue: false, scroll: true });
        }
        break;
      }
      case "play-all": {
        if (!currentArticle) break;
        if ($("#modal-root") && $("#modal-root").innerHTML) closeModal();
        if (settings.readerMode === "reading") {
          if (audio.kind === "article" && audio.article && audio.article.id === currentArticle.id) {
            toggleAudio();
          } else {
            playArticleAudio(currentArticle);
          }
          break;
        }
        if (audio.article && audio.article.id === currentArticle.id && audio.queue && audio.playing) {
          toggleAudio();
        } else {
          const start = audio.article && audio.article.id === currentArticle.id ? audio.index : 0;
          playSentenceAt(currentArticle, start, { queue: true, scroll: true });
        }
        break;
      }
      case "set-view": {
        setView(el.dataset.view);
        break;
      }
      case "toggle-zh": {
        setShowZh(!settings.showZh);
        break;
      }
      case "font-dec": {
        adjustFont(-0.05);
        break;
      }
      case "font-inc": {
        adjustFont(0.05);
        break;
      }
      case "set-mode": {
        setMode(el.dataset.mode);
        break;
      }
      case "lesson-tab": {
        lessonTab = el.dataset.tab;
        $$('[data-action="lesson-tab"]').forEach((b) => b.classList.toggle("is-active", b === el));
        const nouns = $("#gloss-nouns");
        const phrases = $("#gloss-phrases");
        if (nouns) nouns.hidden = lessonTab !== "nouns";
        if (phrases) phrases.hidden = lessonTab !== "phrases";
        break;
      }
      case "open-translation": {
        openTranslation();
        break;
      }
      case "trans-mode": {
        translationMode = el.dataset.mode;
        $$('[data-action="trans-mode"]').forEach((b) => b.classList.toggle("is-active", b === el));
        renderTranslationBody();
        break;
      }
      case "finish": {
        if (!currentArticle) break;
        if (progress[currentArticle.id] && progress[currentArticle.id].done) {
          toast("这篇已经完成了，可以再听一遍。");
        } else {
          completeArticle(currentArticle, false);
        }
        break;
      }
      case "toggle-theme": {
        settings.theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
        saveSettings();
        applyTheme();
        const btn = $('[data-action="toggle-theme"]');
        if (btn) btn.innerHTML = icon(settings.theme === "dark" ? "sun" : "moon");
        break;
      }
      case "set-theme": {
        settings.theme = el.dataset.value;
        saveSettings();
        applyTheme();
        if (currentScreen === "profile") render();
        break;
      }
      case "toggle-setting": {
        const key = el.dataset.key;
        if (key === "showZh") {
          settings.showZh = !settings.showZh;
          saveSettings();
          render();
        } else if (key === "autoSpeak") {
          settings.autoSpeak = !settings.autoSpeak;
          saveSettings();
          el.classList.toggle("is-on", settings.autoSpeak);
          el.setAttribute("aria-pressed", String(settings.autoSpeak));
        }
        break;
      }
      case "set-font": {
        settings.fontScale = Number(el.dataset.value);
        saveSettings();
        const reader = $(".reader");
        if (reader) reader.style.setProperty("--reader-scale", String(settings.fontScale));
        render();
        break;
      }
      case "set-rate": {
        setRate(el.dataset.value);
        break;
      }
      case "export-data": {
        exportData();
        break;
      }
      case "reset-data": {
        if (confirm("确定清空全部学习数据？生词、进度和设置都会被删除，且无法恢复。")) {
          Object.values(STORAGE).forEach((key) => localStorage.removeItem(key));
          location.reload();
        }
        break;
      }
      case "vocab-filter": {
        vocabFilter = el.dataset.filter;
        $$('[data-action="vocab-filter"]').forEach((b) => b.classList.toggle("is-active", b === el));
        applyVocabFilter();
        break;
      }
      case "delete-word": {
        const term = el.dataset.term;
        const i = words.findIndex((w) => w.term === term);
        if (i >= 0) {
          words.splice(i, 1);
          saveWords();
          toast("已删除");
          render();
        }
        break;
      }
      case "start-review": {
        startReview(el.dataset.all === "true");
        break;
      }
      case "reveal": {
        if (review) {
          review.revealed = true;
          renderReview();
        }
        break;
      }
      case "grade": {
        if (!review) break;
        const w = wordFor(review.queue[review.index]);
        gradeWord(w, el.dataset.grade);
        review.counts[el.dataset.grade] = (review.counts[el.dataset.grade] || 0) + 1;
        review.index++;
        review.revealed = false;
        renderReview();
        break;
      }
      case "restart-review": {
        review = null;
        if (dueWords().length) startReview(false);
        else startReview(true);
        break;
      }
      default:
        break;
    }
  }

  function exportData() {
    const payload = {
      exportedAt: new Date().toISOString(),
      app: "越读 Việt Đọc",
      settings,
      progress,
      words,
      stats,
    };
    try {
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `viendoc-backup-${dayKey()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      toast("已导出学习数据");
    } catch (err) {
      toast("导出失败，请检查浏览器权限。");
    }
  }

  /* ----------------------------------------------------------------------
     Global listeners
     ---------------------------------------------------------------------- */

  document.addEventListener("click", (event) => {
    const el = event.target.closest("[data-action]");
    if (el) handleAction(el, event);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      const modal = $("#modal-root");
      const sheet = $("#sheet-root");
      if (modal && modal.innerHTML) {
        closeModal();
        return;
      }
      if (sheet && sheet.innerHTML) {
        closeSheet();
        return;
      }
      if (audio.article) stopPlayer(true);
      return;
    }
    if ((event.key === "Enter" || event.key === " ") && event.target.matches(".chunk")) {
      event.preventDefault();
      event.target.click();
    }
  });

  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== " ") return;
      if (event.target.matches("input,textarea,button,select,a") || event.target.closest("[data-action]")) return;
      if (document.body.dataset.screen !== "reader" || !audio.article) return;
      event.preventDefault();
      toggleAudio();
    },
    true
  );

  const skipLink = $(".skip-link");
  if (skipLink) {
    skipLink.addEventListener("click", (event) => {
      event.preventDefault();
      const main = document.getElementById("main");
      if (main) {
        main.setAttribute("tabindex", "-1");
        main.focus();
      }
    });
  }

  const playerToggle = $("#player-toggle");  if (playerToggle) playerToggle.addEventListener("click", toggleAudio);
  const playerPrev = $("#player-prev");
  if (playerPrev) playerPrev.addEventListener("click", () => stepSentence(-1));
  const playerNext = $("#player-next");
  if (playerNext) playerNext.addEventListener("click", () => stepSentence(1));
  const playerClose = $("#player-close");
  if (playerClose) playerClose.addEventListener("click", () => stopPlayer(true));
  const playerSpeed = $("#player-speed");
  if (playerSpeed) {
    playerSpeed.addEventListener("click", () => {
      const i = RATES.indexOf(settings.rate);
      setRate(RATES[(i + 1) % RATES.length]);
    });
  }

  window.addEventListener("hashchange", render);

  /* ----------------------------------------------------------------------
     Init
     ---------------------------------------------------------------------- */

  function init() {
    applyTheme();
    touchStreak();
    if (!location.hash) {
      try {
        history.replaceState(null, "", "#/library");
      } catch (err) {
        location.hash = "#/library";
      }
    }
    if (!ARTICLES.length) {
      $("#app").innerHTML = `<main class="page"><div class="empty-state" style="margin-top:60px"><span class="emoji">📚</span><h2>内容还没有加载</h2><p>请确认 data/content.js 存在，然后刷新页面。</p></div></main>`;
      return;
    }
    render();
  }

  init();
})();

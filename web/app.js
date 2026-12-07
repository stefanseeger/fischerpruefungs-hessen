/* Open Fischerprüfung – Hessen (Lernen, Üben & Probeklausur) */

const STORAGE_KEY = "fischerpruefung_hessen_progress_v1";
const LEGACY_STORAGE_KEY = "fk_hessen_progress_v1";
const THEME_STORAGE_KEY = "fischerpruefung_hessen_theme";
const LEARN_DONE_STORAGE_KEY = "fischerpruefung_hessen_learn_done_v1";
const VIEW_STORAGE_KEY = "fischerpruefung_hessen_view_v1";
const VALID_VIEWS = new Set(["learn", "practice", "exam"]);
const VIEW_TO_SLUG = { learn: "lernen", practice: "ueben", exam: "probeklausur" };
const SLUG_TO_VIEW = {
  lernen: "learn",
  learn: "learn",
  ueben: "practice",
  practice: "practice",
  probeklausur: "exam",
  probepruefung: "exam",
  exam: "exam",
};
const EXAM_DURATION_SECONDS = 120 * 60; // 120 Minuten nach HFischV
const EXAM_QUESTIONS_PER_CAT = 12;      // 12 Fragen * 5 Sachgebiete = 60 Fragen
const EXAM_MIN_TOTAL = 45;              // Mindestens 45/60 gesamt
const EXAM_MIN_PER_CAT = 9;             // Mindestens 9/12 pro Sachgebiet

function loadInitialView() {
  try {
    const saved = localStorage.getItem(VIEW_STORAGE_KEY);
    if (saved && VALID_VIEWS.has(saved)) return saved;
  } catch {
    // Ignore storage errors
  }
  return "learn";
}

const state = {
  activeView: loadInitialView(),
  questions: [],
  categories: [],
  progress: loadProgress(),
  learn: {
    categories: [],
    activeCat: "all",
    query: "",
    doneTopics: loadLearnDone(),
    modalQuestion: null,
    modalAnsweredKey: null,
  },
  random: {
    items: [],
    pos: 0,
    score: 0,
    answered: false,
    selectedKey: null,
  },
  exam: {
    active: false,
    items: [],
    answers: {},
    flagged: new Set(),
    currentIdx: 0,
    remainingSeconds: EXAM_DURATION_SECONDS,
    timerId: null,
    results: null,
    activeHistoryIdx: null,
    reviewFilter: "all",
    reviewCat: "all",
    promptedAllAnswered: false,
  },
};

let isApplyingRoute = false;
let lastAppliedHash = "";

function getCatIdByKategorie(kategorie) {
  return state.learn.categories.find((c) => c.kategorie === kategorie)?.id || null;
}

function getKategorieByCatId(catId) {
  return state.learn.categories.find((c) => c.id === catId)?.kategorie || null;
}

function updateDocumentTitle() {
  const base = "Open Fischerprüfung (Hessen)";
  if (state.activeView === "learn") {
    const cat = state.learn.categories.find((c) => c.id === state.learn.activeCat);
    document.title = cat ? `Lernen – ${cat.shortTitle} | ${base}` : `Lernen | ${base}`;
    return;
  }
  if (state.activeView === "practice") {
    const randomScreen = document.getElementById("randomPracticeScreen");
    if (randomScreen && !randomScreen.classList.contains("hidden")) {
      document.title = `Üben – Zufallsrunde | ${base}`;
      return;
    }
    const catFilter = document.getElementById("catalogCategoryFilter")?.value;
    const cat = state.learn.categories.find((c) => c.kategorie === catFilter);
    document.title = cat ? `Üben – ${cat.shortTitle} | ${base}` : `Üben | ${base}`;
    return;
  }
  if (state.exam.active) {
    document.title = `Probeklausur – Aktiv | ${base}`;
    return;
  }
  const resultsScreen = document.getElementById("examResultsScreen");
  if (resultsScreen && !resultsScreen.classList.contains("hidden")) {
    document.title = `Probeklausur – Auswertung | ${base}`;
    return;
  }
  document.title = `Probeklausur | ${base}`;
}

function buildCurrentRouteHash() {
  if (state.activeView === "learn") {
    if (state.learn.activeCat && state.learn.activeCat !== "all") {
      return `#/${VIEW_TO_SLUG.learn}/${state.learn.activeCat}`;
    }
    return `#/${VIEW_TO_SLUG.learn}`;
  }
  if (state.activeView === "practice") {
    const randomScreen = document.getElementById("randomPracticeScreen");
    if (randomScreen && !randomScreen.classList.contains("hidden")) {
      return `#/${VIEW_TO_SLUG.practice}/runde`;
    }
    const catFilter = document.getElementById("catalogCategoryFilter")?.value;
    const catId = catFilter && catFilter !== "all" ? getCatIdByKategorie(catFilter) : null;
    return catId ? `#/${VIEW_TO_SLUG.practice}/${catId}` : `#/${VIEW_TO_SLUG.practice}`;
  }
  if (state.exam.active) {
    return `#/${VIEW_TO_SLUG.exam}/aktiv`;
  }
  const resultsScreen = document.getElementById("examResultsScreen");
  if (resultsScreen && !resultsScreen.classList.contains("hidden")) {
    return state.exam.activeHistoryIdx !== null && state.exam.activeHistoryIdx !== undefined
      ? `#/${VIEW_TO_SLUG.exam}/auswertung/${state.exam.activeHistoryIdx}`
      : `#/${VIEW_TO_SLUG.exam}/auswertung`;
  }
  return `#/${VIEW_TO_SLUG.exam}`;
}

function pushRoute(hash, replace = false) {
  if (isApplyingRoute || !hash) return;
  const currentHash = window.location.hash || "";
  if (currentHash.startsWith("#sync=") && !replace) return;

  lastAppliedHash = hash;
  updateDocumentTitle();
  if (currentHash === hash) return;
  if (replace) {
    history.replaceState(null, "", hash);
  } else {
    history.pushState(null, "", hash);
  }
}

function parseRouteHash(rawHash = window.location.hash || "") {
  if (rawHash.startsWith("#sync=")) {
    return { type: "sync" };
  }
  const cleaned = rawHash.replace(/^#\/?/, "").trim();
  if (!cleaned) return null;
  const parts = cleaned.split("/").filter(Boolean);
  const view = SLUG_TO_VIEW[(parts[0] || "").toLowerCase()];
  if (!view) return null;
  return {
    type: "route",
    view,
    sub1: parts[1] || null,
    sub2: parts[2] || null,
  };
}

function applyRouteFromHash({ replaceInvalid = false, scroll = true } = {}) {
  const rawHash = window.location.hash || "";
  if (rawHash.startsWith("#sync=")) {
    checkIncomingSync();
    return;
  }

  const parsed = parseRouteHash(rawHash);
  if (!parsed) {
    switchView(state.activeView, { force: true, scroll: false, updateHistory: false });
    if (replaceInvalid || rawHash) {
      pushRoute(buildCurrentRouteHash(), true);
    }
    return;
  }

  if (
    state.exam.active &&
    !(parsed.view === "exam" && parsed.sub1 === "aktiv") &&
    !confirm("Eine Probeklausur läuft gerade (Timer läuft im Hintergrund weiter). Trotzdem den Bereich wechseln?")
  ) {
    lastAppliedHash = `#/${VIEW_TO_SLUG.exam}/aktiv`;
    history.pushState(null, "", lastAppliedHash);
    updateDocumentTitle();
    return;
  }

  isApplyingRoute = true;
  try {
    if (parsed.view === "learn") {
      switchView("learn", { force: true, scroll: false, updateHistory: false });
      const validCat = parsed.sub1 && getKategorieByCatId(parsed.sub1) ? parsed.sub1 : null;
      state.learn.activeCat = validCat || "all";
      renderLearnCategoryPills();
      renderLearnSidebar();
      renderLearnContent();

      const topicEl = validCat && parsed.sub2 ? document.getElementById(`topic-${parsed.sub2}`) : null;
      if (topicEl) {
        topicEl.open = true;
        if (scroll) topicEl.scrollIntoView({ behavior: "smooth", block: "start" });
      } else if (validCat) {
        if (scroll) scrollToLearnCategory(validCat);
      } else if (scroll) {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }

      if (replaceInvalid && ((parsed.sub1 && !validCat) || (parsed.sub2 && !topicEl))) {
        history.replaceState(null, "", buildCurrentRouteHash());
      }
    } else if (parsed.view === "practice") {
      switchView("practice", { force: true, scroll: false, updateHistory: false });
      if (parsed.sub1 === "runde" && state.random.items.length > 0) {
        document.getElementById("practiceHomeScreen").classList.add("hidden");
        document.getElementById("randomPracticeScreen").classList.remove("hidden");
        renderRandomQuestion();
      } else {
        document.getElementById("randomPracticeScreen").classList.add("hidden");
        document.getElementById("practiceHomeScreen").classList.remove("hidden");
        const kat = parsed.sub1 ? getKategorieByCatId(parsed.sub1) : null;
        const filterEl = document.getElementById("catalogCategoryFilter");
        if (filterEl) filterEl.value = kat || "all";

        document
          .querySelectorAll('#randomCategoryCheckboxes input[type="checkbox"]')
          .forEach((cb) => {
            cb.checked = kat ? cb.value === kat : true;
          });
        updateRandomPromptCounts();
        renderCatalogResults(false);

        if (replaceInvalid && parsed.sub1 && !kat) {
          history.replaceState(null, "", `#/${VIEW_TO_SLUG.practice}`);
        }
      }
      if (scroll) window.scrollTo({ top: 0, behavior: "smooth" });
    } else if (parsed.view === "exam") {
      switchView("exam", { force: true, scroll: false, updateHistory: false });
      if (parsed.sub1 === "aktiv" && state.exam.active) {
        document.getElementById("examStartScreen").classList.add("hidden");
        document.getElementById("examResultsScreen").classList.add("hidden");
        document.getElementById("examActiveScreen").classList.remove("hidden");
      } else if (parsed.sub1 === "auswertung") {
        const idx =
          parsed.sub2 !== null && /^\d+$/.test(parsed.sub2) ? Number(parsed.sub2) : null;
        if (idx !== null && state.progress.examHistory[idx]?.items?.length) {
          openSavedExam(idx, { updateHistory: false });
        } else if (state.exam.results) {
          document.getElementById("examStartScreen").classList.add("hidden");
          document.getElementById("examActiveScreen").classList.add("hidden");
          renderExamResults();
        } else {
          document.getElementById("examActiveScreen").classList.add("hidden");
          document.getElementById("examResultsScreen").classList.add("hidden");
          document.getElementById("examStartScreen").classList.remove("hidden");
          if (replaceInvalid) {
            history.replaceState(null, "", `#/${VIEW_TO_SLUG.exam}`);
          }
        }
      } else {
        document.getElementById("examActiveScreen").classList.add("hidden");
        document.getElementById("examResultsScreen").classList.add("hidden");
        document.getElementById("examStartScreen").classList.remove("hidden");
        if (replaceInvalid && parsed.sub1) {
          history.replaceState(null, "", `#/${VIEW_TO_SLUG.exam}`);
        }
      }
      if (scroll) window.scrollTo({ top: 0, behavior: "smooth" });
    }
  } finally {
    isApplyingRoute = false;
  }

  lastAppliedHash = window.location.hash || buildCurrentRouteHash();
  updateModeGuideVisibility();
  updateDocumentTitle();
}

function handleRouteChange() {
  const hash = window.location.hash || "";
  if (hash.startsWith("#sync=")) {
    checkIncomingSync();
    return;
  }
  if (hash === lastAppliedHash) return;
  applyRouteFromHash({ replaceInvalid: true, scroll: true });
}

function loadProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        examHistory: parsed.examHistory || [],
        questionStatus: parsed.questionStatus || {},
      };
    }
  } catch {
    // Ignore corrupted storage
  }
  return {
    examHistory: [],
    questionStatus: {},
  };
}

function saveProgress() {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      examHistory: state.progress.examHistory.slice(0, 10),
      questionStatus: state.progress.questionStatus,
    })
  );
  syncAllProgressViews();
}

function syncQuestionStatusFromExamHistory() {
  if (state.questions.length === 0 || !Array.isArray(state.progress.examHistory)) {
    return false;
  }
  const qByUid = new Map(state.questions.map((q) => [questionUid(q), q]));
  let changed = false;

  [...state.progress.examHistory].reverse().forEach((entry) => {
    if (!entry || !Array.isArray(entry.items)) return;
    entry.items.forEach((saved) => {
      if (!saved || !saved.u) return;
      const uid = `${saved.k}::${saved.n}`;
      if (state.progress.questionStatus[uid]) return;
      const fullQ = qByUid.get(uid);
      if (!fullQ) return;
      state.progress.questionStatus[uid] =
        saved.u === fullQ.richtige_antwort ? "correct" : "wrong";
      changed = true;
    });
  });

  return changed;
}

function getTopicQuestionStats(cat, topic) {
  const uids = new Set();
  topic.facts.forEach((f) => {
    f.q.forEach((num) => uids.add(`${cat.kategorie}::${num}`));
  });
  let correct = 0;
  let wrong = 0;
  uids.forEach((uid) => {
    const status = state.progress.questionStatus[uid];
    if (status === "correct") correct += 1;
    else if (status === "wrong") wrong += 1;
  });
  return {
    total: uids.size,
    correct,
    wrong,
    open: uids.size - correct - wrong,
  };
}

function getCategoryQuestionStats(kategorie) {
  const catQuestions = state.questions.filter((q) => q.kategorie === kategorie);
  let correct = 0;
  let wrong = 0;
  catQuestions.forEach((q) => {
    const status = state.progress.questionStatus[questionUid(q)];
    if (status === "correct") correct += 1;
    else if (status === "wrong") wrong += 1;
  });
  return {
    total: catQuestions.length,
    correct,
    wrong,
    open: catQuestions.length - correct - wrong,
  };
}

function autoMarkCompletedLearnTopics() {
  let changed = false;
  state.learn.categories.forEach((cat) => {
    cat.topics.forEach((topic) => {
      if (state.learn.doneTopics.has(topic.id)) return;
      const stats = getTopicQuestionStats(cat, topic);
      if (stats.total > 0 && stats.correct === stats.total) {
        state.learn.doneTopics.add(topic.id);
        changed = true;
      }
    });
  });
  if (changed) {
    saveLearnDone();
    renderLearnSidebar();
  }
  return changed;
}

function syncLearnProgressUi() {
  autoMarkCompletedLearnTopics();
  const totalTopics = state.learn.categories.reduce((acc, c) => acc + c.topics.length, 0);
  const doneCount = state.learn.categories.reduce(
    (acc, c) => acc + c.topics.filter((t) => state.learn.doneTopics.has(t.id)).length,
    0
  );
  const totalQuestions = state.questions.length || 563;
  const totalCorrect = state.questions.filter(
    (q) => state.progress.questionStatus[questionUid(q)] === "correct"
  ).length;

  const summaryEl = document.getElementById("learnProgressSummary");
  if (summaryEl) {
    summaryEl.textContent = `${doneCount} / ${totalTopics} Themen gelernt · ${totalCorrect} / ${totalQuestions} Fragen richtig`;
  }
  updateModeGuideMeta();

  document.querySelectorAll(".learn-ref-chip[data-uid]").forEach((chip) => {
    const uid = chip.dataset.uid;
    const status = state.progress.questionStatus[uid];
    chip.classList.toggle("is-correct", status === "correct");
    chip.classList.toggle("is-wrong", status === "wrong");
    const num = uid.split("::")[1] || "";
    const statusLabel = status === "correct" ? "Richtig" : status === "wrong" ? "Falsch" : "Offen";
    chip.title = `Originalfrage Nr. ${num} öffnen (${statusLabel})`;
  });

  state.learn.categories.forEach((cat) => {
    const catStatEl = document.querySelector(`.learn-cat-qstat[data-cat-id="${cat.id}"]`);
    if (catStatEl) {
      const catStats = getCategoryQuestionStats(cat.kategorie);
      const wrongPart = catStats.wrong > 0 ? ` · ${catStats.wrong} falsch` : "";
      catStatEl.textContent = `${cat.kategorie} · ${catStats.correct}/${catStats.total} richtig${wrongPart}`;
    }

    cat.topics.forEach((topic) => {
      const topicCard = document.getElementById(`topic-${topic.id}`);
      if (topicCard) {
        const isDone = state.learn.doneTopics.has(topic.id);
        topicCard.classList.toggle("done", isDone);
        const cb = topicCard.querySelector(".learn-done-toggle input");
        if (cb) cb.checked = isDone;
      }

      const topicStatEl = document.querySelector(`.learn-topic-qstat[data-topic-id="${topic.id}"]`);
      if (topicStatEl) {
        const stats = getTopicQuestionStats(cat, topic);
        topicStatEl.textContent = `${stats.correct}/${stats.total} richtig`;
        topicStatEl.classList.toggle("all-correct", stats.total > 0 && stats.correct === stats.total);
      }
    });
  });
}

function updateModeGuideVisibility() {
  const guide = document.getElementById("modeGuide");
  if (!guide) return;
  const randomScreen = document.getElementById("randomPracticeScreen");
  const randomActive = Boolean(randomScreen && !randomScreen.classList.contains("hidden"));
  const hideGuide =
    (state.activeView === "exam" && state.exam.active) ||
    (state.activeView === "practice" && randomActive);
  guide.classList.toggle("hidden", hideGuide);
}

function updateModeGuideMeta() {
  const totalTopics = state.learn.categories.reduce((acc, c) => acc + c.topics.length, 0);
  const doneTopics = state.learn.categories.reduce(
    (acc, c) => acc + c.topics.filter((t) => state.learn.doneTopics.has(t.id)).length,
    0
  );
  const metaLearn = document.getElementById("modeMetaLearn");
  if (metaLearn) {
    metaLearn.textContent =
      totalTopics > 0 ? `${doneTopics} / ${totalTopics} Themen gelernt` : "Kompaktwissen";
  }

  const totalQuestions = state.questions.length || 563;
  const correctCount = state.questions.filter(
    (q) => state.progress.questionStatus[questionUid(q)] === "correct"
  ).length;
  const wrongCount = state.questions.filter(
    (q) => state.progress.questionStatus[questionUid(q)] === "wrong"
  ).length;
  const metaPractice = document.getElementById("modeMetaPractice");
  if (metaPractice) {
    metaPractice.textContent =
      wrongCount > 0
        ? `${correctCount} / ${totalQuestions} richtig · ${wrongCount} falsch`
        : `${correctCount} / ${totalQuestions} richtig`;
  }

  const metaExam = document.getElementById("modeMetaExam");
  if (metaExam) {
    const history = state.progress.examHistory || [];
    if (history.length === 0) {
      metaExam.textContent = "Noch keine Klausur";
    } else {
      const passedCount = history.filter((h) => h.passed).length;
      const label = history.length === 1 ? "Klausur" : "Klausuren";
      metaExam.textContent = `${history.length} ${label} · ${passedCount} bestanden`;
    }
  }
}

function syncAllProgressViews() {
  updateCatalogStat();
  updateRandomPromptCounts();
  syncLearnProgressUi();
  updateModeGuideMeta();

  if (state.activeView === "practice" && state.questions.length > 0) {
    const statusFilterEl = document.getElementById("catalogStatusFilter");
    if ((statusFilterEl && statusFilterEl.value !== "all") || !catalogVirtualSpacer) {
      renderCatalogResults(false);
    } else {
      renderCatalogVirtualWindow();
    }
    if (selectedCatalogQuestion) {
      renderSelectedCatalogQuestion();
    }
  }
}

function loadLearnDone() {
  try {
    const raw = localStorage.getItem(LEARN_DONE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return new Set(parsed);
    }
  } catch {
    // Ignore corrupted storage
  }
  return new Set();
}

function saveLearnDone() {
  localStorage.setItem(
    LEARN_DONE_STORAGE_KEY,
    JSON.stringify([...state.learn.doneTopics])
  );
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function updateCatalogStat() {
  const el = document.getElementById("catalogStat");
  if (!el || state.questions.length === 0) return;
  const correct = state.questions.filter(
    (q) => state.progress.questionStatus[questionUid(q)] === "correct"
  ).length;
  const wrong = state.questions.filter(
    (q) => state.progress.questionStatus[questionUid(q)] === "wrong"
  ).length;
  const open = state.questions.length - correct - wrong;
  el.textContent = `Richtig: ${correct} · Falsch: ${wrong} · Offen: ${open}`;
}

function optionNum(key) {
  return { a: "1", b: "2", c: "3", d: "4" }[key] || key;
}

function questionUid(q) {
  return `${q.kategorie}::${q.nummer}`;
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function populateReviewCategories() {
  const reviewSelect = document.getElementById("reviewCategoryFilter");
  const catalogSelect = document.getElementById("catalogCategoryFilter");
  state.categories.forEach((cat) => {
    const opt = document.createElement("option");
    opt.value = cat;
    opt.textContent = cat;
    reviewSelect.appendChild(opt);

    const opt2 = document.createElement("option");
    opt2.value = cat;
    opt2.textContent = cat;
    catalogSelect.appendChild(opt2);
  });
}

function renderExamHistory() {
  const box = document.getElementById("examHistoryBox");
  const list = document.getElementById("examHistoryList");
  const history = state.progress.examHistory;
  updateModeGuideMeta();
  if (!history.length) {
    box.classList.add("hidden");
    return;
  }
  box.classList.remove("hidden");
  list.innerHTML = "";
  history.forEach((h, idx) => {
    const row = document.createElement("div");
    row.className = "history-item";
    row.innerHTML = `
      <span>${h.date} · Dauer: ${formatTime(h.elapsedSeconds)}</span>
      <span><strong>${h.totalCorrect} / 60</strong></span>
      <span class="badge ${h.passed ? "badge-success" : "badge-danger"}">
        ${h.passed ? "Bestanden" : "Nicht bestanden"}
      </span>
    `;
    if (Array.isArray(h.items) && h.items.length > 0) {
      const viewBtn = document.createElement("button");
      viewBtn.className = "btn btn-ghost small";
      viewBtn.textContent = "Auswertung";
      viewBtn.addEventListener("click", () => openSavedExam(idx));
      row.appendChild(viewBtn);
    }
    list.appendChild(row);
  });
}

function openSavedExam(historyIdx, { updateHistory = true } = {}) {
  const entry = state.progress.examHistory[historyIdx];
  if (!entry || !Array.isArray(entry.items)) return;

  const qByUid = new Map(state.questions.map((q) => [questionUid(q), q]));
  const items = [];
  const answers = {};
  entry.items.forEach((saved, idx) => {
    const fullQ = qByUid.get(`${saved.k}::${saved.n}`);
    if (fullQ) {
      items.push(fullQ);
      if (saved.u) answers[idx] = saved.u;
    }
  });

  state.exam.items = items;
  state.exam.answers = answers;
  state.exam.activeHistoryIdx = historyIdx;
  state.exam.reviewFilter = "all";
  state.exam.reviewCat = "all";
  state.exam.results = {
    totalCorrect: entry.totalCorrect,
    perCategory: entry.perCategory,
    failedCategories: entry.failedCategories || [],
    passed: entry.passed,
    elapsedSeconds: entry.elapsedSeconds,
    autoSubmitted: Boolean(entry.autoSubmitted),
  };

  document.getElementById("examStartScreen").classList.add("hidden");
  document.getElementById("examActiveScreen").classList.add("hidden");
  renderExamResults();
  updateModeGuideVisibility();
  if (updateHistory) {
    pushRoute(`#/${VIEW_TO_SLUG.exam}/auswertung/${historyIdx}`);
  }
}

function startExam() {
  const items = [];
  state.categories.forEach((cat) => {
    const catPool = state.questions.filter((q) => q.kategorie === cat);
    items.push(...shuffle(catPool).slice(0, EXAM_QUESTIONS_PER_CAT));
  });

  if (state.exam.timerId) clearInterval(state.exam.timerId);

  state.exam = {
    active: true,
    items,
    answers: {},
    flagged: new Set(),
    currentIdx: 0,
    remainingSeconds: EXAM_DURATION_SECONDS,
    timerId: null,
    results: null,
    activeHistoryIdx: null,
    reviewFilter: "all",
    reviewCat: "all",
    promptedAllAnswered: false,
  };

  document.getElementById("examStartScreen").classList.add("hidden");
  document.getElementById("examResultsScreen").classList.add("hidden");
  document.getElementById("examActiveScreen").classList.remove("hidden");
  updateModeGuideVisibility();
  pushRoute(`#/${VIEW_TO_SLUG.exam}/aktiv`);

  updateTimerDisplay();
  state.exam.timerId = setInterval(() => {
    state.exam.remainingSeconds -= 1;
    updateTimerDisplay();
    if (state.exam.remainingSeconds <= 0) {
      finishExam(true);
    }
  }, 1000);

  renderExamQuestion();
  renderExamNavigator();
}

function updateTimerDisplay() {
  const el = document.getElementById("examTimer");
  el.textContent = formatTime(Math.max(0, state.exam.remainingSeconds));
  el.classList.toggle("urgent", state.exam.remainingSeconds <= 600);
}

function renderExamQuestion() {
  const { items, currentIdx, answers, flagged } = state.exam;
  const q = items[currentIdx];
  const answeredCount = Object.keys(answers).length;

  document.getElementById("examQuestionCounter").textContent = `Frage ${currentIdx + 1} / ${items.length}`;
  document.getElementById("examAnsweredCounter").textContent = `${answeredCount} / ${items.length} beantwortet`;
  document.getElementById("examCurrentCategory").textContent = q.kategorie;
  document.getElementById("examCatalogNumber").textContent = `Katalog-Nr. ${q.nummer}`;
  document.getElementById("examQuestionText").textContent = q.frage;

  const flagBtn = document.getElementById("flagExamQuestionBtn");
  flagBtn.textContent = flagged.has(currentIdx) ? "★ Markierung entfernen" : "☆ Markieren";

  const submitBtn = document.getElementById("submitExamBtn");
  const allAnswered = answeredCount === items.length;
  submitBtn.classList.toggle("btn-success", allAnswered);
  submitBtn.classList.toggle("btn-danger", !allAnswered);

  document.getElementById("examPrevBtn").disabled = currentIdx === 0;
  document.getElementById("examNextBtn").disabled = false;

  const optContainer = document.getElementById("examOptionsList");
  optContainer.innerHTML = "";
  Object.entries(q.antwortmoeglichkeiten).forEach(([key, text]) => {
    const btn = document.createElement("button");
    btn.className = "option-btn";
    if (answers[currentIdx] === key) btn.classList.add("selected");
    btn.innerHTML = `<span class="option-key">${optionNum(key)}</span><span>${text}</span>`;
    btn.addEventListener("click", () => {
      state.exam.answers[currentIdx] = key;
      renderExamQuestion();
      renderExamNavigator();
      if (
        !state.exam.promptedAllAnswered &&
        Object.keys(state.exam.answers).length === state.exam.items.length
      ) {
        state.exam.promptedAllAnswered = true;
        setTimeout(() => {
          if (confirm("Alle 60 Fragen sind beantwortet! Möchtest du die Klausur jetzt abgeben?")) {
            finishExam(false);
          }
        }, 50);
      }
    });
    optContainer.appendChild(btn);
  });
}

function renderExamNavigator() {
  const grid = document.getElementById("examNavGrid");
  grid.innerHTML = "";

  state.categories.forEach((cat, catIdx) => {
    const wrapper = document.createElement("div");
    const label = document.createElement("div");
    label.className = "nav-cat-label";
    label.textContent = cat;
    wrapper.appendChild(label);

    const cells = document.createElement("div");
    cells.className = "nav-cat-cells";

    const start = catIdx * EXAM_QUESTIONS_PER_CAT;
    for (let i = start; i < start + EXAM_QUESTIONS_PER_CAT; i++) {
      const cell = document.createElement("button");
      cell.className = "nav-cell";
      cell.textContent = String(i + 1);
      if (state.exam.answers[i] !== undefined) cell.classList.add("answered");
      if (state.exam.flagged.has(i)) cell.classList.add("flagged");
      if (i === state.exam.currentIdx) cell.classList.add("current");

      cell.addEventListener("click", () => {
        state.exam.currentIdx = i;
        renderExamQuestion();
        renderExamNavigator();
      });
      cells.appendChild(cell);
    }

    wrapper.appendChild(cells);
    grid.appendChild(wrapper);
  });
}

function finishExam(autoSubmitted = false) {
  if (!state.exam.active) return;
  if (!autoSubmitted) {
    const unanswered = state.exam.items.length - Object.keys(state.exam.answers).length;
    if (unanswered > 0 && !confirm(`Es sind noch ${unanswered} Fragen unbeantwortet. Klausur jetzt abgeben?`)) {
      return;
    }
  }

  clearInterval(state.exam.timerId);
  state.exam.active = false;

  const elapsedSeconds = EXAM_DURATION_SECONDS - Math.max(0, state.exam.remainingSeconds);
  const perCategory = {};
  state.categories.forEach((cat) => {
    perCategory[cat] = { correct: 0, total: EXAM_QUESTIONS_PER_CAT };
  });

  let totalCorrect = 0;
  state.exam.items.forEach((q, idx) => {
    const userAns = state.exam.answers[idx];
    const uid = questionUid(q);
    if (userAns === q.richtige_antwort) {
      totalCorrect += 1;
      perCategory[q.kategorie].correct += 1;
      state.progress.questionStatus[uid] = "correct";
    } else if (userAns !== undefined) {
      state.progress.questionStatus[uid] = "wrong";
    }
  });

  const failedCategories = state.categories.filter(
    (cat) => perCategory[cat].correct < EXAM_MIN_PER_CAT
  );
  const passed = totalCorrect >= EXAM_MIN_TOTAL && failedCategories.length === 0;

  state.exam.results = {
    totalCorrect,
    perCategory,
    failedCategories,
    passed,
    elapsedSeconds,
    autoSubmitted,
  };

  state.progress.examHistory.unshift({
    date: new Date().toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" }),
    totalCorrect,
    passed,
    elapsedSeconds,
    autoSubmitted,
    perCategory,
    failedCategories,
    items: state.exam.items.map((q, idx) => ({
      k: q.kategorie,
      n: q.nummer,
      u: state.exam.answers[idx] ?? null,
    })),
  });
  state.exam.activeHistoryIdx = 0;
  saveProgress();
  renderExamHistory();
  renderExamResults();
  updateModeGuideVisibility();
  pushRoute(`#/${VIEW_TO_SLUG.exam}/auswertung/0`, true);
}

function renderExamResults() {
  document.getElementById("examActiveScreen").classList.add("hidden");
  document.getElementById("examResultsScreen").classList.remove("hidden");

  const { totalCorrect, perCategory, failedCategories, passed, elapsedSeconds, autoSubmitted } =
    state.exam.results;
  const pct = Math.round((totalCorrect / 60) * 100);

  let reason = "";
  if (passed) {
    reason = `Glückwunsch! Du hast ${totalCorrect} von 60 Fragen richtig (mind. 45 erforderlich) und in allen 5 Sachgebieten mindestens 9 von 12 Punkten erreicht.`;
  } else {
    const reasons = [];
    if (totalCorrect < EXAM_MIN_TOTAL) {
      reasons.push(`Gesamtpunktzahl ${totalCorrect}/60 (mind. 45 erforderlich)`);
    }
    if (failedCategories.length > 0) {
      reasons.push(`unter 9/12 in: ${failedCategories.join(", ")}`);
    }
    reason = `Nicht bestanden (${reasons.join(" · ")}).`;
  }

  const banner = document.getElementById("resultBanner");
  banner.className = `card result-banner ${passed ? "pass" : "fail"}`;
  banner.innerHTML = `
    <span class="badge ${passed ? "badge-success" : "badge-danger"}">
      ${passed ? "PRÜFUNG BESTANDEN" : "NICHT BESTANDEN"}
    </span>
    <h1>${totalCorrect} / 60 Fragen richtig (${pct} %)</h1>
    <p>${reason}</p>
    <p class="muted small">
      Benötigte Zeit: ${formatTime(elapsedSeconds)} von 120:00
      ${autoSubmitted ? " · (Zeit abgelaufen – automatisch abgegeben)" : ""}
    </p>
  `;

  const catGrid = document.getElementById("categoryResultsGrid");
  catGrid.innerHTML = state.categories
    .map((cat) => {
      const { correct, total } = perCategory[cat];
      const catPass = correct >= EXAM_MIN_PER_CAT;
      const catPct = Math.round((correct / total) * 100);
      return `
        <div class="cat-result-card ${catPass ? "pass" : "fail"}">
          <div class="review-item-head">
            <strong>${cat}</strong>
            <span class="badge ${catPass ? "badge-success" : "badge-danger"}">
              ${catPass ? "Bestanden" : "Unter 9"}
            </span>
          </div>
          <div class="progress-track">
            <div class="progress-fill ${catPass ? "" : "fail"}" style="width: ${catPct}%"></div>
          </div>
          <div class="muted small">${correct} von ${total} richtig (mind. 9 erforderlich)</div>
        </div>
      `;
    })
    .join("");

  document.querySelectorAll("[data-review-filter]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.reviewFilter === state.exam.reviewFilter);
  });
  document.getElementById("reviewCategoryFilter").value = state.exam.reviewCat;

  renderExamReviewList();
}

function renderExamReviewList() {
  const list = document.getElementById("examReviewList");
  const { items, answers, reviewFilter, reviewCat } = state.exam;

  const filtered = items
    .map((q, idx) => ({ q, idx, userAns: answers[idx] }))
    .filter(({ q, userAns }) => {
      if (reviewCat !== "all" && q.kategorie !== reviewCat) return false;
      if (reviewFilter === "correct" && userAns !== q.richtige_antwort) return false;
      if (reviewFilter === "wrong" && userAns === q.richtige_antwort) return false;
      return true;
    });

  if (filtered.length === 0) {
    list.innerHTML = `<p class="muted">Keine Fragen in dieser Filteransicht.</p>`;
    return;
  }

  list.innerHTML = filtered
    .map(({ q, idx, userAns }) => {
      const isOk = userAns === q.richtige_antwort;
      const userText = userAns ? `${optionNum(userAns)}) ${q.antwortmoeglichkeiten[userAns]}` : "Keine Antwort";
      const rightText = `${optionNum(q.richtige_antwort)}) ${q.richtige_antwort_text}`;
      return `
        <div class="review-item ${isOk ? "ok" : "err"}">
          <div class="review-item-head">
            <span class="badge badge-info">Frage ${idx + 1} · ${q.kategorie}</span>
            <span class="badge ${isOk ? "badge-success" : "badge-danger"}">
              ${isOk ? "Richtig" : "Falsch"}
            </span>
          </div>
          <div><strong>${q.nummer}. ${q.frage}</strong></div>
          <div class="review-answers">
            <div>Deine Antwort: <span class="${isOk ? "" : "muted"}">${userText}</span></div>
            ${!isOk ? `<div>Richtige Antwort: <strong>${rightText}</strong></div>` : ""}
            ${!isOk && q.erklaerung ? `<div class="explanation-text"><strong>Erklärung:</strong> ${q.erklaerung}</div>` : ""}
          </div>
        </div>
      `;
    })
    .join("");
}

function initExamControls() {
  document.getElementById("startExamBtn").addEventListener("click", startExam);
  document.getElementById("restartExamBtn").addEventListener("click", startExam);
  document.getElementById("backToStartFromResultsBtn").addEventListener("click", () => {
    document.getElementById("examResultsScreen").classList.add("hidden");
    document.getElementById("examStartScreen").classList.remove("hidden");
    state.exam.activeHistoryIdx = null;
    updateRandomPromptCounts();
    updateModeGuideVisibility();
    pushRoute(`#/${VIEW_TO_SLUG.exam}`);
  });
  document.getElementById("submitExamBtn").addEventListener("click", () => finishExam(false));

  document.getElementById("examPrevBtn").addEventListener("click", () => {
    if (state.exam.currentIdx > 0) {
      state.exam.currentIdx -= 1;
      renderExamQuestion();
      renderExamNavigator();
    }
  });

  document.getElementById("examNextBtn").addEventListener("click", () => {
    const total = state.exam.items.length;
    if (total === 0) return;
    const cur = state.exam.currentIdx;

    // 1. Next unanswered question (wrapping around)
    for (let offset = 1; offset < total; offset++) {
      const idx = (cur + offset) % total;
      if (state.exam.answers[idx] === undefined) {
        state.exam.currentIdx = idx;
        renderExamQuestion();
        renderExamNavigator();
        return;
      }
    }

    // 2. If no other unanswered questions exist, next flagged question (wrapping around)
    for (let offset = 1; offset < total; offset++) {
      const idx = (cur + offset) % total;
      if (state.exam.flagged.has(idx)) {
        state.exam.currentIdx = idx;
        renderExamQuestion();
        renderExamNavigator();
        return;
      }
    }

    // 3. Fallback: simple wrap-around to next question
    state.exam.currentIdx = (cur + 1) % total;
    renderExamQuestion();
    renderExamNavigator();
  });

  document.getElementById("flagExamQuestionBtn").addEventListener("click", () => {
    const idx = state.exam.currentIdx;
    if (state.exam.flagged.has(idx)) state.exam.flagged.delete(idx);
    else state.exam.flagged.add(idx);
    renderExamQuestion();
    renderExamNavigator();
  });

  document.querySelectorAll("[data-review-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-review-filter]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.exam.reviewFilter = btn.dataset.reviewFilter;
      renderExamReviewList();
    });
  });

  document.getElementById("reviewCategoryFilter").addEventListener("change", (e) => {
    state.exam.reviewCat = e.target.value;
    renderExamReviewList();
  });
}

/* ---------------- Searchable Question Catalog (Virtual List) ---------------- */
let selectedCatalogQuestion = null;
let catalogAnsweredKey = null;
let catalogMatches = [];
let catalogRowHeights = [];
let catalogOffsets = [0];
let catalogVirtualSpacer = null;
let catalogScrollRaf = null;
const CATALOG_ROW_GAP = 8;
const CATALOG_OVERSCAN = 6;

function recomputeCatalogOffsets() {
  catalogOffsets = new Array(catalogMatches.length + 1);
  catalogOffsets[0] = 0;
  for (let i = 0; i < catalogMatches.length; i++) {
    catalogOffsets[i + 1] = catalogOffsets[i] + catalogRowHeights[i] + CATALOG_ROW_GAP;
  }
}

function renderCatalogVirtualWindow() {
  const listEl = document.getElementById("catalogResultsList");
  if (!catalogVirtualSpacer || catalogMatches.length === 0) return;

  const scrollTop = listEl.scrollTop;
  const viewHeight = listEl.clientHeight || 440;
  const total = catalogMatches.length;

  let startIdx = 0;
  while (startIdx < total && catalogOffsets[startIdx + 1] < scrollTop) {
    startIdx++;
  }
  let endIdx = startIdx;
  while (endIdx < total && catalogOffsets[endIdx] <= scrollTop + viewHeight) {
    endIdx++;
  }

  startIdx = Math.max(0, startIdx - CATALOG_OVERSCAN);
  endIdx = Math.min(total - 1, endIdx + CATALOG_OVERSCAN);

  catalogVirtualSpacer.innerHTML = "";
  const rendered = [];

  for (let i = startIdx; i <= endIdx; i++) {
    const q = catalogMatches[i];
    const btn = document.createElement("button");
    btn.className = "catalog-result-item";
    btn.style.top = `${catalogOffsets[i]}px`;
    if (
      selectedCatalogQuestion &&
      selectedCatalogQuestion.kategorie === q.kategorie &&
      selectedCatalogQuestion.nummer === q.nummer
    ) {
      btn.classList.add("active");
    }
    const status = state.progress.questionStatus[questionUid(q)];
    const statusBadge =
      status === "correct"
        ? `<span class="badge badge-success">Richtig</span>`
        : status === "wrong"
        ? `<span class="badge badge-danger">Falsch</span>`
        : "";
    btn.innerHTML = `
      <span class="catalog-result-title">${q.nummer}. ${q.frage}</span>
      <span class="catalog-result-cat">${statusBadge} ${q.kategorie}</span>
    `;
    btn.addEventListener("click", () => {
      selectedCatalogQuestion = q;
      catalogAnsweredKey = null;
      renderSelectedCatalogQuestion();
      renderCatalogVirtualWindow();
    });
    catalogVirtualSpacer.appendChild(btn);
    rendered.push({ i, btn });
  }

  let heightsChanged = false;
  rendered.forEach(({ i, btn }) => {
    const h = btn.offsetHeight;
    if (h > 0 && Math.abs(h - catalogRowHeights[i]) > 0.5) {
      catalogRowHeights[i] = h;
      heightsChanged = true;
    }
  });

  if (heightsChanged) {
    recomputeCatalogOffsets();
    const totalHeight = Math.max(0, catalogOffsets[total] - CATALOG_ROW_GAP);
    catalogVirtualSpacer.style.height = `${totalHeight}px`;
    rendered.forEach(({ i, btn }) => {
      btn.style.top = `${catalogOffsets[i]}px`;
    });
  }
}

function renderCatalogResults(resetScroll = true) {
  const query = document.getElementById("catalogSearchInput").value.trim().toLowerCase();
  const cat = document.getElementById("catalogCategoryFilter").value;
  const statusFilter = document.getElementById("catalogStatusFilter").value;
  const listEl = document.getElementById("catalogResultsList");
  const countEl = document.getElementById("catalogMatchCount");

  catalogMatches = state.questions.filter((q) => {
    if (cat !== "all" && q.kategorie !== cat) return false;
    const status = state.progress.questionStatus[questionUid(q)] || "unanswered";
    if (statusFilter !== "all" && status !== statusFilter) return false;
    if (!query) return true;
    const inNum = String(q.nummer) === query || `#${q.nummer}` === query;
    const inQuestion = q.frage.toLowerCase().includes(query);
    const inOptions = Object.values(q.antwortmoeglichkeiten).some((t) =>
      t.toLowerCase().includes(query)
    );
    return inNum || inQuestion || inOptions;
  });

  countEl.textContent = `${catalogMatches.length} Treffer`;

  if (catalogMatches.length === 0) {
    catalogVirtualSpacer = null;
    listEl.innerHTML = `<p class="muted">Keine passenden Fragen gefunden.</p>`;
    return;
  }

  const estHeight = window.innerWidth <= 768 ? 78 : 54;
  catalogRowHeights = new Array(catalogMatches.length).fill(estHeight);
  recomputeCatalogOffsets();

  listEl.innerHTML = "";
  catalogVirtualSpacer = document.createElement("div");
  catalogVirtualSpacer.className = "catalog-virtual-spacer";
  const totalHeight = Math.max(0, catalogOffsets[catalogMatches.length] - CATALOG_ROW_GAP);
  catalogVirtualSpacer.style.height = `${totalHeight}px`;
  listEl.appendChild(catalogVirtualSpacer);

  if (resetScroll) listEl.scrollTop = 0;
  renderCatalogVirtualWindow();
}

function renderSelectedCatalogQuestion() {
  const box = document.getElementById("catalogSelectedQuestion");
  const q = selectedCatalogQuestion;
  if (!q) {
    box.classList.add("hidden");
    box.innerHTML = "";
    return;
  }

  box.classList.remove("hidden");
  const answered = catalogAnsweredKey !== null;
  const isRevealed = catalogAnsweredKey === "__revealed__";
  const isOk = catalogAnsweredKey === q.richtige_antwort;

  box.innerHTML = `
    <div class="catalog-selected-head">
      <span class="badge badge-accent">${q.kategorie} · Nr. ${q.nummer}</span>
      <div>
        <button class="btn btn-ghost small" id="catalogShowAnswerBtn">Lösung anzeigen</button>
        <button class="btn btn-ghost small" id="catalogCloseBtn">✕ Schließen</button>
      </div>
    </div>
    <div class="question-text">${q.nummer}. ${q.frage}</div>
    <div class="options-list" id="catalogOptionsList"></div>
    <div id="catalogFeedbackSlot"></div>
  `;

  const optContainer = document.getElementById("catalogOptionsList");
  Object.entries(q.antwortmoeglichkeiten).forEach(([key, text]) => {
    const btn = document.createElement("button");
    btn.className = "option-btn";
    btn.disabled = answered;
    if (answered) {
      if (key === q.richtige_antwort) btn.classList.add("correct");
      else if (key === catalogAnsweredKey) btn.classList.add("wrong");
    }
    btn.innerHTML = `<span class="option-key">${optionNum(key)}</span><span>${text}</span>`;
    btn.addEventListener("click", () => {
      catalogAnsweredKey = key;
      state.progress.questionStatus[questionUid(q)] =
        key === q.richtige_antwort ? "correct" : "wrong";
      saveProgress();
      renderSelectedCatalogQuestion();
      if (document.getElementById("catalogStatusFilter").value === "all") {
        renderCatalogVirtualWindow();
      } else {
        renderCatalogResults(false);
      }
    });
    optContainer.appendChild(btn);
  });

  if (answered) {
    document.getElementById("catalogFeedbackSlot").innerHTML = `
      <div class="quiz-feedback ${isOk ? "ok" : isRevealed ? "ok" : "err"}">
        <div>
          ${
            isOk
              ? "Richtig!"
              : isRevealed
              ? `Richtige Antwort: <strong>${optionNum(q.richtige_antwort)})</strong> ${q.richtige_antwort_text}`
              : `Leider falsch. Richtig ist <strong>${optionNum(q.richtige_antwort)})</strong> ${q.richtige_antwort_text}`
          }
        </div>
        ${
          !isOk && q.erklaerung
            ? `<div class="explanation-text"><strong>Erklärung:</strong> ${q.erklaerung}</div>`
            : ""
        }
      </div>
    `;
  }

  document.getElementById("catalogShowAnswerBtn").addEventListener("click", () => {
    catalogAnsweredKey = "__revealed__";
    renderSelectedCatalogQuestion();
  });

  document.getElementById("catalogCloseBtn").addEventListener("click", () => {
    selectedCatalogQuestion = null;
    catalogAnsweredKey = null;
    renderSelectedCatalogQuestion();
    renderCatalogResults(false);
  });
}

function initCatalogSearch() {
  document.getElementById("catalogSearchInput").addEventListener("input", () => renderCatalogResults(true));
  document.getElementById("catalogCategoryFilter").addEventListener("change", (e) => {
    renderCatalogResults(true);
    const catId = e.target.value !== "all" ? getCatIdByKategorie(e.target.value) : null;
    if (state.activeView === "practice") {
      pushRoute(catId ? `#/${VIEW_TO_SLUG.practice}/${catId}` : `#/${VIEW_TO_SLUG.practice}`);
    }
  });
  document.getElementById("catalogStatusFilter").addEventListener("change", () => renderCatalogResults(true));
  document.getElementById("catalogResultsList").addEventListener("scroll", () => {
    if (catalogScrollRaf) return;
    catalogScrollRaf = requestAnimationFrame(() => {
      catalogScrollRaf = null;
      renderCatalogVirtualWindow();
    });
  });

  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (!catalogVirtualSpacer || catalogMatches.length === 0) return;
      const estHeight = window.innerWidth <= 768 ? 78 : 54;
      catalogRowHeights = new Array(catalogMatches.length).fill(estHeight);
      recomputeCatalogOffsets();
      const totalHeight = Math.max(0, catalogOffsets[catalogMatches.length] - CATALOG_ROW_GAP);
      catalogVirtualSpacer.style.height = `${totalHeight}px`;
      renderCatalogVirtualWindow();
    }, 100);
  });
}

function getSelectedRandomCategories() {
  return [...document.querySelectorAll('#randomCategoryCheckboxes input[type="checkbox"]:checked')].map(
    (cb) => cb.value
  );
}

function updateRandomPromptCounts() {
  const allCheckboxes = [
    ...document.querySelectorAll('#randomCategoryCheckboxes input[type="checkbox"]'),
  ];
  const selectedCats = new Set(allCheckboxes.filter((cb) => cb.checked).map((cb) => cb.value));
  const catPool = state.questions.filter((q) => selectedCats.has(q.kategorie));
  const unansweredCount = catPool.filter(
    (q) => !state.progress.questionStatus[questionUid(q)]
  ).length;
  const wrongCount = catPool.filter(
    (q) => state.progress.questionStatus[questionUid(q)] === "wrong"
  ).length;

  document.getElementById("randomModeUnanswered").textContent =
    `Nur offene Fragen (${unansweredCount})`;
  document.getElementById("randomModeWrong").textContent =
    `Nur falsch beantwortete (${wrongCount})`;
  document.getElementById("randomModeAll").textContent =
    `Alle Fragen (${catPool.length})`;

  const toggleAllBtn = document.getElementById("randomToggleAllCatsBtn");
  if (toggleAllBtn && allCheckboxes.length > 0) {
    const allChecked = selectedCats.size === allCheckboxes.length;
    toggleAllBtn.textContent = allChecked ? "Alle abwählen" : "Alle auswählen";
  }

  const msgEl = document.getElementById("randomPromptMsg");
  if (msgEl && selectedCats.size > 0) {
    msgEl.textContent = "Wähle den gewünschten Fragen-Pool aus:";
    msgEl.style.color = "";
  }
}

function renderRandomCategoryCheckboxes() {
  const container = document.getElementById("randomCategoryCheckboxes");
  container.innerHTML = "";
  state.categories.forEach((cat) => {
    const label = document.createElement("label");
    label.className = "random-cat-chip";
    label.innerHTML = `<input type="checkbox" value="${cat}" checked /><span>${cat}</span>`;
    label.querySelector("input").addEventListener("change", updateRandomPromptCounts);
    container.appendChild(label);
  });
}

function initRandomPractice() {
  const msgEl = document.getElementById("randomPromptMsg");
  const toggleAllBtn = document.getElementById("randomToggleAllCatsBtn");

  toggleAllBtn?.addEventListener("click", () => {
    const checkboxes = [
      ...document.querySelectorAll('#randomCategoryCheckboxes input[type="checkbox"]'),
    ];
    const allChecked = checkboxes.length > 0 && checkboxes.every((cb) => cb.checked);
    checkboxes.forEach((cb) => {
      cb.checked = !allChecked;
    });
    updateRandomPromptCounts();
  });

  document.querySelectorAll("[data-random-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const selectedCats = new Set(getSelectedRandomCategories());
      if (selectedCats.size === 0) {
        msgEl.textContent = "Bitte wähle mindestens ein Sachgebiet aus.";
        msgEl.style.color = "var(--warning)";
        return;
      }

      const mode = btn.dataset.randomMode;
      let pool = state.questions.filter((q) => selectedCats.has(q.kategorie));
      if (mode === "unanswered") {
        pool = pool.filter((q) => !state.progress.questionStatus[questionUid(q)]);
      } else if (mode === "wrong") {
        pool = pool.filter(
          (q) => state.progress.questionStatus[questionUid(q)] === "wrong"
        );
      }

      if (pool.length === 0) {
        msgEl.textContent =
          mode === "wrong"
            ? "Du hast aktuell keine falsch beantworteten Fragen."
            : "Du hast bereits alle Fragen beantwortet.";
        msgEl.style.color = "var(--warning)";
        return;
      }

      state.random = {
        items: shuffle(pool),
        pos: 0,
        score: 0,
        answered: false,
        selectedKey: null,
      };
      document.getElementById("practiceHomeScreen").classList.add("hidden");
      document.getElementById("randomPracticeScreen").classList.remove("hidden");
      updateModeGuideVisibility();
      renderRandomQuestion();
      pushRoute(`#/${VIEW_TO_SLUG.practice}/runde`);
    });
  });

  document.getElementById("exitRandomBtn").addEventListener("click", () => {
    document.getElementById("randomPracticeScreen").classList.add("hidden");
    document.getElementById("practiceHomeScreen").classList.remove("hidden");
    updateModeGuideVisibility();
    updateRandomPromptCounts();
    renderCatalogResults(false);
    pushRoute(buildCurrentRouteHash());
  });

  document.getElementById("randomNextBtn").addEventListener("click", () => {
    state.random.pos += 1;
    state.random.answered = false;
    state.random.selectedKey = null;
    renderRandomQuestion();
  });
}

function renderRandomQuestion() {
  const { items, pos, score, answered, selectedKey } = state.random;
  const nextBtn = document.getElementById("randomNextBtn");
  const feedbackSlot = document.getElementById("randomFeedbackSlot");
  const optContainer = document.getElementById("randomOptionsList");

  if (pos >= items.length) {
    const pct = Math.round((score / items.length) * 100);
    document.getElementById("randomCategoryBadge").textContent = "Abgeschlossen";
    document.getElementById("randomProgressText").textContent = `${items.length} / ${items.length}`;
    document.getElementById("randomQuestionText").textContent =
      `Runde beendet: ${score} von ${items.length} Fragen richtig (${pct} %).`;
    document.getElementById("randomCatalogNum").textContent = "";
    optContainer.innerHTML = "";
    feedbackSlot.innerHTML = "";
    nextBtn.classList.add("hidden");
    return;
  }

  const q = items[pos];
  document.getElementById("randomCategoryBadge").textContent = q.kategorie;
  document.getElementById("randomProgressText").textContent =
    `Frage ${pos + 1} / ${items.length} · Richtig: ${score}`;
  document.getElementById("randomQuestionText").textContent = `${q.nummer}. ${q.frage}`;
  document.getElementById("randomCatalogNum").textContent = `Katalog-Nr. ${q.nummer}`;

  optContainer.innerHTML = "";
  Object.entries(q.antwortmoeglichkeiten).forEach(([key, text]) => {
    const btn = document.createElement("button");
    btn.className = "option-btn";
    btn.disabled = answered;
    if (answered) {
      if (key === q.richtige_antwort) btn.classList.add("correct");
      else if (key === selectedKey) btn.classList.add("wrong");
    }
    btn.innerHTML = `<span class="option-key">${optionNum(key)}</span><span>${text}</span>`;
    btn.addEventListener("click", () => {
      if (state.random.answered) return;
      state.random.answered = true;
      state.random.selectedKey = key;
      const isOk = key === q.richtige_antwort;
      if (isOk) state.random.score += 1;
      state.progress.questionStatus[questionUid(q)] = isOk ? "correct" : "wrong";
      saveProgress();
      renderRandomQuestion();
    });
    optContainer.appendChild(btn);
  });

  if (answered) {
    const isOk = selectedKey === q.richtige_antwort;
    feedbackSlot.innerHTML = `
      <div class="quiz-feedback ${isOk ? "ok" : "err"}">
        <div>
          ${
            isOk
              ? "Richtig!"
              : `Leider falsch. Richtig ist <strong>${optionNum(q.richtige_antwort)})</strong> ${q.richtige_antwort_text}`
          }
        </div>
        ${
          !isOk && q.erklaerung
            ? `<div class="explanation-text"><strong>Erklärung:</strong> ${q.erklaerung}</div>`
            : ""
        }
      </div>
    `;
    nextBtn.textContent = pos + 1 === items.length ? "Ergebnis anzeigen" : "Nächste Frage →";
    nextBtn.classList.remove("hidden");
  } else {
    feedbackSlot.innerHTML = "";
    nextBtn.classList.add("hidden");
  }
}

function toBase64Url(bytes) {
  let bin = "";
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(str) {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function packExamItems(items) {
  const indexByUid = new Map(state.questions.map((q, idx) => [questionUid(q), idx]));
  const ansToCode = { a: 1, b: 2, c: 3 };
  const vals = [];

  items.forEach((item) => {
    const qIdx = indexByUid.get(`${item.k}::${item.n}`);
    if (qIdx === undefined) return;
    const ansCode = ansToCode[item.u] || 0;
    vals.push((qIdx << 2) | ansCode);
  });

  const bytes = [];
  for (let i = 0; i < vals.length; i += 2) {
    const v0 = vals[i];
    if (i + 1 < vals.length) {
      const v1 = vals[i + 1];
      bytes.push(v0 >> 4);
      bytes.push(((v0 & 15) << 4) | (v1 >> 8));
      bytes.push(v1 & 255);
    } else {
      bytes.push(v0 >> 4);
      bytes.push((v0 & 15) << 4);
    }
  }
  return toBase64Url(new Uint8Array(bytes));
}

function unpackExamItems(encoded) {
  if (!encoded || typeof encoded !== "string") return [];
  const codeToAns = [null, "a", "b", "c"];
  const bytes = fromBase64Url(encoded);
  const vals = [];

  for (let i = 0; i + 1 < bytes.length; ) {
    if (i + 2 < bytes.length) {
      vals.push((bytes[i] << 4) | (bytes[i + 1] >> 4));
      vals.push(((bytes[i + 1] & 15) << 8) | bytes[i + 2]);
      i += 3;
    } else {
      vals.push((bytes[i] << 4) | (bytes[i + 1] >> 4));
      i += 2;
    }
  }

  const items = [];
  vals.forEach((val) => {
    const qIdx = val >> 2;
    const ansCode = val & 3;
    const q = state.questions[qIdx];
    if (q) {
      items.push({ k: q.kategorie, n: q.nummer, u: codeToAns[ansCode] });
    }
  });
  return items;
}

function getAllLearnTopicIds() {
  const ids = [];
  state.learn.categories.forEach((cat) => {
    cat.topics.forEach((topic) => ids.push(topic.id));
  });
  return ids;
}

function packDoneTopics() {
  const topicIds = getAllLearnTopicIds();
  if (topicIds.length === 0) return [...state.learn.doneTopics];
  const packed = new Uint8Array(Math.ceil(topicIds.length / 8));
  topicIds.forEach((id, idx) => {
    if (state.learn.doneTopics.has(id)) {
      packed[idx >> 3] |= 1 << (idx & 7);
    }
  });
  return toBase64Url(packed);
}

function unpackDoneTopics(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== "string" || raw.length === 0) return [];
  const topicIds = getAllLearnTopicIds();
  const packed = fromBase64Url(raw);
  const restored = [];
  topicIds.forEach((id, idx) => {
    if ((packed[idx >> 3] >> (idx & 7)) & 1) {
      restored.push(id);
    }
  });
  return restored;
}

function encodeSyncUrl() {
  const byteLen = Math.ceil((state.questions.length * 2) / 8);
  const packed = new Uint8Array(byteLen);
  state.questions.forEach((q, idx) => {
    const status = state.progress.questionStatus[questionUid(q)];
    const code = status === "correct" ? 1 : status === "wrong" ? 2 : 0;
    const bitPos = idx * 2;
    packed[bitPos >> 3] |= code << (bitPos & 7);
  });

  const compactExams = state.progress.examHistory.slice(0, 5).map((h) => [
    h.date,
    h.totalCorrect,
    h.passed ? 1 : 0,
    h.elapsedSeconds,
    state.categories.map((cat) => h.perCategory?.[cat]?.correct ?? 0),
    Array.isArray(h.items) && h.items.length > 0 ? packExamItems(h.items) : "",
    h.autoSubmitted ? 1 : 0,
  ]);

  const jsonBytes = new TextEncoder().encode(
    JSON.stringify({
      v: 1,
      q: toBase64Url(packed),
      e: compactExams,
      d: packDoneTopics(),
    })
  );
  const token = toBase64Url(jsonBytes);
  return `${window.location.origin}${window.location.pathname}#sync=${token}`;
}

function decodeSyncToken(token) {
  try {
    const jsonBytes = fromBase64Url(token);
    const payload = JSON.parse(new TextDecoder().decode(jsonBytes));
    if (!payload || payload.v !== 1 || !payload.q) return null;

    const packed = fromBase64Url(payload.q);
    const questionStatus = {};
    state.questions.forEach((q, idx) => {
      const bitPos = idx * 2;
      const code = (packed[bitPos >> 3] >> (bitPos & 7)) & 3;
      if (code === 1) questionStatus[questionUid(q)] = "correct";
      else if (code === 2) questionStatus[questionUid(q)] = "wrong";
    });

    const examHistory = (payload.e || []).map((row) => {
      const perCategory = {};
      const failedCategories = [];
      state.categories.forEach((cat, catIdx) => {
        const correct = row[4]?.[catIdx] ?? 0;
        perCategory[cat] = { correct, total: EXAM_QUESTIONS_PER_CAT };
        if (correct < EXAM_MIN_PER_CAT) failedCategories.push(cat);
      });
      const entry = {
        date: row[0],
        totalCorrect: row[1],
        passed: Boolean(row[2]),
        elapsedSeconds: row[3],
        perCategory,
        failedCategories,
        autoSubmitted: Boolean(row[6]),
      };
      if (typeof row[5] === "string" && row[5].length > 0) {
        entry.items = unpackExamItems(row[5]);
      }
      return entry;
    });

    const doneTopics = unpackDoneTopics(payload.d);

    return { questionStatus, examHistory, doneTopics };
  } catch {
    return null;
  }
}

function initShareAndSync() {
  const modal = document.getElementById("shareModal");
  const qrContainer = document.getElementById("qrCodeContainer");
  const urlInput = document.getElementById("syncUrlInput");
  const copyFeedback = document.getElementById("copySyncFeedback");

  document.getElementById("shareProgressBtn").addEventListener("click", () => {
    const syncUrl = encodeSyncUrl();
    urlInput.value = syncUrl;
    copyFeedback.textContent = "";

    let rendered = false;
    for (const ecc of ["M", "L"]) {
      try {
        const qr = qrcode(0, ecc);
        qr.addData(syncUrl);
        qr.make();
        qrContainer.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 4 });
        rendered = true;
        break;
      } catch {
        // Retry with lower error correction if payload exceeds ECC-M capacity
      }
    }
    if (!rendered) {
      qrContainer.innerHTML = `<p class="muted small">QR-Code zu groß – bitte stattdessen den Link unten kopieren.</p>`;
    }
    modal.classList.remove("hidden");
  });

  document.getElementById("closeShareModalBtn").addEventListener("click", () => {
    modal.classList.add("hidden");
  });

  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.classList.add("hidden");
  });

  document.getElementById("copySyncUrlBtn").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(urlInput.value);
      copyFeedback.textContent = "Link in die Zwischenablage kopiert!";
    } catch {
      urlInput.select();
      copyFeedback.textContent = "Link markiert – bitte mit Strg+C kopieren.";
    }
  });
}

function checkIncomingSync() {
  const hash = window.location.hash || "";
  if (!hash.startsWith("#sync=")) return;
  const incoming = decodeSyncToken(hash.slice(6));
  if (!incoming) return;

  const correctCount = Object.values(incoming.questionStatus).filter((v) => v === "correct").length;
  const wrongCount = Object.values(incoming.questionStatus).filter((v) => v === "wrong").length;
  const examCount = incoming.examHistory.length;

  const banner = document.getElementById("syncImportBanner");
  document.getElementById("syncImportSummary").textContent =
    `Richtig: ${correctCount} · Falsch: ${wrongCount} · Klausuren: ${examCount}. Möchtest du diesen Stand übernehmen?`;
  banner.classList.remove("hidden");

  const finishSync = () => {
    banner.classList.add("hidden");
    history.replaceState(null, "", buildCurrentRouteHash());
    syncQuestionStatusFromExamHistory();
    saveLearnDone();
    saveProgress();
    renderExamHistory();
    renderSelectedCatalogQuestion();
    renderCatalogResults();
    renderLearnSidebar();
    syncLearnProgressUi();
  };

  document.getElementById("syncMergeBtn").onclick = () => {
    state.progress.questionStatus = {
      ...state.progress.questionStatus,
      ...incoming.questionStatus,
    };
    const existingByKey = new Map(
      state.progress.examHistory.map((h) => [
        `${h.date}|${h.totalCorrect}|${h.elapsedSeconds}`,
        h,
      ])
    );
    incoming.examHistory.forEach((h) => {
      const key = `${h.date}|${h.totalCorrect}|${h.elapsedSeconds}`;
      const existing = existingByKey.get(key);
      if (!existing) {
        state.progress.examHistory.push(h);
        existingByKey.set(key, h);
      } else if (
        (!Array.isArray(existing.items) || existing.items.length === 0) &&
        Array.isArray(h.items) &&
        h.items.length > 0
      ) {
        existing.items = h.items;
      }
    });
    incoming.doneTopics.forEach((id) => state.learn.doneTopics.add(id));
    finishSync();
  };

  document.getElementById("syncReplaceBtn").onclick = () => {
    state.progress.questionStatus = incoming.questionStatus;
    state.progress.examHistory = incoming.examHistory;
    state.learn.doneTopics = new Set(incoming.doneTopics);
    finishSync();
  };

  document.getElementById("syncCancelBtn").onclick = () => {
    banner.classList.add("hidden");
    history.replaceState(null, "", buildCurrentRouteHash());
  };
}

function initKeyboardShortcuts() {
  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    const shareModalOpen = !document.getElementById("shareModal").classList.contains("hidden");
    const learnModalOpen = !document.getElementById("learnQuestionModal").classList.contains("hidden");

    if (e.key === "Escape") {
      if (learnModalOpen) {
        closeLearnQuestionModal();
        return;
      }
      if (shareModalOpen) {
        document.getElementById("shareModal").classList.add("hidden");
        return;
      }
    }

    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (shareModalOpen) return;

    if (learnModalOpen) {
      if (e.key === "1" || e.key === "2" || e.key === "3") {
        const idx = Number(e.key) - 1;
        document.querySelectorAll("#learnModalOptions .option-btn")[idx]?.click();
      }
      return;
    }

    if (state.activeView === "exam") {
      const examVisible = !document.getElementById("examActiveScreen").classList.contains("hidden");
      if (!examVisible) return;

      if (e.key === "1" || e.key === "2" || e.key === "3") {
        const idx = Number(e.key) - 1;
        document.querySelectorAll("#examOptionsList .option-btn")[idx]?.click();
        return;
      }
      if (e.key === "4") {
        document.getElementById("flagExamQuestionBtn")?.click();
        return;
      }
      if (e.key === "Enter") {
        const nextBtn = document.getElementById("examNextBtn");
        if (nextBtn && !nextBtn.disabled) {
          e.preventDefault();
          nextBtn.click();
        }
      }
      return;
    }

    if (state.activeView === "practice") {
      const randomVisible = !document.getElementById("randomPracticeScreen").classList.contains("hidden");
      const catalogSelectedVisible =
        !document.getElementById("practiceHomeScreen").classList.contains("hidden") &&
        !document.getElementById("catalogSelectedQuestion").classList.contains("hidden");

      if (e.key === "1" || e.key === "2" || e.key === "3") {
        const idx = Number(e.key) - 1;
        if (randomVisible) {
          document.querySelectorAll("#randomOptionsList .option-btn")[idx]?.click();
        } else if (catalogSelectedVisible) {
          document.querySelectorAll("#catalogOptionsList .option-btn")[idx]?.click();
        }
        return;
      }

      if (e.key === "Enter" && randomVisible) {
        const nextBtn = document.getElementById("randomNextBtn");
        if (nextBtn && !nextBtn.classList.contains("hidden")) {
          e.preventDefault();
          nextBtn.click();
        }
      }
    }
  });
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  const btn = document.getElementById("themeToggleBtn");
  if (btn) {
    btn.textContent = theme === "light" ? "🌙 Dunkel" : "☀️ Hell";
  }
}

function initTheme() {
  const saved = localStorage.getItem(THEME_STORAGE_KEY);
  const prefersLight = window.matchMedia?.("(prefers-color-scheme: light)").matches;
  const initial = saved || (prefersLight ? "light" : "dark");
  applyTheme(initial);

  document.getElementById("themeToggleBtn").addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-theme") || "dark";
    const next = current === "light" ? "dark" : "light";
    localStorage.setItem(THEME_STORAGE_KEY, next);
    applyTheme(next);
  });
}

async function fetchQuestions() {
  try {
    const res = await fetch("/api/questions");
    if (res.ok) return await res.json();
  } catch {
    // Fall back to static JSON when running on GitHub Pages
  }
  const fallbackRes = await fetch("./data/hessen_pruefungsfragen.json");
  return await fallbackRes.json();
}

async function fetchLearnData() {
  try {
    const res = await fetch("./data/lernwissen.json");
    if (res.ok) return await res.json();
  } catch {
    // Ignore fetch error; UI will show empty state
  }
  return [];
}

function switchView(viewName, options = {}) {
  const { force = false, scroll = true, updateHistory = true } =
    typeof options === "boolean" ? { force: options } : options;
  if (!VALID_VIEWS.has(viewName)) return;
  if (!force && viewName === state.activeView) return;
  if (
    !force &&
    state.exam.active &&
    state.activeView === "exam" &&
    viewName !== "exam" &&
    !confirm("Eine Probeklausur läuft gerade (Timer läuft im Hintergrund weiter). Trotzdem den Bereich wechseln?")
  ) {
    return;
  }

  state.activeView = viewName;
  localStorage.setItem(VIEW_STORAGE_KEY, viewName);

  document.getElementById("view-learn").classList.toggle("active", viewName === "learn");
  document.getElementById("view-practice").classList.toggle("active", viewName === "practice");
  document.getElementById("view-exam").classList.toggle("active", viewName === "exam");

  document.querySelectorAll(".mode-card[data-view]").forEach((card) => {
    card.classList.toggle("active", card.dataset.view === viewName);
  });

  if (viewName === "practice") {
    updateRandomPromptCounts();
    renderCatalogResults(false);
    if (selectedCatalogQuestion) {
      renderSelectedCatalogQuestion();
    }
  } else if (viewName === "learn") {
    syncLearnProgressUi();
  }

  updateModeGuideVisibility();
  updateDocumentTitle();
  if (updateHistory) {
    pushRoute(buildCurrentRouteHash());
  }
  if (scroll) {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
}

function initNavigation() {
  document.querySelectorAll(".mode-card[data-view]").forEach((el) => {
    el.addEventListener("click", () => switchView(el.dataset.view));
  });
}

function getFilteredLearnData() {
  const query = state.learn.query.trim().toLowerCase();
  const numQuery = query.replace(/^#/, "");
  const isNumSearch = /^\d+$/.test(numQuery);
  const activeCat = state.learn.activeCat;

  return state.learn.categories
    .filter((cat) => activeCat === "all" || cat.id === activeCat)
    .map((cat) => {
      if (!query) return cat;
      const catMatches =
        cat.shortTitle.toLowerCase().includes(query) ||
        cat.kategorie.toLowerCase().includes(query);
      const matchedTopics = cat.topics
        .map((topic) => {
          const topicMatches = topic.title.toLowerCase().includes(query);
          if (catMatches || topicMatches) return topic;
          const matchedFacts = topic.facts.filter((f) => {
            const textMatch =
              f.label.toLowerCase().includes(query) ||
              f.text.toLowerCase().includes(query);
            const refMatch = isNumSearch && f.q.includes(Number(numQuery));
            return textMatch || refMatch;
          });
          if (matchedFacts.length === 0) return null;
          return { ...topic, facts: matchedFacts };
        })
        .filter(Boolean);

      if (matchedTopics.length === 0) return null;
      return { ...cat, topics: matchedTopics };
    })
    .filter(Boolean);
}

function scrollToLearnCategory(catId) {
  const target =
    (catId && document.getElementById(`cat-${catId}`)) ||
    document.getElementById("learnSectionsContainer");
  if (target) {
    target.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function renderLearnCategoryPills() {
  const container = document.getElementById("learnCategoryPills");
  if (!container) return;
  container.innerHTML = "";

  const allBtn = document.createElement("button");
  allBtn.className = `btn btn-secondary small ${state.learn.activeCat === "all" ? "active" : ""}`;
  allBtn.textContent = `Alle Sachgebiete (${state.learn.categories.length})`;
  allBtn.addEventListener("click", () => {
    state.learn.activeCat = "all";
    renderLearnCategoryPills();
    renderLearnSidebar();
    renderLearnContent();
    scrollToLearnCategory(null);
    pushRoute(`#/${VIEW_TO_SLUG.learn}`);
  });
  container.appendChild(allBtn);

  state.learn.categories.forEach((cat) => {
    const btn = document.createElement("button");
    btn.className = `btn btn-secondary small ${state.learn.activeCat === cat.id ? "active" : ""}`;
    btn.textContent = cat.shortTitle;
    btn.addEventListener("click", () => {
      state.learn.activeCat = cat.id;
      renderLearnCategoryPills();
      renderLearnSidebar();
      renderLearnContent();
      scrollToLearnCategory(cat.id);
      pushRoute(`#/${VIEW_TO_SLUG.learn}/${cat.id}`);
    });
    container.appendChild(btn);
  });
}

function renderLearnSidebar() {
  const totalTopics = state.learn.categories.reduce((acc, c) => acc + c.topics.length, 0);
  const doneCount = state.learn.categories.reduce(
    (acc, c) => acc + c.topics.filter((t) => state.learn.doneTopics.has(t.id)).length,
    0
  );
  const totalQuestions = state.questions.length || 563;
  const totalCorrect = state.questions.filter(
    (q) => state.progress.questionStatus[questionUid(q)] === "correct"
  ).length;
  const summaryEl = document.getElementById("learnProgressSummary");
  if (summaryEl) {
    summaryEl.textContent = `${doneCount} / ${totalTopics} Themen gelernt · ${totalCorrect} / ${totalQuestions} Fragen richtig`;
  }
  updateModeGuideMeta();

  const treeEl = document.getElementById("learnTree");
  if (!treeEl) return;
  treeEl.innerHTML = "";

  state.learn.categories.forEach((cat) => {
    const group = document.createElement("div");
    group.className = "module-group";

    const catDone = cat.topics.filter((t) => state.learn.doneTopics.has(t.id)).length;
    const catBtn = document.createElement("button");
    catBtn.className = `learn-tree-cat-btn ${state.learn.activeCat === cat.id ? "active" : ""}`;
    catBtn.innerHTML = `<span>${escapeHtml(cat.shortTitle)}</span><span class="chapter-count">${catDone}/${cat.topics.length}</span>`;
    catBtn.addEventListener("click", () => {
      state.learn.activeCat = state.learn.activeCat === cat.id ? "all" : cat.id;
      renderLearnCategoryPills();
      renderLearnSidebar();
      renderLearnContent();
      scrollToLearnCategory(state.learn.activeCat !== "all" ? cat.id : null);
      pushRoute(
        state.learn.activeCat === "all"
          ? `#/${VIEW_TO_SLUG.learn}`
          : `#/${VIEW_TO_SLUG.learn}/${cat.id}`
      );
    });
    group.appendChild(catBtn);

    cat.topics.forEach((topic) => {
      const isDone = state.learn.doneTopics.has(topic.id);
      const tBtn = document.createElement("button");
      tBtn.className = `learn-tree-btn ${isDone ? "done" : ""}`;
      tBtn.innerHTML = `
        <span class="learn-tree-title">${isDone ? "✓ " : ""}${escapeHtml(topic.title)}</span>
        <span class="chapter-count">${topic.facts.length}</span>
      `;
      tBtn.addEventListener("click", () => {
        if (state.learn.activeCat !== "all" && state.learn.activeCat !== cat.id) {
          state.learn.activeCat = cat.id;
          renderLearnCategoryPills();
          renderLearnSidebar();
          renderLearnContent();
        }
        const target = document.getElementById(`topic-${topic.id}`);
        if (target) {
          target.open = true;
          target.scrollIntoView({ behavior: "smooth", block: "start" });
        }
        pushRoute(`#/${VIEW_TO_SLUG.learn}/${cat.id}/${topic.id}`);
      });
      group.appendChild(tBtn);
    });

    treeEl.appendChild(group);
  });
}

function practiceCategoryFromLearn(kategorie) {
  const catId = getCatIdByKategorie(kategorie);
  switchView("practice", { scroll: false, updateHistory: false });

  document.getElementById("randomPracticeScreen").classList.add("hidden");
  document.getElementById("practiceHomeScreen").classList.remove("hidden");
  const filterEl = document.getElementById("catalogCategoryFilter");
  if (filterEl) filterEl.value = kategorie;
  updateModeGuideVisibility();

  document
    .querySelectorAll('#randomCategoryCheckboxes input[type="checkbox"]')
    .forEach((cb) => {
      cb.checked = cb.value === kategorie;
    });
  updateRandomPromptCounts();
  renderCatalogResults(false);
  pushRoute(catId ? `#/${VIEW_TO_SLUG.practice}/${catId}` : `#/${VIEW_TO_SLUG.practice}`);
  document.getElementById("randomSetupCard")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderLearnContent() {
  const container = document.getElementById("learnSectionsContainer");
  const matchSummary = document.getElementById("learnMatchSummary");
  if (!container) return;

  const filtered = getFilteredLearnData();
  const topicCount = filtered.reduce((acc, c) => acc + c.topics.length, 0);
  const factCount = filtered.reduce(
    (acc, c) => acc + c.topics.reduce((s, t) => s + t.facts.length, 0),
    0
  );
  if (matchSummary) {
    matchSummary.textContent = `${filtered.length} Sachgebiete · ${topicCount} Themen · ${factCount} Merkpunkte`;
  }

  if (filtered.length === 0) {
    container.innerHTML = `<div class="card"><p class="muted">Keine passenden Lerninhalte für diese Suche gefunden.</p></div>`;
    return;
  }

  container.innerHTML = "";
  filtered.forEach((cat) => {
    const catSection = document.createElement("section");
    catSection.className = "card learn-cat-section";
    catSection.id = `cat-${cat.id}`;

    const header = document.createElement("div");
    header.className = "learn-cat-header";
    header.innerHTML = `
      <div>
        <span class="badge badge-info learn-cat-qstat" data-cat-id="${escapeHtml(cat.id)}">${escapeHtml(cat.kategorie)}</span>
        <h2>${escapeHtml(cat.shortTitle)}</h2>
        <p class="muted small">${escapeHtml(cat.intro)}</p>
      </div>
    `;
    const practiceBtn = document.createElement("button");
    practiceBtn.className = "btn btn-secondary small";
    practiceBtn.textContent = "Sachgebiet üben";
    practiceBtn.addEventListener("click", () => practiceCategoryFromLearn(cat.kategorie));
    header.appendChild(practiceBtn);
    catSection.appendChild(header);

    const topicsWrap = document.createElement("div");
    topicsWrap.className = "learn-topics-list";

    cat.topics.forEach((topic) => {
      const isDone = state.learn.doneTopics.has(topic.id);
      const details = document.createElement("details");
      details.className = `learn-topic-card ${isDone ? "done" : ""}`;
      details.id = `topic-${topic.id}`;
      details.open = true;

      const summary = document.createElement("summary");
      summary.className = "learn-topic-summary";
      summary.innerHTML = `
        <div class="learn-topic-title-wrap">
          <span class="learn-topic-arrow" aria-hidden="true">▸</span>
          <span class="learn-topic-title">${escapeHtml(topic.title)}</span>
          <span class="chapter-count">${topic.facts.length} Punkte</span>
          <span class="learn-topic-qstat" data-topic-id="${escapeHtml(topic.id)}"></span>
        </div>
      `;

      const doneLabel = document.createElement("label");
      doneLabel.className = "learn-done-toggle";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = isDone;
      checkbox.addEventListener("click", (e) => e.stopPropagation());
      checkbox.addEventListener("change", () => {
        if (checkbox.checked) state.learn.doneTopics.add(topic.id);
        else state.learn.doneTopics.delete(topic.id);
        saveLearnDone();
        details.classList.toggle("done", checkbox.checked);
        renderLearnSidebar();
      });
      doneLabel.addEventListener("click", (e) => e.stopPropagation());
      doneLabel.appendChild(checkbox);
      doneLabel.appendChild(document.createTextNode("Gelernt"));
      summary.appendChild(doneLabel);
      details.appendChild(summary);

      const ul = document.createElement("ul");
      ul.className = "learn-facts-list";

      topic.facts.forEach((fact) => {
        const li = document.createElement("li");
        li.className = "learn-fact-item";

        const body = document.createElement("div");
        body.className = "learn-fact-body";
        body.innerHTML = `<strong>${escapeHtml(fact.label)}:</strong> ${escapeHtml(fact.text)}`;
        li.appendChild(body);

        const refs = document.createElement("div");
        refs.className = "learn-fact-refs";
        fact.q.forEach((num) => {
          const chip = document.createElement("button");
          chip.type = "button";
          const uid = `${cat.kategorie}::${num}`;
          const status = state.progress.questionStatus[uid];
          chip.dataset.uid = uid;
          chip.className = `learn-ref-chip ${status === "correct" ? "is-correct" : status === "wrong" ? "is-wrong" : ""}`;
          chip.textContent = `#${num}`;
          chip.title = `Originalfrage Nr. ${num} öffnen`;
          chip.addEventListener("click", () => openLearnQuestionModal(cat.kategorie, num));
          refs.appendChild(chip);
        });
        li.appendChild(refs);
        ul.appendChild(li);
      });

      details.appendChild(ul);
      topicsWrap.appendChild(details);
    });

    catSection.appendChild(topicsWrap);
    container.appendChild(catSection);
  });

  syncLearnProgressUi();
}

function openLearnQuestionModal(kategorie, nummer) {
  const q = state.questions.find(
    (item) => item.kategorie === kategorie && item.nummer === nummer
  );
  if (!q) return;
  state.learn.modalQuestion = q;
  state.learn.modalAnsweredKey = null;
  renderLearnQuestionModal();
  document.getElementById("learnQuestionModal").classList.remove("hidden");
}

function closeLearnQuestionModal() {
  document.getElementById("learnQuestionModal").classList.add("hidden");
  state.learn.modalQuestion = null;
  state.learn.modalAnsweredKey = null;
}

function renderLearnQuestionModal() {
  const q = state.learn.modalQuestion;
  if (!q) return;

  const answeredKey = state.learn.modalAnsweredKey;
  const answered = answeredKey !== null;
  const isRevealed = answeredKey === "__revealed__";
  const isOk = answeredKey === q.richtige_antwort;

  document.getElementById("learnModalMeta").textContent = `${q.kategorie} · Nr. ${q.nummer}`;
  document.getElementById("learnModalQuestion").textContent = `${q.nummer}. ${q.frage}`;

  const savedStatus = state.progress.questionStatus[questionUid(q)];
  const statusBadge = document.getElementById("learnModalStatusBadge");
  if (statusBadge) {
    statusBadge.classList.remove("hidden", "badge-success", "badge-danger", "badge-info");
    if (savedStatus === "correct") {
      statusBadge.textContent = "Richtig";
      statusBadge.classList.add("badge-success");
    } else if (savedStatus === "wrong") {
      statusBadge.textContent = "Falsch";
      statusBadge.classList.add("badge-danger");
    } else {
      statusBadge.textContent = "Offen";
      statusBadge.classList.add("badge-info");
    }
  }

  const optContainer = document.getElementById("learnModalOptions");
  optContainer.innerHTML = "";
  Object.entries(q.antwortmoeglichkeiten).forEach(([key, text]) => {
    const btn = document.createElement("button");
    btn.className = "option-btn";
    btn.disabled = answered;
    if (answered) {
      if (key === q.richtige_antwort) btn.classList.add("correct");
      else if (key === answeredKey) btn.classList.add("wrong");
    }
    btn.innerHTML = `<span class="option-key">${optionNum(key)}</span><span>${escapeHtml(text)}</span>`;
    btn.addEventListener("click", () => {
      state.learn.modalAnsweredKey = key;
      state.progress.questionStatus[questionUid(q)] =
        key === q.richtige_antwort ? "correct" : "wrong";
      saveProgress();
      renderLearnQuestionModal();
    });
    optContainer.appendChild(btn);
  });

  const feedbackEl = document.getElementById("learnModalFeedback");
  if (answered) {
    feedbackEl.innerHTML = `
      <div class="quiz-feedback ${isOk || isRevealed ? "ok" : "err"}">
        <div>
          ${
            isOk
              ? "Richtig!"
              : isRevealed
              ? `Richtige Antwort: <strong>${optionNum(q.richtige_antwort)})</strong> ${escapeHtml(q.richtige_antwort_text)}`
              : `Leider falsch. Richtig ist <strong>${optionNum(q.richtige_antwort)})</strong> ${escapeHtml(q.richtige_antwort_text)}`
          }
        </div>
        ${
          !isOk && q.erklaerung
            ? `<div class="explanation-text"><strong>Erklärung:</strong> ${escapeHtml(q.erklaerung)}</div>`
            : ""
        }
      </div>
    `;
  } else {
    feedbackEl.innerHTML = "";
  }
}

function initLearnView() {
  document.getElementById("learnSearchInput")?.addEventListener("input", (e) => {
    state.learn.query = e.target.value;
    renderLearnContent();
  });

  document.getElementById("learnExpandAllBtn")?.addEventListener("click", () => {
    document.querySelectorAll("#learnSectionsContainer .learn-topic-card").forEach((d) => {
      d.open = true;
    });
  });

  document.getElementById("learnCollapseAllBtn")?.addEventListener("click", () => {
    document.querySelectorAll("#learnSectionsContainer .learn-topic-card").forEach((d) => {
      d.open = false;
    });
  });

  const modal = document.getElementById("learnQuestionModal");
  document.getElementById("closeLearnModalBtn")?.addEventListener("click", closeLearnQuestionModal);
  modal?.addEventListener("click", (e) => {
    if (e.target === modal) closeLearnQuestionModal();
  });
  document.getElementById("learnModalRevealBtn")?.addEventListener("click", () => {
    if (!state.learn.modalQuestion) return;
    state.learn.modalAnsweredKey = "__revealed__";
    renderLearnQuestionModal();
  });
}

async function init() {
  initTheme();
  initNavigation();
  initExamControls();
  initRandomPractice();
  initCatalogSearch();
  initShareAndSync();
  initLearnView();
  initKeyboardShortcuts();
  document.getElementById("resetProgressBtn").addEventListener("click", () => {
    if (!confirm("Gespeicherten Lernstand (richtige/falsche Fragen, Klausuren & gelernte Themen) wirklich zurücksetzen?")) {
      return;
    }
    state.progress = { examHistory: [], questionStatus: {} };
    state.learn.doneTopics = new Set();
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(LEGACY_STORAGE_KEY);
    localStorage.removeItem(LEARN_DONE_STORAGE_KEY);
    syncAllProgressViews();
    renderExamHistory();
    renderSelectedCatalogQuestion();
    renderCatalogResults();
    renderLearnSidebar();
    renderLearnContent();
  });
  const [questions, learnData] = await Promise.all([fetchQuestions(), fetchLearnData()]);
  state.questions = questions;
  state.categories = [...new Set(state.questions.map((q) => q.kategorie))];
  state.learn.categories = Array.isArray(learnData) ? learnData : [];
  if (syncQuestionStatusFromExamHistory()) {
    saveProgress();
  }
  autoMarkCompletedLearnTopics();
  updateCatalogStat();
  populateReviewCategories();
  renderRandomCategoryCheckboxes();
  renderExamHistory();
  renderCatalogResults();
  renderLearnCategoryPills();
  renderLearnSidebar();
  renderLearnContent();
  updateModeGuideMeta();
  const initialHash = window.location.hash || "";
  if (initialHash.startsWith("#sync=")) {
    switchView(state.activeView, { force: true, scroll: false, updateHistory: false });
    checkIncomingSync();
  } else if (initialHash.startsWith("#/")) {
    applyRouteFromHash({ replaceInvalid: true, scroll: false });
  } else {
    switchView(state.activeView, { force: true, scroll: false, updateHistory: false });
    pushRoute(buildCurrentRouteHash(), true);
  }
  window.addEventListener("popstate", handleRouteChange);
  window.addEventListener("hashchange", handleRouteChange);
  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_KEY || e.key === LEGACY_STORAGE_KEY) {
      state.progress = loadProgress();
      syncQuestionStatusFromExamHistory();
      renderExamHistory();
      syncAllProgressViews();
    } else if (e.key === LEARN_DONE_STORAGE_KEY) {
      state.learn.doneTopics = loadLearnDone();
      renderLearnSidebar();
      renderLearnContent();
    }
  });
}

init();

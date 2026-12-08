/* Open Fischerprüfung – Multi-Bundesland (Lernen, Üben & Probeklausur) */

const PROGRESS_STORAGE_KEY = "fischerpruefung_progress_v2";
const LEARN_DONE_STORAGE_KEY = "fischerpruefung_learn_done_v2";
const ACTIVE_STATE_STORAGE_KEY = "fischerpruefung_active_state_v2";
const VIEW_STORAGE_KEY = "fischerpruefung_view_v2";
const THEME_STORAGE_KEY = "fischerpruefung_hessen_theme";
const ACCESS_STORAGE_KEY = "fischerpruefung_access_granted";
const STATE_DATA_CACHE_NAME = "open-fischerpruefung-data-v1";

const LEGACY_PROGRESS_KEYS = ["fischerpruefung_hessen_progress_v1", "fk_hessen_progress_v1"];
const LEGACY_LEARN_DONE_KEY = "fischerpruefung_hessen_learn_done_v1";
const LEGACY_VIEW_KEY = "fischerpruefung_hessen_view_v1";

const VALID_VIEWS = new Set(["learn", "practice", "exam"]);
const VALID_CATALOG_STATUS_FILTERS = new Set(["all", "correct", "wrong", "unanswered"]);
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

const DEFAULT_BUNDESLAND = "hessen";
const STATE_CODES = {
  "baden-wuerttemberg": "BW",
  bayern: "BY",
  berlin: "BE",
  brandenburg: "BB",
  bremen: "HB",
  hamburg: "HH",
  hessen: "HE",
  "mecklenburg-vorpommern": "MV",
  niedersachsen: "NI",
  "nordrhein-westfalen": "NW",
  "rheinland-pfalz": "RP",
  saarland: "SL",
  sachsen: "SN",
  "sachsen-anhalt": "ST",
  "schleswig-holstein": "SH",
  thueringen: "TH",
};

const DEFAULT_CATEGORY_SLUGS = {
  "1. Allgemeine Fischkunde (AFk)": "afk",
  "2. Gewässerökologie (GeÖ)": "geoe",
  "3. Rechtskunde (Rk)": "rk",
  "4. Gerätekunde (Gk)": "gk",
  "5. Spezielle Fischkunde": "sfk",
};

const REPO_URL = "https://github.com/stefanseeger/open-fischerpruefung";

const lazyLoadCache = {
  index: null,
  questions: new Map(),
  learn: new Map(),
};

function migrateLegacyStorageOnce() {
  try {
    if (!localStorage.getItem(PROGRESS_STORAGE_KEY)) {
      let legacyRaw = null;
      for (const key of LEGACY_PROGRESS_KEYS) {
        const val = localStorage.getItem(key);
        if (val) {
          legacyRaw = val;
          break;
        }
      }
      if (legacyRaw) {
        const parsed = JSON.parse(legacyRaw);
        if (parsed && typeof parsed === "object") {
          const migrated = {
            version: 2,
            byState: {
              [DEFAULT_BUNDESLAND]: {
                examHistory: Array.isArray(parsed.examHistory) ? parsed.examHistory : [],
                questionStatus:
                  parsed.questionStatus && typeof parsed.questionStatus === "object"
                    ? parsed.questionStatus
                    : {},
              },
            },
          };
          localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(migrated));
        }
      }
    }

    if (!localStorage.getItem(LEARN_DONE_STORAGE_KEY)) {
      const legacyLearn = localStorage.getItem(LEGACY_LEARN_DONE_KEY);
      if (legacyLearn) {
        const parsed = JSON.parse(legacyLearn);
        if (Array.isArray(parsed)) {
          localStorage.setItem(
            LEARN_DONE_STORAGE_KEY,
            JSON.stringify({
              version: 2,
              byState: { [DEFAULT_BUNDESLAND]: parsed },
            })
          );
        }
      }
    }

    if (!localStorage.getItem(VIEW_STORAGE_KEY)) {
      const legacyView = localStorage.getItem(LEGACY_VIEW_KEY);
      if (legacyView && VALID_VIEWS.has(legacyView)) {
        localStorage.setItem(VIEW_STORAGE_KEY, legacyView);
      }
    }
  } catch {
    // Ignore storage errors
  }
}

function loadInitialActiveState() {
  try {
    const saved = localStorage.getItem(ACTIVE_STATE_STORAGE_KEY);
    if (saved && typeof saved === "string") return saved;
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_BUNDESLAND;
}

function saveActiveState(slug) {
  try {
    localStorage.setItem(ACTIVE_STATE_STORAGE_KEY, slug);
  } catch {
    // Ignore storage errors
  }
}

function loadInitialView() {
  try {
    const saved = localStorage.getItem(VIEW_STORAGE_KEY) || localStorage.getItem(LEGACY_VIEW_KEY);
    if (saved && VALID_VIEWS.has(saved)) return saved;
  } catch {
    // Ignore storage errors
  }
  return "learn";
}

function readProgressStore() {
  try {
    const raw = localStorage.getItem(PROGRESS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && parsed.byState && typeof parsed.byState === "object") {
        return { version: 2, byState: parsed.byState };
      }
    }
  } catch {
    // Ignore corrupted storage
  }
  return { version: 2, byState: {} };
}

function writeProgressStore(store) {
  try {
    localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage errors
  }
}

function loadProgress(bundesland = DEFAULT_BUNDESLAND) {
  const store = readProgressStore();
  const entry = store.byState?.[bundesland];
  if (entry && typeof entry === "object") {
    return {
      examHistory: Array.isArray(entry.examHistory) ? entry.examHistory : [],
      questionStatus:
        entry.questionStatus && typeof entry.questionStatus === "object"
          ? { ...entry.questionStatus }
          : {},
    };
  }
  return { examHistory: [], questionStatus: {} };
}

function saveProgress(bundesland = state.bundesland) {
  const store = readProgressStore();
  store.byState[bundesland] = {
    examHistory: (state.progress.examHistory || []).slice(0, 10),
    questionStatus: state.progress.questionStatus || {},
  };
  writeProgressStore(store);
  syncAllProgressViews();
}

function readLearnDoneStore() {
  try {
    const raw = localStorage.getItem(LEARN_DONE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && parsed.byState && typeof parsed.byState === "object") {
        return { version: 2, byState: parsed.byState };
      }
    }
  } catch {
    // Ignore corrupted storage
  }
  return { version: 2, byState: {} };
}

function loadLearnDone(bundesland = DEFAULT_BUNDESLAND) {
  const store = readLearnDoneStore();
  const arr = store.byState?.[bundesland];
  return new Set(Array.isArray(arr) ? arr : []);
}

function saveLearnDone(bundesland = state.bundesland) {
  try {
    const store = readLearnDoneStore();
    store.byState[bundesland] = [...state.learn.doneTopics];
    localStorage.setItem(LEARN_DONE_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage errors
  }
}

migrateLegacyStorageOnce();
const initialBundeland = loadInitialActiveState();

const state = {
  indexData: null,
  states: [],
  stateMap: new Map(),
  cachedBundeslaender: new Set(),
  cacheErrors: new Map(),
  pwaError: "",
  bundesland: initialBundeland,
  activeView: loadInitialView(),
  loaded: {
    questions: false,
    learn: false,
  },
  loadedQuestionsMeta: null,
  questions: [],
  categories: [],
  progress: loadProgress(initialBundeland),
  learn: {
    categories: [],
    activeCat: "all",
    query: "",
    doneTopics: loadLearnDone(initialBundeland),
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
    groups: [],
    rules: null,
    answers: {},
    flagged: new Set(),
    currentIdx: 0,
    remainingSeconds: 120 * 60,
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

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function slugifyCategory(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function getActiveStateMeta(slug = state.bundesland) {
  return state.stateMap.get(slug) || {
    bundesland: slug === "hessen" ? "Hessen" : slug,
    slug,
    verfuegbar: true,
    lernen_verfuegbar: slug === "hessen",
    loesungen_enthalten: slug === "hessen",
    loesungen_status: slug === "hessen" ? "amtlich" : "nicht_verfuegbar",
    anzahl_fragen: 0,
    kategorien: [],
    quellen: { seite: "", dateien: [] },
  };
}

function getStateCode(slug) {
  return STATE_CODES[slug] || String(slug || "DE").slice(0, 2).toUpperCase();
}

function getStateSolutionsStatus(meta = getActiveStateMeta()) {
  if (meta?.loesungen_status) return meta.loesungen_status;
  if (!meta?.verfuegbar) return "nicht_verfuegbar";
  if (meta.loesungen_enthalten) return "amtlich";
  return "ki_geschaetzt";
}

function isAiSolutionsState(meta = getActiveStateMeta()) {
  if (!meta?.verfuegbar) return false;
  const loadedStatus = state.loadedQuestionsMeta?.loesungen_status;
  const status = loadedStatus || getStateSolutionsStatus(meta);
  if (status === "ki_geschaetzt") return true;
  if (status === "amtlich") return false;
  return !meta.loesungen_enthalten;
}

function isAiQuestion(q) {
  return Boolean(q && (q.ki_generiert || q.antwort_quelle === "ki_geschaetzt"));
}

function isBildfrageOhneAbbildung(q) {
  return Boolean(q && q.bildfrage_ohne_abbildung);
}

function isOriginalImageQuestion(q) {
  return Boolean(q && (q.enthaelt_bild || q.bildfrage_ohne_abbildung));
}

function getQuestionCatalogLink(q) {
  const meta = getActiveStateMeta();
  const loaded = state.loadedQuestionsMeta || {};
  const dateien = loaded?.quellen?.dateien || meta?.quellen?.dateien || [];
  const katLower = String(q?.kategorie || "").trim().toLowerCase();
  let chosen = null;
  if (Array.isArray(dateien) && dateien.length > 0) {
    chosen =
      (katLower && dateien.find((f) => f?.url && String(f.titel || "").toLowerCase().includes(katLower))) ||
      dateien.find((f) => f?.url) ||
      null;
  }
  const url = chosen?.url || loaded?.quelle || meta?.quelle || loaded?.quellen?.seite || meta?.quellen?.seite || "";
  if (!/^https?:\/\//i.test(url)) return null;
  const label = chosen?.titel || `Öffentlicher Fragenkatalog (${meta?.bundesland || "Originalquelle"})`;
  return { url, label };
}

function renderImageCopyrightNoticeHtml(q) {
  if (!isOriginalImageQuestion(q)) return "";
  const baseText = q.richtige_antwort
    ? `<strong>Hinweis zum Bild:</strong> Diese Frage enthielt ursprünglich eine Abbildung, die aus urheberrechtlichen Gründen nicht angezeigt werden kann. Die richtige Antwort wurde daher direkt ausgewählt.`
    : `<strong>Hinweis zum Bild:</strong> Diese Frage enthielt ursprünglich eine Abbildung, die aus urheberrechtlichen Gründen nicht angezeigt werden kann. Da für dieses Bundesland kein amtlicher Lösungsschlüssel vorliegt, kann ohne Abbildung keine Antwort bestimmt werden.`;
  const link = getQuestionCatalogLink(q);
  const linkHtml = link
    ? ` <a href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(link.label)}">Öffentlichen Fragenkatalog öffnen ↗</a>`
    : "";
  return `${baseText}${linkHtml}`;
}

function renderQuestionBadgesHtml(q, { includeAi = true, includeBild = true } = {}) {
  const parts = [];
  if (includeAi && isAiQuestion(q)) {
    parts.push(`<span class="badge badge-warning">KI-Vorschlag</span>`);
  }
  if (includeBild && isOriginalImageQuestion(q)) {
    parts.push(`<span class="badge badge-bildfrage">Bild urheberrechtlich geschützt</span>`);
  }
  return parts.join(" ");
}

function getPruefungsordnung(meta = getActiveStateMeta()) {
  const po = state.loadedQuestionsMeta?.pruefungsordnung || meta?.pruefungsordnung;
  if (po && Array.isArray(po.sachgebiete) && po.sachgebiete.length > 0) {
    return po;
  }
  const cats = state.categories.length > 0 ? state.categories : (meta?.kategorien || []);
  const perGroup = cats.length === 6 ? 10 : 12;
  const count = cats.length > 0 ? cats.length * perGroup : 60;
  return {
    rechtsgrundlage: meta?.bundesland ? `Prüfungsordnung ${meta.bundesland}` : "Prüfungsordnung",
    anzahl_fragen: count,
    zeitlimit_minuten: 120,
    mindestpunktzahl_gesamt: 45,
    mindestpunktzahl_pro_sachgebiet: cats.length === 6 ? 6 : 9,
    praxispruefung: null,
    sachgebiete: cats.map((c) => ({ titel: c, anzahl: perGroup, kategorien: [c] })),
  };
}

function findGroupTitleForKategorie(kategorie, rules = getPruefungsordnung()) {
  const match = rules.sachgebiete?.find((g) => (g.kategorien || []).includes(kategorie));
  return match ? match.titel : kategorie;
}

function getCatIdByKategorie(kategorie) {
  const fromLearn = state.learn.categories.find((c) => c.kategorie === kategorie)?.id;
  if (fromLearn) return fromLearn;
  if (state.bundesland === DEFAULT_BUNDESLAND && DEFAULT_CATEGORY_SLUGS[kategorie]) {
    return DEFAULT_CATEGORY_SLUGS[kategorie];
  }
  return slugifyCategory(kategorie) || null;
}

function getKategorieByCatId(catId) {
  if (!catId) return null;
  const fromLearn = state.learn.categories.find((c) => c.id === catId)?.kategorie;
  if (fromLearn) return fromLearn;
  if (state.bundesland === DEFAULT_BUNDESLAND) {
    const legacy = Object.entries(DEFAULT_CATEGORY_SLUGS).find(([, s]) => s === catId)?.[0];
    if (legacy) return legacy;
  }
  const metaCats = getActiveStateMeta()?.kategorien || [];
  const pool = state.categories.length > 0 ? state.categories : metaCats;
  return pool.find((k) => slugifyCategory(k) === catId) || null;
}

function updateDocumentTitle() {
  const meta = getActiveStateMeta();
  const base = `Open Fischerprüfung (${meta.bundesland})`;
  if (!meta.verfuegbar) {
    document.title = `${meta.bundesland} – Katalog nicht verfügbar | Open Fischerprüfung`;
    return;
  }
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
    document.title = cat
      ? `Üben – ${cat.shortTitle} | ${base}`
      : catFilter && catFilter !== "all"
      ? `Üben – ${catFilter} | ${base}`
      : `Üben | ${base}`;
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
  const meta = getActiveStateMeta();
  const prefix = `#/${state.bundesland}`;
  if (!meta.verfuegbar) {
    return prefix;
  }
  if (state.activeView === "learn") {
    if (state.learn.activeCat && state.learn.activeCat !== "all") {
      return `${prefix}/${VIEW_TO_SLUG.learn}/${state.learn.activeCat}`;
    }
    return `${prefix}/${VIEW_TO_SLUG.learn}`;
  }
  if (state.activeView === "practice") {
    const randomScreen = document.getElementById("randomPracticeScreen");
    if (randomScreen && !randomScreen.classList.contains("hidden")) {
      return `${prefix}/${VIEW_TO_SLUG.practice}/runde`;
    }
    const catFilter = document.getElementById("catalogCategoryFilter")?.value;
    const catId = catFilter && catFilter !== "all" ? getCatIdByKategorie(catFilter) : null;
    const statusFilter = document.getElementById("catalogStatusFilter")?.value || "all";
    const route = catId
      ? `${prefix}/${VIEW_TO_SLUG.practice}/${catId}`
      : `${prefix}/${VIEW_TO_SLUG.practice}`;
    return statusFilter === "all" ? route : `${route}?status=${encodeURIComponent(statusFilter)}`;
  }
  if (state.exam.active) {
    return `${prefix}/${VIEW_TO_SLUG.exam}/aktiv`;
  }
  const resultsScreen = document.getElementById("examResultsScreen");
  if (resultsScreen && !resultsScreen.classList.contains("hidden")) {
    return state.exam.activeHistoryIdx !== null && state.exam.activeHistoryIdx !== undefined
      ? `${prefix}/${VIEW_TO_SLUG.exam}/auswertung/${state.exam.activeHistoryIdx}`
      : `${prefix}/${VIEW_TO_SLUG.exam}/auswertung`;
  }
  return `${prefix}/${VIEW_TO_SLUG.exam}`;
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
  const [routePath, query = ""] = cleaned.split("?", 2);
  const parts = routePath.split("/").filter(Boolean);
  if (parts.length === 0) return null;
  const statusFilter = new URLSearchParams(query).get("status")?.toLowerCase() || null;

  const firstLower = parts[0].toLowerCase();
  if (state.stateMap.has(firstLower)) {
    const view = parts[1] ? SLUG_TO_VIEW[parts[1].toLowerCase()] || null : null;
    return {
      type: "route",
      bundesland: firstLower,
      view,
      sub1: parts[2] || null,
      sub2: parts[3] || null,
      statusFilter,
      hadStatePrefix: true,
    };
  }

  const legacyView = SLUG_TO_VIEW[firstLower];
  if (legacyView) {
    return {
      type: "route",
      bundesland: DEFAULT_BUNDESLAND,
      view: legacyView,
      sub1: parts[1] || null,
      sub2: parts[2] || null,
      statusFilter,
      hadStatePrefix: false,
    };
  }

  return null;
}

async function applyRouteFromHash({ replaceInvalid = false, scroll = true } = {}) {
  const rawHash = window.location.hash || "";
  if (rawHash.startsWith("#sync=")) {
    await checkIncomingSync();
    return;
  }

  const parsed = parseRouteHash(rawHash);
  if (!parsed) {
    const meta = getActiveStateMeta();
    if (!meta.verfuegbar) {
      await renderUnavailableStateView(meta);
    } else {
      await loadActiveViewData();
      switchView(state.activeView, { force: true, scroll: false, updateHistory: false });
    }
    ensureStateDataCached();
    if (replaceInvalid || rawHash) {
      pushRoute(buildCurrentRouteHash(), true);
    }
    return;
  }

  const targetSlug = parsed.bundesland;
  const targetMeta = getActiveStateMeta(targetSlug);
  const targetView = parsed.view || (targetMeta.verfuegbar ? state.activeView : "learn");

  if (
    state.exam.active &&
    (targetSlug !== state.bundesland || !(targetView === "exam" && parsed.sub1 === "aktiv")) &&
    !confirm(
      "Eine Probeklausur läuft gerade (Timer läuft im Hintergrund weiter). Trotzdem den Bereich bzw. das Bundesland wechseln?"
    )
  ) {
    lastAppliedHash = `#/${state.bundesland}/${VIEW_TO_SLUG.exam}/aktiv`;
    history.pushState(null, "", lastAppliedHash);
    updateDocumentTitle();
    return;
  }

  if (targetSlug !== state.bundesland) {
    resetStateWorkspace(targetSlug);
  }

  if (!targetMeta.verfuegbar) {
    await renderUnavailableStateView(targetMeta);
    ensureStateDataCached(targetSlug);
    const canonical = `#/${targetSlug}`;
    lastAppliedHash = canonical;
    updateDocumentTitle();
    if (replaceInvalid && rawHash !== canonical) {
      history.replaceState(null, "", canonical);
    }
    return;
  }

  showAvailableWorkspace();

  if (targetView === "learn") {
    if (targetMeta.lernen_verfuegbar) {
      await ensureLearnDataLoaded(targetSlug);
    }
  } else {
    await ensureQuestionsLoaded(targetSlug);
  }

  isApplyingRoute = true;
  try {
    if (targetView === "learn") {
      switchView("learn", { force: true, scroll: false, updateHistory: false });
      if (!targetMeta.lernen_verfuegbar) {
        renderLearnUnavailableCard(targetMeta);
      } else {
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
      }
    } else if (targetView === "practice") {
      switchView("practice", { force: true, scroll: false, updateHistory: false });
      const isRandomRound = parsed.sub1 === "runde" && state.random.items.length > 0;
      if (isRandomRound) {
        document.getElementById("practiceHomeScreen").classList.add("hidden");
        document.getElementById("randomPracticeScreen").classList.remove("hidden");
        renderRandomQuestion();
      } else {
        document.getElementById("randomPracticeScreen").classList.add("hidden");
        document.getElementById("practiceHomeScreen").classList.remove("hidden");
        const kat = parsed.sub1 ? getKategorieByCatId(parsed.sub1) : null;
        const filterEl = document.getElementById("catalogCategoryFilter");
        const statusFilterEl = document.getElementById("catalogStatusFilter");
        if (filterEl) filterEl.value = kat || "all";
        const statusFilter = VALID_CATALOG_STATUS_FILTERS.has(parsed.statusFilter)
          ? parsed.statusFilter
          : "all";
        if (statusFilterEl) statusFilterEl.value = statusFilter;

        document
          .querySelectorAll('#randomCategoryCheckboxes input[type="checkbox"]')
          .forEach((cb) => {
            cb.checked = kat ? cb.value === kat : true;
          });
        updateRandomPromptCounts();
        renderCatalogResults(false);

        if (
          replaceInvalid &&
          ((parsed.sub1 && !kat) ||
            (parsed.statusFilter && !VALID_CATALOG_STATUS_FILTERS.has(parsed.statusFilter)))
        ) {
          history.replaceState(null, "", buildCurrentRouteHash());
        }
      }
      if (scroll) {
        const target = isRandomRound
          ? document.getElementById("randomPracticeScreen")
          : null;
        if (target) {
          target.scrollIntoView({ behavior: "smooth", block: "start" });
        } else {
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      }
    } else if (targetView === "exam") {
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
            history.replaceState(null, "", `#/${targetSlug}/${VIEW_TO_SLUG.exam}`);
          }
        }
      } else {
        document.getElementById("examActiveScreen").classList.add("hidden");
        document.getElementById("examResultsScreen").classList.add("hidden");
        document.getElementById("examStartScreen").classList.remove("hidden");
        if (replaceInvalid && parsed.sub1) {
          history.replaceState(null, "", `#/${targetSlug}/${VIEW_TO_SLUG.exam}`);
        }
      }
      if (scroll) window.scrollTo({ top: 0, behavior: "smooth" });
    }

    if (replaceInvalid && (!parsed.hadStatePrefix || !parsed.view)) {
      history.replaceState(null, "", buildCurrentRouteHash());
    }
  } finally {
    isApplyingRoute = false;
  }

  lastAppliedHash = window.location.hash || buildCurrentRouteHash();
  updateModeGuideVisibility();
  updateDocumentTitle();
  ensureStateDataCached(targetSlug);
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

function resetStateWorkspace(newSlug) {
  if (state.exam.timerId) {
    clearInterval(state.exam.timerId);
    state.exam.timerId = null;
  }
  state.bundesland = newSlug;
  saveActiveState(newSlug);

  state.loaded.questions = false;
  state.loaded.learn = false;
  state.loadedQuestionsMeta = null;
  state.questions = [];
  state.categories = [];
  state.progress = loadProgress(newSlug);

  state.learn.categories = [];
  state.learn.activeCat = "all";
  state.learn.query = "";
  state.learn.doneTopics = loadLearnDone(newSlug);
  state.learn.modalQuestion = null;
  state.learn.modalAnsweredKey = null;

  state.random = {
    items: [],
    pos: 0,
    score: 0,
    answered: false,
    selectedKey: null,
  };

  const rules = getPruefungsordnung(getActiveStateMeta(newSlug));
  state.exam = {
    active: false,
    items: [],
    groups: [],
    rules,
    answers: {},
    flagged: new Set(),
    currentIdx: 0,
    remainingSeconds: rules.zeitlimit_minuten * 60,
    timerId: null,
    results: null,
    activeHistoryIdx: null,
    reviewFilter: "all",
    reviewCat: "all",
    promptedAllAnswered: false,
  };

  catalogMatches = [];
  catalogAnswers.clear();
  catalogImageObserver?.disconnect();

  const catalogCatEl = document.getElementById("catalogCategoryFilter");
  if (catalogCatEl) catalogCatEl.innerHTML = '<option value="all">Alle Sachgebiete</option>';
  const reviewCatEl = document.getElementById("reviewCategoryFilter");
  if (reviewCatEl) reviewCatEl.innerHTML = '<option value="all">Alle Sachgebiete</option>';

  const catalogSearchEl = document.getElementById("catalogSearchInput");
  if (catalogSearchEl) catalogSearchEl.value = "";
  const catalogStatusEl = document.getElementById("catalogStatusFilter");
  if (catalogStatusEl) catalogStatusEl.value = "all";
  const learnSearchEl = document.getElementById("learnSearchInput");
  if (learnSearchEl) learnSearchEl.value = "";
  const randomIncludeImagesEl = document.getElementById("randomIncludeImages");
  if (randomIncludeImagesEl) randomIncludeImagesEl.checked = false;
  const resultsList = document.getElementById("catalogResultsList");
  if (resultsList) resultsList.innerHTML = "";
  const learnContainer = document.getElementById("learnSectionsContainer");
  if (learnContainer) learnContainer.innerHTML = "";
  const learnTree = document.getElementById("learnTree");
  if (learnTree) learnTree.innerHTML = "";

  document.getElementById("randomPracticeScreen")?.classList.add("hidden");
  document.getElementById("practiceHomeScreen")?.classList.remove("hidden");
  document.getElementById("examActiveScreen")?.classList.add("hidden");
  document.getElementById("examResultsScreen")?.classList.add("hidden");
  document.getElementById("examStartScreen")?.classList.remove("hidden");

  updateTopbarUi();
  updateExamRulesUi();
  renderFooter();
  renderExamHistory();
  updateModeGuideMeta();
}

function showAvailableWorkspace() {
  document.getElementById("unavailableStateCard")?.classList.add("hidden");
  updateAiBanner();
  updateModeGuideVisibility();
}

async function renderUnavailableStateView(meta) {
  let enriched = { ...meta };
  if ((!enriched.zustaendige_stelle || !enriched.pruefungsdetails) && enriched.slug) {
    try {
      const payload = await fetchQuestionsPayload(enriched.slug);
      if (payload && typeof payload === "object") {
        enriched = { ...enriched, ...payload };
      }
    } catch {
      // Ignore metadata enrichment failure
    }
  }

  document.getElementById("aiSolutionsBanner")?.classList.add("hidden");
  document.getElementById("modeGuide")?.classList.add("hidden");
  document.getElementById("view-learn")?.classList.remove("active");
  document.getElementById("view-practice")?.classList.remove("active");
  document.getElementById("view-exam")?.classList.remove("active");

  const card = document.getElementById("unavailableStateCard");
  if (!card) return;
  card.classList.remove("hidden");

  const isCopyright = enriched.status === "urheberrechtlich_geschuetzt";
  const badgeText = isCopyright
    ? "Urheberrechtlich geschützt"
    : "Öffentlich nicht zugänglich";
  const badgeClass = isCopyright ? "badge-warning" : "badge-muted";

  const details = enriched.pruefungsdetails || {};
  const detailItems = [];
  if (details.anzahl_katalogfragen_ca) {
    detailItems.push(`ca. ${details.anzahl_katalogfragen_ca} Katalogfragen`);
  }
  if (details.pruefungsfragen) {
    detailItems.push(`${details.pruefungsfragen} Prüfungsfragen`);
  }
  if (details.sachgebiete) {
    detailItems.push(`${details.sachgebiete} Sachgebiete`);
  }

  const quellen = enriched.quellen || {};
  const fileLinks = Array.isArray(quellen.dateien)
    ? quellen.dateien
        .map(
          (f) => `
            <div>
              <a href="${escapeHtml(f.url)}" target="_blank" rel="noopener noreferrer">
                ${escapeHtml(f.titel || f.url)}
              </a>
              ${f.hinweis ? `<div class="muted small">${escapeHtml(f.hinweis)}</div>` : ""}
            </div>
          `
        )
        .join("")
    : "";

  const availableStates = state.states.filter((s) => s.verfuegbar);
  const switchButtonsHtml = availableStates
    .map(
      (s) => `
        <button type="button" class="btn btn-secondary small" data-switch-state="${escapeHtml(s.slug)}">
          ${escapeHtml(s.bundesland)} (${s.anzahl_fragen} Fragen)
        </button>
      `
    )
    .join("");

  card.innerHTML = `
    <div>
      <span class="badge ${badgeClass}">${escapeHtml(badgeText)}</span>
      <h1>${escapeHtml(enriched.bundesland)}: Fragenkatalog nicht verfügbar</h1>
    </div>
    <p>${escapeHtml(enriched.hinweis || "Dieser Fragenkatalog steht nicht als offener Download zur Verfügung.")}</p>

    <div class="unavailable-meta-grid">
      ${
        enriched.zustaendige_stelle
          ? `<div class="unavailable-meta-item">
               <div class="unavailable-meta-label">Zuständige Stelle / Verband</div>
               <div>${escapeHtml(enriched.zustaendige_stelle)}</div>
             </div>`
          : ""
      }
      ${
        detailItems.length > 0
          ? `<div class="unavailable-meta-item">
               <div class="unavailable-meta-label">Prüfungsdetails</div>
               <div>${escapeHtml(detailItems.join(" · "))}</div>
             </div>`
          : ""
      }
      ${
        enriched.lizenz_hinweis
          ? `<div class="unavailable-meta-item">
               <div class="unavailable-meta-label">Rechtlicher Hinweis</div>
               <div class="small muted">${escapeHtml(enriched.lizenz_hinweis)}</div>
             </div>`
          : ""
      }
    </div>

    <div class="unavailable-sources">
      <div class="unavailable-meta-label">Offizielle Quellen &amp; Informationen</div>
      ${
        quellen.seite || enriched.quelle
          ? `<div>
               <strong>Webseite:</strong>
               <a href="${escapeHtml(quellen.seite || enriched.quelle)}" target="_blank" rel="noopener noreferrer">
                 ${escapeHtml(quellen.seite || enriched.quelle)}
               </a>
             </div>`
          : ""
      }
      ${fileLinks}
    </div>

    <div>
      <div class="unavailable-meta-label" style="margin-bottom:8px;">Zu einem verfügbaren Bundesland wechseln</div>
      <div class="unavailable-switch-grid">
        ${switchButtonsHtml}
        <button type="button" class="btn btn-primary small" id="unavailableOpenPickerBtn">Alle 16 Bundesländer anzeigen</button>
      </div>
    </div>
  `;

  card.querySelectorAll("[data-switch-state]").forEach((btn) => {
    btn.addEventListener("click", () => selectBundesland(btn.dataset.switchState));
  });
  card.querySelector("#unavailableOpenPickerBtn")?.addEventListener("click", openStatePickerModal);

  updateTopbarUi();
  renderFooter(enriched);
  updateDocumentTitle();
}

function updateTopbarUi() {
  const meta = getActiveStateMeta();
  const rules = getPruefungsordnung(meta);
  const status = getStateSolutionsStatus(meta);

  const badgeEl = document.getElementById("brandBadge");
  if (badgeEl) badgeEl.textContent = getStateCode(meta.slug);

  const subEl = document.getElementById("brandSub");
  if (subEl) {
    const rightPart = meta.verfuegbar
      ? rules?.rechtsgrundlage || "Lernen, Üben & Probeklausur"
      : "Offizielle Quelleninfo";
    subEl.textContent = `${meta.bundesland} · ${rightPart}`;
  }

  const pickerLabel = document.getElementById("statePickerLabel");
  if (pickerLabel) pickerLabel.textContent = meta.bundesland;

  const pickerBadge = document.getElementById("statePickerBadge");
  if (pickerBadge) {
    pickerBadge.classList.remove("badge-success", "badge-warning", "badge-muted");
    if (!meta.verfuegbar) {
      pickerBadge.textContent = "Nicht verfügbar";
      pickerBadge.classList.add("badge-muted");
    } else if (status === "amtlich") {
      pickerBadge.textContent = "Amtlich";
      pickerBadge.classList.add("badge-success");
    } else if (status === "ki_geschaetzt") {
      pickerBadge.textContent = "KI-Lösungen";
      pickerBadge.classList.add("badge-warning");
    } else {
      pickerBadge.textContent = "Ohne Lösungen";
      pickerBadge.classList.add("badge-muted");
    }
  }

  updateCatalogStat();
}

function updateAiBanner() {
  const banner = document.getElementById("aiSolutionsBanner");
  if (!banner) return;
  const meta = getActiveStateMeta();
  if (!meta.verfuegbar || !isAiSolutionsState(meta)) {
    banner.classList.add("hidden");
    return;
  }
  const titleEl = document.getElementById("aiSolutionsBannerTitle");
  if (titleEl) {
    titleEl.textContent = `Hinweis zu KI-Antwortvorschlägen (${meta.bundesland})`;
  }
  banner.classList.remove("hidden");
}

function renderFooter(overrideMeta = null) {
  const footer = document.getElementById("siteFooterInner");
  if (!footer) return;
  const meta = overrideMeta || { ...getActiveStateMeta(), ...(state.loadedQuestionsMeta || {}) };
  const quellen = meta.quellen || {};
  const pageUrl = quellen.seite || meta.quelle || "";
  const files = Array.isArray(quellen.dateien) ? quellen.dateien : [];
  const standParts = [];
  if (meta.stand) standParts.push(meta.stand);
  if (meta.katalog_version) standParts.push(`Version ${meta.katalog_version}`);
  else if (meta.katalog_datum) standParts.push(`Datum ${meta.katalog_datum}`);

  const lines = [];
  if (pageUrl) {
    const label = meta.zustaendige_stelle || pageUrl;
    lines.push(
      `<p><strong>Quelle (${escapeHtml(meta.bundesland)}):</strong> <a href="${escapeHtml(
        pageUrl
      )}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a></p>`
    );
  }
  if (files.length > 0) {
    const links = files
      .map(
        (f) =>
          `<a href="${escapeHtml(f.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(
            f.titel || f.url
          )}</a>`
      )
      .join(" · ");
    lines.push(`<p><strong>Offizielle Dateien:</strong> ${links}</p>`);
  }
  if (standParts.length > 0) {
    lines.push(`<p><strong>Stand / Version:</strong> ${escapeHtml(standParts.join(" · "))}</p>`);
  }
  if (meta.verfuegbar && isAiSolutionsState(meta)) {
    lines.push(
      `<p><strong>Lösungshinweis:</strong> Für ${escapeHtml(
        meta.bundesland
      )} liegen amtlich keine Lösungen vor; Antwortvorschläge und Erklärungen sind KI-generiert (<code>KI-Vorschlag</code>).</p>`
    );
  }
  if (meta.lizenz_hinweis) {
    lines.push(`<p class="small">${escapeHtml(meta.lizenz_hinweis)}</p>`);
  }
  lines.push(
    `<p><strong>Open-Source-Repository:</strong> <a href="${REPO_URL}" target="_blank" rel="noopener noreferrer">github.com/stefanseeger/open-fischerpruefung</a></p>`
  );
  lines.push(
    `<p><a href="#legal-impressum" data-legal-section="legal-impressum">Impressum</a> · <a href="#legal-datenschutz" data-legal-section="legal-datenschutz">Datenschutzerklärung</a> · <a href="#legal-quellen" data-legal-section="legal-quellen">Quellen &amp; rechtliche Hinweise</a></p>`
  );
  footer.innerHTML = lines.join("");
}

function initLegalInformation() {
  const modal = document.getElementById("legalModal");
  const footer = document.getElementById("siteFooterInner");
  const closeButton = document.getElementById("closeLegalModalBtn");
  if (!modal || !footer || !closeButton) return;

  const close = () => modal.classList.add("hidden");
  const openSection = (sectionId) => {
    const section = document.getElementById(sectionId);
    if (!section) return;
    modal.classList.remove("hidden");
    closeButton.focus();
    section.scrollIntoView({ block: "start" });
  };

  footer.addEventListener("click", (event) => {
    const trigger = event.target.closest("[data-legal-section]");
    if (!trigger) return;
    event.preventDefault();
    openSection(trigger.dataset.legalSection);
  });

  closeButton.addEventListener("click", close);
  modal.addEventListener("click", (event) => {
    const navLink = event.target.closest('a[href^="#legal-"]');
    if (navLink) {
      event.preventDefault();
      openSection(navLink.getAttribute("href").slice(1));
      return;
    }
    if (event.target === modal) close();
  });
}

function renderLegalSources() {
  const container = document.getElementById("legalSourcesByState");
  if (!container) return;

  const entries = [...state.states].sort((a, b) =>
    String(a.bundesland || "").localeCompare(String(b.bundesland || ""), "de")
  );
  if (entries.length === 0) {
    container.innerHTML = '<p class="muted small">Keine Quelleninformationen verfügbar.</p>';
    return;
  }

  container.innerHTML = `<ul>${entries
    .map((entry) => {
      const sourceInfo = entry.quellen || {};
      const sourceLinks = new Map();
      const addSource = (url, title) => {
        if (typeof url !== "string" || !/^https?:\/\//i.test(url)) return;
        sourceLinks.set(url, title);
      };
      if (sourceInfo.seite) addSource(sourceInfo.seite, "Offizielle Informationsseite");
      if (entry.quelle) addSource(entry.quelle, "Quelle des Fragenkatalogs");
      if (Array.isArray(sourceInfo.dateien)) {
        sourceInfo.dateien.forEach((file) => {
          if (!file?.url) return;
          addSource(file.url, file.titel || file.url);
        });
      }

      const stand = entry.stand || entry.katalog_datum || entry.katalog_version;
      const details = [];
      if (stand) details.push(`Stand: ${stand}`);
      if (entry.verfuegbar === false) {
        details.push("Fragenkatalog nicht öffentlich verfügbar");
      } else if (entry.loesungen_enthalten) {
        details.push("mit amtlichen Lösungen");
      } else if (entry.ki_loesungen_enthalten) {
        details.push("ohne amtliche Lösungen; KI-Lösungsvorschläge");
      } else if (entry.verfuegbar) {
        details.push("ohne amtliche Lösungen");
      }

      const sources = [...sourceLinks].map(
        ([url, title]) =>
          `<li><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(
            title
          )}</a></li>`
      );
      return `<li><strong>${escapeHtml(entry.bundesland || "Unbekanntes Bundesland")}</strong>${
        details.length > 0
          ? ` <span class="muted">(${escapeHtml(details.join("; "))})</span>`
          : ""
      }${
        sources.length > 0
          ? `<ul>${sources.join("")}</ul>`
          : '<p class="muted small">Keine Quellenlinks hinterlegt.</p>'
      }</li>`;
    })
    .join("")}</ul>`;
}

function updateExamRulesUi() {
  const meta = getActiveStateMeta();
  const rules = getPruefungsordnung(meta);
  const groups = rules.sachgebiete || [];
  const groupCounts = groups.map((g) => g.anzahl);
  const uniformCount =
    groupCounts.length > 0 && groupCounts.every((c) => c === groupCounts[0])
      ? groupCounts[0]
      : null;

  const modeDescExam = document.getElementById("modeDescExam");
  if (modeDescExam) {
    modeDescExam.textContent = `${rules.anzahl_fragen} Fragen in ${rules.zeitlimit_minuten} Min. unter Echtbedingungen – Bewertung erst nach Abgabe.`;
  }

  const modeDescLearn = document.getElementById("modeDescLearn");
  if (modeDescLearn) {
    modeDescLearn.textContent = meta.lernen_verfuegbar
      ? `KI-generiertes Kompaktwissen zu allen ${meta.anzahl_fragen || ""} Fragen thematisch nachlesen – ohne Zeitdruck.`.replace(/\s+/g, " ")
      : `Kompaktwissen für ${meta.bundesland} noch nicht verfügbar – nutze Üben & Probeklausur.`;
  }
  document.getElementById("modeAiBadgeLearn")?.classList.toggle("hidden", !meta.lernen_verfuegbar);

  const badgeEl = document.getElementById("examStartBadge");
  if (badgeEl) {
    badgeEl.textContent = `Schritt 3 · Offizielle Prüfungsordnung ${meta.bundesland} (${rules.rechtsgrundlage})`;
  }

  const descEl = document.getElementById("examStartDesc");
  if (descEl) {
    descEl.textContent = `Simuliere die staatliche Fischerprüfung in ${meta.bundesland} mit ${rules.zeitlimit_minuten} Minuten Zeitlimit. Anders als beim Üben gibt es während der Klausur kein Sofort-Feedback – die offizielle Auswertung erfolgt erst nach Abgabe.`;
  }

  const qVal = document.getElementById("ruleQuestionsVal");
  const qLabel = document.getElementById("ruleQuestionsLabel");
  if (qVal) qVal.textContent = `${rules.anzahl_fragen} Fragen`;
  if (qLabel) {
    const poolCount = state.questions.length || meta.anzahl_fragen || rules.anzahl_fragen;
    const dist = uniformCount
      ? `${groups.length} Sachgebiete × ${uniformCount} Fragen`
      : `${groups.length} Sachgebiete`;
    qLabel.textContent = `${dist} (Zufallsauswahl aus ${poolCount} Fragen)`;
  }

  const tVal = document.getElementById("ruleTimeVal");
  const tLabel = document.getElementById("ruleTimeLabel");
  if (tVal) tVal.textContent = `${rules.zeitlimit_minuten} Min.`;
  if (tLabel) tLabel.textContent = "Offizielles Zeitlimit mit automatischer Abgabe";

  const minTotalVal = document.getElementById("ruleMinTotalVal");
  const minTotalLabel = document.getElementById("ruleMinTotalLabel");
  if (minTotalVal) minTotalVal.textContent = `≥ ${rules.mindestpunktzahl_gesamt} / ${rules.anzahl_fragen}`;
  if (minTotalLabel) {
    minTotalLabel.textContent = `Mindestens ${rules.mindestpunktzahl_gesamt} richtige Antworten insgesamt`;
  }

  const minCatVal = document.getElementById("ruleMinCatVal");
  const minCatLabel = document.getElementById("ruleMinCatLabel");
  if (rules.mindestpunktzahl_pro_sachgebiet > 0) {
    if (minCatVal) {
      minCatVal.textContent = uniformCount
        ? `≥ ${rules.mindestpunktzahl_pro_sachgebiet} / ${uniformCount}`
        : `≥ ${rules.mindestpunktzahl_pro_sachgebiet}`;
    }
    if (minCatLabel) {
      minCatLabel.textContent = `Mindestens ${rules.mindestpunktzahl_pro_sachgebiet} Richtige in jedem der ${groups.length} Sachgebiete`;
    }
  } else {
    if (minCatVal) minCatVal.textContent = "Keine Grenze";
    if (minCatLabel) {
      minCatLabel.textContent = `Keine Mindestgrenze pro Sachgebiet (${groups.length} Sachgebiete)`;
    }
  }

  const praxisEl = document.getElementById("examPraxisNote");
  if (praxisEl) {
    if (rules.praxispruefung) {
      praxisEl.innerHTML = `<strong>Hinweis zur praktischen Prüfung (${escapeHtml(
        meta.bundesland
      )}):</strong> ${escapeHtml(rules.praxispruefung)}`;
      praxisEl.classList.remove("hidden");
    } else {
      praxisEl.classList.add("hidden");
      praxisEl.innerHTML = "";
    }
  }

  if (!state.exam.active) {
    const timerEl = document.getElementById("examTimer");
    if (timerEl) timerEl.textContent = formatTime(rules.zeitlimit_minuten * 60);
  }
}

function renderLearnUnavailableCard(meta = getActiveStateMeta()) {
  const card = document.getElementById("learnUnavailableCard");
  const layout = document.getElementById("learnLayout");
  if (!card || !layout) return;
  layout.classList.add("hidden");
  card.classList.remove("hidden");
  card.innerHTML = `
    <div>
      <span class="badge badge-info">Kompaktwissen in Vorbereitung</span>
      <h2 style="margin:10px 0 6px;">Lernen-Bereich für ${escapeHtml(meta.bundesland)} noch nicht verfügbar</h2>
      <p class="muted">
        Für ${escapeHtml(meta.bundesland)} liegt noch kein thematisch aufbereitetes Kompaktwissen vor.
        Du kannst jedoch alle ${meta.anzahl_fragen || ""} offiziellen Fragen direkt im Modus <strong>Üben</strong> oder in der <strong>Probeklausur</strong> trainieren.
      </p>
    </div>
    <div class="unavailable-switch-grid">
      <button type="button" class="btn btn-primary" id="learnGoPracticeBtn">Zu „Üben“ wechseln</button>
      <button type="button" class="btn btn-secondary" id="learnGoExamBtn">Zur Probeklausur</button>
    </div>
  `;
  card.querySelector("#learnGoPracticeBtn")?.addEventListener("click", () => switchView("practice"));
  card.querySelector("#learnGoExamBtn")?.addEventListener("click", () => switchView("exam"));
}

function showLearnLayout() {
  document.getElementById("learnUnavailableCard")?.classList.add("hidden");
  document.getElementById("learnLayout")?.classList.remove("hidden");
}

function getStateDataUrl(slug, filename) {
  return new URL(`./data/${encodeURIComponent(slug)}/${filename}`, document.baseURI).href;
}

async function refreshCachedBundeslaender() {
  if (!("caches" in window)) {
    state.cachedBundeslaender = new Set();
    return;
  }

  try {
    const cache = await caches.open(STATE_DATA_CACHE_NAME);
    const cached = await Promise.all(
      state.states
        .filter((entry) => entry.verfuegbar)
        .map(async (entry) => {
          const [questions, learn] = await Promise.all([
            cache.match(getStateDataUrl(entry.slug, "fragen.json")),
            cache.match(getStateDataUrl(entry.slug, "lernen.json")),
          ]);
          return questions && learn ? entry.slug : null;
        })
    );
    state.cachedBundeslaender = new Set(cached.filter(Boolean));
  } catch (error) {
    state.pwaError = "Der Offline-Cache kann nicht gelesen werden.";
    console.error("Could not inspect cached state data.", error);
  }
}

async function ensureStateDataCached(slug = state.bundesland, { refreshLoaded = false } = {}) {
  if (!state.stateMap.has(slug)) return;
  if (!navigator.onLine || !("caches" in window)) {
    await refreshCachedBundeslaender();
    return;
  }

  try {
    const cache = await caches.open(STATE_DATA_CACHE_NAME);
    await Promise.all(
      ["fragen.json", "lernen.json"].map(async (filename) => {
        const url = getStateDataUrl(slug, filename);
        const isLoadedForCurrentState =
          slug === state.bundesland &&
          (filename === "fragen.json" ? state.loaded.questions : state.loaded.learn);
        if ((await cache.match(url)) && isLoadedForCurrentState && !refreshLoaded) return;

        const response = await fetch(url, { cache: "no-cache" });
        if (!response.ok) {
          throw new Error(`${filename} konnte nicht geladen werden (HTTP ${response.status}).`);
        }
        await cache.put(url, response.clone());
      })
    );
    state.cacheErrors.delete(slug);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unbekannter Fehler.";
    state.cacheErrors.set(slug, message);
    console.error(`Could not cache data for Bundesland "${slug}".`, error);
  }

  await refreshCachedBundeslaender();
  if (!document.getElementById("statePickerModal")?.classList.contains("hidden")) {
    renderStatePickerModal();
  }
}

async function registerPwaServiceWorker() {
  if (!("serviceWorker" in navigator)) {
    state.pwaError = "Dieser Browser unterstützt keine Offline-Speicherung.";
    return;
  }

  try {
    if (!navigator.onLine) {
      const registration = await navigator.serviceWorker.getRegistration();
      if (registration?.active) {
        await navigator.serviceWorker.ready;
        return;
      }
      state.pwaError = "Offline-Speicherung ist erst nach dem ersten Online-Aufruf verfügbar.";
      return;
    }

    await navigator.serviceWorker.register("./service-worker.js");
    await navigator.serviceWorker.ready;
    state.pwaError = "";
  } catch (error) {
    state.pwaError = "Die Offline-Speicherung konnte nicht aktiviert werden.";
    console.error("Could not register the service worker.", error);
  }
}

function renderStatePickerModal() {
  const container = document.getElementById("statePickerGroups");
  if (!container) return;

  const isOffline = !navigator.onLine;
  const notice = document.getElementById("statePickerOfflineNotice");
  const cacheError = state.cacheErrors.get(state.bundesland);
  if (notice) {
    notice.textContent = state.pwaError
      ? state.pwaError
      : cacheError
        ? `Offline-Speicherung für ${getActiveStateMeta().bundesland} fehlgeschlagen: ${cacheError}`
        : isOffline
          ? "Offline: Nur Bundesländer mit lokal gespeicherten Fragen und Lerninhalten sind auswählbar. Andere sind ausgegraut."
          : "Fragen und Lerninhalte des gewählten Bundeslands werden automatisch für die Offline-Nutzung gespeichert.";
  }

  const amtlich = [];
  const ki = [];
  const unavailable = [];
  state.states.forEach((s) => {
    if (!s.verfuegbar) {
      unavailable.push(s);
    } else if (getStateSolutionsStatus(s) === "amtlich") {
      amtlich.push(s);
    } else {
      ki.push(s);
    }
  });

  const renderGroup = (title, badgeHtml, items) => {
    if (items.length === 0) return "";
    const cards = items
      .map((s) => {
        const isActive = s.slug === state.bundesland;
        const isCached = state.cachedBundeslaender.has(s.slug);
        const isDisabledOffline = isOffline && !isCached;
        const status = getStateSolutionsStatus(s);
        let metaBadges = "";
        if (!s.verfuegbar) {
          metaBadges =
            s.status === "urheberrechtlich_geschuetzt"
              ? `<span class="badge badge-warning state-picker-mini-badge">Urheberrechtlich geschützt</span>`
              : `<span class="badge badge-muted state-picker-mini-badge">Nicht verfügbar</span>`;
        } else {
          metaBadges = `<span>${s.anzahl_fragen} Fragen</span>`;
          if (status === "ki_geschaetzt") {
            metaBadges += `<span class="badge badge-warning state-picker-mini-badge">KI-Lösungen</span>`;
          }
          if (s.lernen_verfuegbar) {
            metaBadges += `<span class="badge badge-accent state-picker-mini-badge">Lernen</span>`;
          }
        }
        if (isOffline) {
          metaBadges += `<span class="badge ${isCached ? "badge-success" : "badge-muted"} state-picker-mini-badge">${
            isCached ? "Offline bereit" : "Offline nicht verfügbar"
          }</span>`;
        }
        return `
          <button
            type="button"
            class="state-picker-item ${isActive ? "active" : ""} ${!s.verfuegbar ? "unavailable" : ""} ${
              isDisabledOffline ? "offline-uncached" : ""
            }"
            data-picker-slug="${escapeHtml(s.slug)}"
            ${isDisabledOffline ? "disabled aria-disabled=\"true\" title=\"Für die Offline-Nutzung nicht gespeichert\"" : ""}
          >
            <span class="state-code-pill">${escapeHtml(getStateCode(s.slug))}</span>
            <span class="state-picker-item-info">
              <span class="state-picker-item-name">${escapeHtml(s.bundesland)}</span>
              <span class="state-picker-item-meta">${metaBadges}</span>
            </span>
          </button>
        `;
      })
      .join("");

    return `
      <div class="state-picker-group">
        <h3 class="state-picker-group-title">${escapeHtml(title)} ${badgeHtml}</h3>
        <div class="state-picker-grid">${cards}</div>
      </div>
    `;
  };

  container.innerHTML = [
    renderGroup(
      `Amtliche Lösungen (${amtlich.length})`,
      `<span class="badge badge-success state-picker-mini-badge">Offiziell</span>`,
      amtlich
    ),
    renderGroup(
      `KI-Antwortvorschläge (${ki.length})`,
      `<span class="badge badge-warning state-picker-mini-badge">KI-Lösungen</span>`,
      ki
    ),
    renderGroup(
      `Nicht verfügbar (${unavailable.length})`,
      `<span class="badge badge-muted state-picker-mini-badge">Urheberrecht / Kein Download</span>`,
      unavailable
    ),
  ].join("");

  container.querySelectorAll("[data-picker-slug]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const slug = btn.dataset.pickerSlug;
      closeStatePickerModal();
      selectBundesland(slug);
    });
  });
}

function openStatePickerModal() {
  renderStatePickerModal();
  const modal = document.getElementById("statePickerModal");
  modal?.classList.remove("hidden");
  document.getElementById("statePickerBtn")?.setAttribute("aria-expanded", "true");
  refreshCachedBundeslaender().then(renderStatePickerModal);
}

function closeStatePickerModal() {
  document.getElementById("statePickerModal")?.classList.add("hidden");
  document.getElementById("statePickerBtn")?.setAttribute("aria-expanded", "false");
}

function initStatePicker() {
  document.getElementById("statePickerBtn")?.addEventListener("click", openStatePickerModal);
  document.getElementById("closeStatePickerModalBtn")?.addEventListener("click", closeStatePickerModal);
  document.getElementById("statePickerModal")?.addEventListener("click", (e) => {
    if (e.target.id === "statePickerModal") closeStatePickerModal();
  });
  window.addEventListener("offline", async () => {
    await refreshCachedBundeslaender();
    if (!document.getElementById("statePickerModal")?.classList.contains("hidden")) {
      renderStatePickerModal();
    }
  });
  window.addEventListener("online", async () => {
    await registerPwaServiceWorker();
    await ensureStateDataCached(state.bundesland, { refreshLoaded: true });
    if (!document.getElementById("statePickerModal")?.classList.contains("hidden")) {
      renderStatePickerModal();
    }
  });
}

async function selectBundesland(newSlug, { updateHistory = true, targetView = null } = {}) {
  if (!state.stateMap.has(newSlug)) return;
  if (
    state.exam.active &&
    newSlug !== state.bundesland &&
    !confirm("Eine Probeklausur läuft gerade. Trotzdem das Bundesland wechseln?")
  ) {
    return;
  }

  if (newSlug !== state.bundesland) {
    resetStateWorkspace(newSlug);
  }

  const meta = getActiveStateMeta(newSlug);
  if (!meta.verfuegbar) {
    await renderUnavailableStateView(meta);
    ensureStateDataCached(newSlug);
    if (updateHistory) pushRoute(`#/${newSlug}`);
    return;
  }

  showAvailableWorkspace();
  const viewToOpen = targetView && VALID_VIEWS.has(targetView) ? targetView : state.activeView;
  await switchView(viewToOpen, { force: true, scroll: true, updateHistory });
  ensureStateDataCached(newSlug);
}

/* ---------------- Progress & Learn Sync Helpers ---------------- */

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
  if (state.questions.length > 0) {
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
  const learnCat = state.learn.categories.find((c) => c.kategorie === kategorie);
  const uids = new Set();
  if (learnCat) {
    learnCat.topics.forEach((topic) => {
      topic.facts.forEach((f) => f.q.forEach((num) => uids.add(`${kategorie}::${num}`)));
    });
  }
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

function getProgressCountsFallback() {
  const meta = getActiveStateMeta();
  if (state.questions.length > 0) {
    const totalQuestions = state.questions.length;
    let correctCount = 0;
    let wrongCount = 0;
    state.questions.forEach((q) => {
      const st = state.progress.questionStatus[questionUid(q)];
      if (st === "correct") correctCount += 1;
      else if (st === "wrong") wrongCount += 1;
    });
    return { totalQuestions, correctCount, wrongCount };
  }
  const statuses = Object.values(state.progress.questionStatus || {});
  return {
    totalQuestions: meta.anzahl_fragen || 0,
    correctCount: statuses.filter((v) => v === "correct").length,
    wrongCount: statuses.filter((v) => v === "wrong").length,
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
  const { totalQuestions, correctCount: totalCorrect } = getProgressCountsFallback();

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
  const meta = getActiveStateMeta();
  if (!meta.verfuegbar) {
    guide.classList.add("hidden");
    return;
  }
  const randomScreen = document.getElementById("randomPracticeScreen");
  const randomActive = Boolean(randomScreen && !randomScreen.classList.contains("hidden"));
  const hideGuide =
    (state.activeView === "exam" && state.exam.active) ||
    (state.activeView === "practice" && randomActive);
  guide.classList.toggle("hidden", hideGuide);
}

function updateModeGuideMeta() {
  const meta = getActiveStateMeta();
  const totalTopics = state.learn.categories.reduce((acc, c) => acc + c.topics.length, 0);
  const doneTopics = state.learn.categories.reduce(
    (acc, c) => acc + c.topics.filter((t) => state.learn.doneTopics.has(t.id)).length,
    0
  );
  const metaLearn = document.getElementById("modeMetaLearn");
  if (metaLearn) {
    if (!meta.lernen_verfuegbar) {
      metaLearn.textContent = "Noch nicht verfügbar";
    } else {
      metaLearn.textContent =
        totalTopics > 0 ? `${doneTopics} / ${totalTopics} Themen gelernt` : "Kompaktwissen";
    }
  }

  const { totalQuestions, correctCount, wrongCount } = getProgressCountsFallback();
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
    renderCatalogResults(false);
  }
}

function updateCatalogStat() {
  const el = document.getElementById("catalogStat");
  if (!el) return;
  const meta = getActiveStateMeta();
  if (!meta.verfuegbar) {
    el.textContent = "Katalog nicht verfügbar";
    return;
  }
  if (state.loaded.questions && state.questions.length > 0) {
    const correct = state.questions.filter(
      (q) => state.progress.questionStatus[questionUid(q)] === "correct"
    ).length;
    const wrong = state.questions.filter(
      (q) => state.progress.questionStatus[questionUid(q)] === "wrong"
    ).length;
    const open = state.questions.length - correct - wrong;
    el.textContent = `Richtig: ${correct} · Falsch: ${wrong} · Offen: ${open}`;
    return;
  }
  const { totalQuestions, correctCount, wrongCount } = getProgressCountsFallback();
  if (correctCount > 0 || wrongCount > 0) {
    const open = Math.max(0, totalQuestions - correctCount - wrongCount);
    el.textContent = `Richtig: ${correctCount} · Falsch: ${wrongCount} · Offen: ${open}`;
  } else {
    el.textContent = `Fragenkatalog: ${meta.anzahl_fragen} Fragen`;
  }
}

function optionNum(key) {
  return { a: "1", b: "2", c: "3", d: "4" }[key] || key;
}

function questionUid(q) {
  return `${q.kategorie}::${String(q.nummer)}`;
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
  if (reviewSelect) reviewSelect.innerHTML = '<option value="all">Alle Sachgebiete</option>';
  if (catalogSelect) catalogSelect.innerHTML = '<option value="all">Alle Sachgebiete</option>';

  state.categories.forEach((cat) => {
    if (reviewSelect) {
      const opt = document.createElement("option");
      opt.value = cat;
      opt.textContent = cat;
      reviewSelect.appendChild(opt);
    }
    if (catalogSelect) {
      const opt2 = document.createElement("option");
      opt2.value = cat;
      opt2.textContent = cat;
      catalogSelect.appendChild(opt2);
    }
  });
}

/* ---------------- Exam Mode ---------------- */

function renderExamHistory() {
  const box = document.getElementById("examHistoryBox");
  const list = document.getElementById("examHistoryList");
  if (!box || !list) return;
  const history = state.progress.examHistory || [];
  updateModeGuideMeta();
  if (!history.length) {
    box.classList.add("hidden");
    return;
  }
  const rules = getPruefungsordnung();
  box.classList.remove("hidden");
  list.innerHTML = "";
  history.forEach((h, idx) => {
    const totalQs = h.totalQuestions || (Array.isArray(h.items) && h.items.length) || rules.anzahl_fragen;
    const row = document.createElement("div");
    row.className = "history-item";
    row.innerHTML = `
      <span>${escapeHtml(h.date)} · Dauer: ${formatTime(h.elapsedSeconds)}</span>
      <span><strong>${h.totalCorrect} / ${totalQs}</strong></span>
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

function buildExamGroupsFromItems(items, rules = getPruefungsordnung()) {
  const groups = [];
  let current = null;
  items.forEach((q, idx) => {
    const titel = q.examCat || findGroupTitleForKategorie(q.kategorie, rules);
    if (!current || current.titel !== titel) {
      current = { titel, start: idx, count: 1 };
      groups.push(current);
    } else {
      current.count += 1;
    }
  });
  return groups;
}

function openSavedExam(historyIdx, { updateHistory = true } = {}) {
  const entry = state.progress.examHistory[historyIdx];
  if (!entry || !Array.isArray(entry.items)) return;

  const rules = getPruefungsordnung();
  const qByUid = new Map(state.questions.map((q) => [questionUid(q), q]));
  const items = [];
  const answers = {};
  entry.items.forEach((saved) => {
    const fullQ = qByUid.get(`${saved.k}::${String(saved.n)}`);
    if (fullQ) {
      const itemIdx = items.length;
      items.push({
        ...fullQ,
        examCat: saved.ec || findGroupTitleForKategorie(fullQ.kategorie, rules),
      });
      if (saved.u) answers[itemIdx] = saved.u;
    }
  });

  state.exam.items = items;
  state.exam.groups = buildExamGroupsFromItems(items, rules);
  state.exam.rules = rules;
  state.exam.answers = answers;
  state.exam.activeHistoryIdx = historyIdx;
  state.exam.reviewFilter = "all";
  state.exam.reviewCat = "all";
  state.exam.results = {
    totalCorrect: entry.totalCorrect,
    totalQuestions: entry.totalQuestions || items.length || rules.anzahl_fragen,
    minTotal: entry.minTotal ?? rules.mindestpunktzahl_gesamt,
    minPerGroup: entry.minPerGroup ?? rules.mindestpunktzahl_pro_sachgebiet,
    durationSeconds: entry.durationSeconds ?? rules.zeitlimit_minuten * 60,
    groupOrder:
      Array.isArray(entry.groupOrder) && entry.groupOrder.length > 0
        ? entry.groupOrder
        : Object.keys(entry.perCategory || {}),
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
    pushRoute(`#/${state.bundesland}/${VIEW_TO_SLUG.exam}/auswertung/${historyIdx}`);
  }
}

function startExam() {
  if (!state.loaded.questions || state.questions.length === 0) return;

  const rules = getPruefungsordnung();
  const items = [];
  const groups = [];

  (rules.sachgebiete || []).forEach((group) => {
    const catSet = new Set(group.kategorien || []);
    const allCat = state.questions.filter(
      (q) => catSet.has(q.kategorie) && Boolean(q.richtige_antwort) && !isBildfrageOhneAbbildung(q)
    );
    const textOnly = allCat.filter((q) => !q.enthaelt_bild);
    const catPool = textOnly.length >= group.anzahl ? textOnly : allCat;
    const picked = shuffle(catPool)
      .slice(0, group.anzahl)
      .map((q) => ({ ...q, examCat: group.titel }));
    groups.push({ titel: group.titel, start: items.length, count: picked.length });
    items.push(...picked);
  });

  if (items.length === 0) return;

  if (state.exam.timerId) clearInterval(state.exam.timerId);

  const durationSeconds = (rules.zeitlimit_minuten || 120) * 60;
  const initialAnswers = {};
  items.forEach((q, idx) => {
    if (isOriginalImageQuestion(q) && q.richtige_antwort) {
      initialAnswers[idx] = q.richtige_antwort;
    }
  });

  state.exam = {
    active: true,
    items,
    groups,
    rules,
    answers: initialAnswers,
    flagged: new Set(),
    currentIdx: 0,
    remainingSeconds: durationSeconds,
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
  pushRoute(`#/${state.bundesland}/${VIEW_TO_SLUG.exam}/aktiv`);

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
  if (!el) return;
  el.textContent = formatTime(Math.max(0, state.exam.remainingSeconds));
  el.classList.toggle("urgent", state.exam.remainingSeconds <= 600);
}

function renderExamQuestion() {
  const { items, currentIdx, answers, flagged } = state.exam;
  const q = items[currentIdx];
  if (!q) return;
  const answeredCount = Object.keys(answers).length;

  document.getElementById("examQuestionCounter").textContent = `Frage ${currentIdx + 1} / ${items.length}`;
  document.getElementById("examAnsweredCounter").textContent = `${answeredCount} / ${items.length} beantwortet`;
  document.getElementById("examCurrentCategory").textContent =
    q.examCat && q.examCat !== q.kategorie ? `${q.examCat} · ${q.kategorie}` : q.kategorie;
  document.getElementById("examCatalogNumber").textContent = `Katalog-Nr. ${q.nummer}`;
  document.getElementById("examQuestionText").textContent = q.frage;

  const isImg = isOriginalImageQuestion(q);
  const bildBadge = document.getElementById("examBildfrageBadge");
  if (bildBadge) {
    bildBadge.classList.toggle("hidden", !isImg);
  }
  const examImgNotice = document.getElementById("examImageNotice");
  if (examImgNotice) {
    examImgNotice.innerHTML = isImg ? renderImageCopyrightNoticeHtml(q) : "";
    examImgNotice.classList.toggle("hidden", !isImg);
  }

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
    if (isImg) btn.disabled = true;
    btn.innerHTML = `<span class="option-key">${escapeHtml(optionNum(key))}</span><span>${escapeHtml(text)}</span>`;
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
          if (
            confirm(
              `Alle ${state.exam.items.length} Fragen sind beantwortet! Möchtest du die Klausur jetzt abgeben?`
            )
          ) {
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
  if (!grid) return;
  grid.innerHTML = "";

  const groups =
    state.exam.groups && state.exam.groups.length > 0
      ? state.exam.groups
      : buildExamGroupsFromItems(state.exam.items);

  groups.forEach((group) => {
    const wrapper = document.createElement("div");
    const label = document.createElement("div");
    label.className = "nav-cat-label";
    label.textContent = group.titel;
    wrapper.appendChild(label);

    const cells = document.createElement("div");
    cells.className = "nav-cat-cells";

    for (let i = group.start; i < group.start + group.count; i++) {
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
    if (
      unanswered > 0 &&
      !confirm(`Es sind noch ${unanswered} Fragen unbeantwortet. Klausur jetzt abgeben?`)
    ) {
      return;
    }
  }

  clearInterval(state.exam.timerId);
  state.exam.timerId = null;
  state.exam.active = false;

  const rules = state.exam.rules || getPruefungsordnung();
  const durationSeconds = (rules.zeitlimit_minuten || 120) * 60;
  const elapsedSeconds = durationSeconds - Math.max(0, state.exam.remainingSeconds);
  const totalQuestions = state.exam.items.length;
  const minTotal = rules.mindestpunktzahl_gesamt ?? 45;
  const minPerGroup = rules.mindestpunktzahl_pro_sachgebiet ?? 0;

  const groupOrder = (rules.sachgebiete || []).map((g) => g.titel);
  const perCategory = {};
  (rules.sachgebiete || []).forEach((g) => {
    perCategory[g.titel] = { correct: 0, total: 0 };
  });

  state.exam.items.forEach((q) => {
    const groupTitle = q.examCat || findGroupTitleForKategorie(q.kategorie, rules);
    if (!perCategory[groupTitle]) {
      perCategory[groupTitle] = { correct: 0, total: 0 };
      groupOrder.push(groupTitle);
    }
    perCategory[groupTitle].total += 1;
  });

  let totalCorrect = 0;
  state.exam.items.forEach((q, idx) => {
    const userAns = state.exam.answers[idx];
    const uid = questionUid(q);
    const groupTitle = q.examCat || findGroupTitleForKategorie(q.kategorie, rules);
    if (userAns === q.richtige_antwort) {
      totalCorrect += 1;
      perCategory[groupTitle].correct += 1;
      state.progress.questionStatus[uid] = "correct";
    } else if (userAns !== undefined) {
      state.progress.questionStatus[uid] = "wrong";
    }
  });

  const failedCategories =
    minPerGroup > 0
      ? groupOrder.filter((titel) => perCategory[titel].correct < minPerGroup)
      : [];
  const passed = totalCorrect >= minTotal && failedCategories.length === 0;

  state.exam.results = {
    totalCorrect,
    totalQuestions,
    minTotal,
    minPerGroup,
    durationSeconds,
    groupOrder,
    perCategory,
    failedCategories,
    passed,
    elapsedSeconds,
    autoSubmitted,
  };

  state.progress.examHistory.unshift({
    date: new Date().toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" }),
    totalCorrect,
    totalQuestions,
    minTotal,
    minPerGroup,
    durationSeconds,
    groupOrder,
    passed,
    elapsedSeconds,
    autoSubmitted,
    perCategory,
    failedCategories,
    items: state.exam.items.map((q, idx) => ({
      k: q.kategorie,
      n: q.nummer,
      ec: q.examCat || null,
      u: state.exam.answers[idx] ?? null,
    })),
  });
  state.exam.activeHistoryIdx = 0;
  saveProgress();
  renderExamHistory();
  renderExamResults();
  updateModeGuideVisibility();
  pushRoute(`#/${state.bundesland}/${VIEW_TO_SLUG.exam}/auswertung/0`, true);
}

function renderExamResults() {
  document.getElementById("examActiveScreen").classList.add("hidden");
  document.getElementById("examResultsScreen").classList.remove("hidden");

  const results = state.exam.results;
  const rules = state.exam.rules || getPruefungsordnung();
  const {
    totalCorrect,
    perCategory,
    failedCategories = [],
    passed,
    elapsedSeconds,
    autoSubmitted,
  } = results;
  const totalQuestions = results.totalQuestions || state.exam.items.length || rules.anzahl_fragen || 60;
  const minTotal = results.minTotal ?? rules.mindestpunktzahl_gesamt ?? 45;
  const minPerGroup = results.minPerGroup ?? rules.mindestpunktzahl_pro_sachgebiet ?? 0;
  const durationSeconds = results.durationSeconds ?? (rules.zeitlimit_minuten || 120) * 60;
  const groupKeys =
    Array.isArray(results.groupOrder) && results.groupOrder.length > 0
      ? results.groupOrder.filter((k) => perCategory[k])
      : Object.keys(perCategory || {});

  const pct = totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : 0;

  let reason = "";
  if (passed) {
    if (minPerGroup > 0) {
      reason = `Glückwunsch! Du hast ${totalCorrect} von ${totalQuestions} Fragen richtig (mind. ${minTotal} erforderlich) und in allen ${groupKeys.length} Sachgebieten mindestens ${minPerGroup} Punkte erreicht.`;
    } else {
      reason = `Glückwunsch! Du hast ${totalCorrect} von ${totalQuestions} Fragen richtig (mind. ${minTotal} erforderlich; keine Mindestgrenze pro Sachgebiet).`;
    }
  } else {
    const reasons = [];
    if (totalCorrect < minTotal) {
      reasons.push(`Gesamtpunktzahl ${totalCorrect}/${totalQuestions} (mind. ${minTotal} erforderlich)`);
    }
    if (failedCategories.length > 0) {
      reasons.push(`unter ${minPerGroup} in: ${failedCategories.join(", ")}`);
    }
    reason = `Nicht bestanden (${reasons.join(" · ")}).`;
  }

  const usedAiAnswers =
    state.exam.items.some((q) => isAiQuestion(q)) || isAiSolutionsState();

  const banner = document.getElementById("resultBanner");
  banner.className = `card result-banner ${passed ? "pass" : "fail"}`;
  banner.innerHTML = `
    <span class="badge ${passed ? "badge-success" : "badge-danger"}">
      ${passed ? "PRÜFUNG BESTANDEN" : "NICHT BESTANDEN"}
    </span>
    <h1>${totalCorrect} / ${totalQuestions} Fragen richtig (${pct} %)</h1>
    <p>${escapeHtml(reason)}</p>
    <p class="muted small">
      Benötigte Zeit: ${formatTime(elapsedSeconds)} von ${formatTime(durationSeconds)}
      ${autoSubmitted ? " · (Zeit abgelaufen – automatisch abgegeben)" : ""}
    </p>
    ${
      usedAiAnswers
        ? `<p class="small" style="margin-top:8px;"><span class="badge badge-warning">KI-Vorschlag</span> Hinweis: Diese Auswertung basiert auf KI-geschätzten Lösungsvorschlägen (kein amtlicher Lösungsschlüssel vorhanden).</p>`
        : ""
    }
  `;

  const catHeading = document.getElementById("examCategoryResultsHeading");
  if (catHeading) {
    catHeading.textContent =
      minPerGroup > 0
        ? `Auswertung nach Sachgebieten (mind. ${minPerGroup} je Sachgebiet erforderlich)`
        : "Auswertung nach Sachgebieten (Keine Mindestgrenze pro Sachgebiet)";
  }

  const reviewHeading = document.getElementById("examReviewHeading");
  if (reviewHeading) {
    reviewHeading.textContent = `Detailauswertung aller ${state.exam.items.length} Fragen`;
  }
  const allBtn = document.getElementById("reviewFilterAllBtn");
  if (allBtn) {
    allBtn.textContent = `Alle (${state.exam.items.length})`;
  }

  const catGrid = document.getElementById("categoryResultsGrid");
  catGrid.innerHTML = groupKeys
    .map((cat) => {
      const { correct, total } = perCategory[cat];
      const catPass = minPerGroup > 0 ? correct >= minPerGroup : true;
      const catPct = total > 0 ? Math.round((correct / total) * 100) : 0;
      const badgeHtml =
        minPerGroup > 0
          ? `<span class="badge ${catPass ? "badge-success" : "badge-danger"}">${
              catPass ? "Bestanden" : `Unter ${minPerGroup}`
            }</span>`
          : `<span class="badge badge-info">Ohne Mindestgrenze</span>`;
      const subText =
        minPerGroup > 0
          ? `${correct} von ${total} richtig (mind. ${minPerGroup} erforderlich)`
          : `${correct} von ${total} richtig (keine Mindestgrenze pro Sachgebiet)`;
      return `
        <div class="cat-result-card ${catPass ? "pass" : "fail"}">
          <div class="review-item-head">
            <strong>${escapeHtml(cat)}</strong>
            ${badgeHtml}
          </div>
          <div class="progress-track">
            <div class="progress-fill ${catPass ? "" : "fail"}" style="width: ${catPct}%"></div>
          </div>
          <div class="muted small">${escapeHtml(subText)}</div>
        </div>
      `;
    })
    .join("");

  document.querySelectorAll("[data-review-filter]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.reviewFilter === state.exam.reviewFilter);
  });
  const reviewSelect = document.getElementById("reviewCategoryFilter");
  if (reviewSelect) reviewSelect.value = state.exam.reviewCat;

  renderExamReviewList();
}

function renderExamReviewList() {
  const list = document.getElementById("examReviewList");
  if (!list) return;
  const { items, answers, reviewFilter, reviewCat } = state.exam;

  const filtered = items
    .map((q, idx) => ({ q, idx, userAns: answers[idx] }))
    .filter(({ q, userAns }) => {
      if (reviewCat !== "all" && q.kategorie !== reviewCat && q.examCat !== reviewCat) return false;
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
      const userText = userAns
        ? `${optionNum(userAns)}) ${q.antwortmoeglichkeiten[userAns] ?? ""}`
        : "Keine Antwort";
      const rightText = `${optionNum(q.richtige_antwort)}) ${q.richtige_antwort_text ?? ""}`;
      const extraBadges = renderQuestionBadgesHtml(q);
      return `
        <div class="review-item ${isOk ? "ok" : "err"}">
          <div class="review-item-head">
            <div class="review-item-badges">
              <span class="badge badge-info">Frage ${idx + 1} · ${escapeHtml(q.kategorie)}</span>
              ${extraBadges}
            </div>
            <span class="badge ${isOk ? "badge-success" : "badge-danger"}">
              ${isOk ? "Richtig" : "Falsch"}
            </span>
          </div>
          <div><strong>${escapeHtml(q.nummer)}. ${escapeHtml(q.frage)}</strong></div>
          <div class="review-answers">
            <div>Deine Antwort: <span class="${isOk ? "" : "muted"}">${escapeHtml(userText)}</span></div>
            ${!isOk ? `<div>Richtige Antwort: <strong>${escapeHtml(rightText)}</strong></div>` : ""}
            ${
              !isOk && q.erklaerung
                ? `<div class="explanation-text"><strong>Erklärung:</strong> ${escapeHtml(q.erklaerung)}</div>`
                : ""
            }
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
    pushRoute(`#/${state.bundesland}/${VIEW_TO_SLUG.exam}`);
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

    for (let offset = 1; offset < total; offset++) {
      const idx = (cur + offset) % total;
      if (state.exam.answers[idx] === undefined) {
        state.exam.currentIdx = idx;
        renderExamQuestion();
        renderExamNavigator();
        return;
      }
    }

    for (let offset = 1; offset < total; offset++) {
      const idx = (cur + offset) % total;
      if (state.exam.flagged.has(idx)) {
        state.exam.currentIdx = idx;
        renderExamQuestion();
        renderExamNavigator();
        return;
      }
    }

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

/* ---------------- Searchable Question Catalog ---------------- */
let catalogMatches = [];
const catalogAnswers = new Map();
let catalogImageObserver = null;

function renderCatalogResults(resetScroll = true) {
  const queryEl = document.getElementById("catalogSearchInput");
  const catEl = document.getElementById("catalogCategoryFilter");
  const statusEl = document.getElementById("catalogStatusFilter");
  const listEl = document.getElementById("catalogResultsList");
  const countEl = document.getElementById("catalogMatchCount");
  if (!queryEl || !catEl || !statusEl || !listEl || !countEl) return;

  const query = queryEl.value.trim().toLowerCase();
  const cat = catEl.value;
  const statusFilter = statusEl.value;
  catalogImageObserver?.disconnect();

  catalogMatches = state.questions.filter((q) => {
    if (cat !== "all" && q.kategorie !== cat) return false;
    const status = state.progress.questionStatus[questionUid(q)] || "unanswered";
    if (statusFilter !== "all" && status !== statusFilter) return false;
    if (!query) return true;
    const numLower = String(q.nummer).toLowerCase();
    const inNum = numLower === query || `#${numLower}` === query;
    const inQuestion = q.frage.toLowerCase().includes(query);
    const inOptions = Object.values(q.antwortmoeglichkeiten).some((t) =>
      t.toLowerCase().includes(query)
    );
    return inNum || inQuestion || inOptions;
  });

  countEl.textContent = `${catalogMatches.length} Treffer`;

  if (catalogMatches.length === 0) {
    listEl.innerHTML = `<p class="muted">Keine passenden Fragen gefunden.</p>`;
    if (resetScroll) listEl.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }

  listEl.innerHTML = "";
  catalogMatches.forEach((q) => {
    const card = renderCatalogQuestionCard(q);
    listEl.appendChild(card);
    if (isOriginalImageQuestion(q) && catalogImageObserver) {
      catalogImageObserver.observe(card);
    }
  });
  if (resetScroll) listEl.scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderCatalogQuestionCard(q, card = document.createElement("article")) {
  const uid = questionUid(q);
  const answerKey = catalogAnswers.get(uid) ?? null;
  const hasAnswer = Boolean(q.richtige_antwort);
  const isImg = isOriginalImageQuestion(q);
  const isRevealed = answerKey === "__revealed__";
  const answered = answerKey !== null;
  const isOk = hasAnswer && answerKey === q.richtige_antwort;
  const status = state.progress.questionStatus[uid];
  const statusBadge =
    status === "correct"
      ? '<span class="badge badge-success">Richtig beantwortet</span>'
      : status === "wrong"
      ? '<span class="badge badge-danger">Falsch beantwortet</span>'
      : "";
  const aiTag = isAiQuestion(q) ? ` <span class="badge badge-warning">KI-Vorschlag</span>` : "";
  const badges = renderQuestionBadgesHtml(q);

  card.className = "card catalog-question-card";
  card.id = `catalog-question-${state.questions.indexOf(q)}`;
  card.dataset.catalogImage = String(isImg && hasAnswer);
  card.innerHTML = `
    <div class="catalog-question-head">
      <div class="question-meta-badges">
        <span class="badge badge-accent">${escapeHtml(q.kategorie)} · Nr. ${escapeHtml(q.nummer)}</span>
        ${statusBadge}${badges}
      </div>
      <div class="catalog-question-actions">
        ${hasAnswer && !isImg ? '<button class="btn btn-ghost small" data-catalog-reveal>Lösung anzeigen</button>' : ""}
      </div>
    </div>
    <h2 class="question-text">${escapeHtml(q.nummer)}. ${escapeHtml(q.frage)}</h2>
    ${isImg ? `<div class="image-copyright-notice">${renderImageCopyrightNoticeHtml(q)}</div>` : ""}
    <div class="options-list"></div>
    <div data-catalog-feedback></div>
  `;

  const options = card.querySelector(".options-list");
  Object.entries(q.antwortmoeglichkeiten).forEach(([key, text]) => {
    const button = document.createElement("button");
    button.className = "option-btn";
    button.disabled = answered || !hasAnswer || isImg;
    if (answered && hasAnswer) {
      if (key === q.richtige_antwort) button.classList.add("correct");
      else if (key === answerKey) button.classList.add("wrong");
    }
    button.innerHTML = `<span class="option-key">${escapeHtml(optionNum(key))}</span><span>${escapeHtml(text)}</span>`;
    button.addEventListener("click", () => {
      catalogAnswers.set(uid, key);
      state.progress.questionStatus[uid] = key === q.richtige_antwort ? "correct" : "wrong";
      saveProgress();
      if (document.getElementById("catalogStatusFilter").value === "all") {
        renderCatalogQuestionCard(q, card);
      } else {
        renderCatalogResults(false);
      }
      updateCatalogStat();
      updateRandomPromptCounts();
      syncLearnProgressUi();
      updateModeGuideMeta();
    });
    options.appendChild(button);
  });

  const feedback = card.querySelector("[data-catalog-feedback]");
  if (!hasAnswer) {
    feedback.innerHTML = q.erklaerung
      ? `<div class="quiz-feedback"><div><strong>Hinweis:</strong> ${escapeHtml(q.erklaerung)}</div></div>`
      : "";
  } else if (answered) {
    const statusText = isImg
      ? `Richtige Antwort (direkt ausgewählt, da das Originalbild urheberrechtlich geschützt ist): <strong>${escapeHtml(
          optionNum(q.richtige_antwort)
        )})</strong> ${escapeHtml(q.richtige_antwort_text)}${aiTag}`
      : isOk
      ? `Richtig!${aiTag}`
      : isRevealed
      ? `Richtige Antwort: <strong>${escapeHtml(optionNum(q.richtige_antwort))})</strong> ${escapeHtml(
          q.richtige_antwort_text
        )}${aiTag}`
      : `Leider falsch. Richtig ist <strong>${escapeHtml(
          optionNum(q.richtige_antwort)
        )})</strong> ${escapeHtml(q.richtige_antwort_text)}${aiTag}`;
    feedback.innerHTML = `
      <div class="quiz-feedback ${isOk || isRevealed ? "ok" : "err"}">
        <div>${statusText}</div>
        ${
          (!isOk || isImg) && q.erklaerung
            ? `<div class="explanation-text"><strong>Erklärung:</strong> ${escapeHtml(q.erklaerung)}</div>`
            : ""
        }
      </div>
    `;
  }

  card.querySelector("[data-catalog-reveal]")?.addEventListener("click", () => {
    catalogAnswers.set(uid, "__revealed__");
    renderCatalogQuestionCard(q, card);
  });
  return card;
}

function initCatalogSearch() {
  document.getElementById("catalogSearchInput").addEventListener("input", () => renderCatalogResults(true));
  document.getElementById("catalogCategoryFilter").addEventListener("change", () => {
    renderCatalogResults(true);
    if (state.activeView === "practice") {
      pushRoute(buildCurrentRouteHash());
    }
  });
  document.getElementById("catalogStatusFilter").addEventListener("change", () => {
    renderCatalogResults(true);
    if (state.activeView === "practice") {
      pushRoute(buildCurrentRouteHash());
    }
  });
  if ("IntersectionObserver" in window) {
    catalogImageObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        catalogImageObserver.unobserve(entry.target);
        const questionIndex = Number(entry.target.id.replace("catalog-question-", ""));
        const q = state.questions[questionIndex];
        if (!q || !q.richtige_antwort) return;

        const uid = questionUid(q);
        if (!catalogAnswers.has(uid)) {
          catalogAnswers.set(uid, q.richtige_antwort);
          state.progress.questionStatus[uid] = "correct";
          saveProgress();
          renderCatalogQuestionCard(q, entry.target);
          updateCatalogStat();
          updateRandomPromptCounts();
          syncLearnProgressUi();
          updateModeGuideMeta();
          if (document.getElementById("catalogStatusFilter").value !== "all") {
            renderCatalogResults(false);
          }
        }
      });
    });
  }
}

/* ---------------- Random Practice ---------------- */

function getSelectedRandomCategories() {
  return [...document.querySelectorAll('#randomCategoryCheckboxes input[type="checkbox"]:checked')].map(
    (cb) => cb.value
  );
}

function shouldIncludeRandomImages() {
  return Boolean(document.getElementById("randomIncludeImages")?.checked);
}

function getRandomEligibleQuestions(selectedCats) {
  const includeImages = shouldIncludeRandomImages();
  return state.questions.filter(
    (q) =>
      selectedCats.has(q.kategorie) &&
      Boolean(q.richtige_antwort) &&
      !isBildfrageOhneAbbildung(q) &&
      (includeImages || !isOriginalImageQuestion(q))
  );
}

let selectedRandomMode = "all";

function updateRandomPromptCounts() {
  const allCheckboxes = [
    ...document.querySelectorAll('#randomCategoryCheckboxes input[type="checkbox"]'),
  ];
  const selectedCats = new Set(allCheckboxes.filter((cb) => cb.checked).map((cb) => cb.value));
  const includeImages = shouldIncludeRandomImages();
  const catPool = getRandomEligibleQuestions(selectedCats);

  const totalImgCount = state.questions.filter(
    (q) => Boolean(q.richtige_antwort) && !isBildfrageOhneAbbildung(q) && isOriginalImageQuestion(q)
  ).length;
  const selectedImgCount = state.questions.filter(
    (q) =>
      selectedCats.has(q.kategorie) &&
      Boolean(q.richtige_antwort) &&
      !isBildfrageOhneAbbildung(q) &&
      isOriginalImageQuestion(q)
  ).length;

  const imgCb = document.getElementById("randomIncludeImages");
  const imgLabel = document.getElementById("randomIncludeImagesLabel");
  const imgText = document.getElementById("randomIncludeImagesText");
  const imgOptions = imgLabel?.closest(".random-extra-options");
  if (imgCb) {
    imgCb.disabled = totalImgCount === 0;
    if (totalImgCount === 0) imgCb.checked = false;
  }
  imgOptions?.classList.toggle("hidden", totalImgCount === 0);
  if (imgLabel) imgLabel.classList.toggle("is-disabled", totalImgCount === 0);
  if (imgText) {
    imgText.textContent =
      totalImgCount > 0
        ? `Bildfragen einbeziehen (${selectedImgCount})`
        : "Bildfragen einbeziehen (keine vorhanden)";
  }

  const unansweredCount = catPool.filter(
    (q) => !state.progress.questionStatus[questionUid(q)]
  ).length;
  const wrongCount = catPool.filter(
    (q) => state.progress.questionStatus[questionUid(q)] === "wrong"
  ).length;

  const uBtn = document.getElementById("randomModeUnanswered");
  const wBtn = document.getElementById("randomModeWrong");
  const aBtn = document.getElementById("randomModeAll");
  const modeCounts = {
    unanswered: unansweredCount,
    wrong: wrongCount,
    all: catPool.length,
  };
  [uBtn, wBtn, aBtn].forEach((button) => {
    if (!button) return;
    const mode = button.dataset.randomMode;
    button.classList.toggle("active", mode === selectedRandomMode);
    button.setAttribute("aria-pressed", String(mode === selectedRandomMode));
    const count = button.querySelector(".random-pool-count");
    if (count) count.textContent = String(modeCounts[mode] ?? 0);
  });

  const summaryEl = document.getElementById("randomCategorySummary");
  if (summaryEl) {
    summaryEl.textContent =
      allCheckboxes.length === 0
        ? "Keine Sachgebiete verfügbar"
        : `${selectedCats.size} von ${allCheckboxes.length} Sachgebieten ausgewählt`;
  }

  const toggleAllBtn = document.getElementById("randomToggleAllCatsBtn");
  if (toggleAllBtn && allCheckboxes.length > 0) {
    const allChecked = selectedCats.size === allCheckboxes.length;
    toggleAllBtn.textContent = allChecked ? "Alle abwählen" : "Alle auswählen";
  }

  const msgEl = document.getElementById("randomPromptMsg");
  if (!msgEl) return;
  const selectedPoolCount = modeCounts[selectedRandomMode] ?? 0;
  if (selectedCats.size === 0) {
    msgEl.textContent = "Wähle mindestens ein Sachgebiet aus.";
    msgEl.style.color = "var(--warning)";
  } else if (catPool.length === 0 && selectedImgCount > 0 && !includeImages) {
    msgEl.textContent =
      "Die Auswahl enthält Bildfragen. Aktiviere „Bildfragen einbeziehen“, um sie zu trainieren.";
    msgEl.style.color = "var(--warning)";
  } else if (selectedPoolCount === 0 && selectedRandomMode === "wrong") {
    msgEl.textContent = "In diesem Pool gibt es keine falsch beantworteten Fragen.";
    msgEl.style.color = "var(--warning)";
  } else if (selectedPoolCount === 0 && selectedRandomMode === "unanswered") {
    msgEl.textContent = "Alle passenden Fragen wurden bereits beantwortet.";
    msgEl.style.color = "var(--warning)";
  } else if (selectedPoolCount === 0) {
    msgEl.textContent = "In diesen Sachgebieten sind keine passenden Fragen verfügbar.";
    msgEl.style.color = "var(--warning)";
  } else {
    msgEl.textContent = `${selectedPoolCount} Fragen sind für die Runde bereit.`;
    msgEl.style.color = "";
  }
}

function renderRandomCategoryCheckboxes() {
  const container = document.getElementById("randomCategoryCheckboxes");
  if (!container) return;
  container.innerHTML = "";
  state.categories.forEach((cat) => {
    const label = document.createElement("label");
    label.className = "random-cat-chip selected";
    label.innerHTML = `<input type="checkbox" value="${escapeHtml(cat)}" checked /><span>${escapeHtml(
      cat
    )}</span>`;
    const checkbox = label.querySelector("input");
    checkbox.addEventListener("change", () => {
      label.classList.toggle("selected", checkbox.checked);
      updateRandomPromptCounts();
    });
    container.appendChild(label);
  });
}

function startRandomPractice(mode) {
  const msgEl = document.getElementById("randomPromptMsg");
  const selectedCats = new Set(getSelectedRandomCategories());
  if (selectedCats.size === 0) {
    msgEl.textContent = "Bitte wähle mindestens ein Sachgebiet aus.";
    msgEl.style.color = "var(--warning)";
    return;
  }

  const basePool = getRandomEligibleQuestions(selectedCats);
  let pool = basePool;
  if (mode === "unanswered") {
    pool = pool.filter((q) => !state.progress.questionStatus[questionUid(q)]);
  } else if (mode === "wrong") {
    pool = pool.filter((q) => state.progress.questionStatus[questionUid(q)] === "wrong");
  }

  if (pool.length === 0) {
    const selectedImageCount = state.questions.filter(
      (q) =>
        selectedCats.has(q.kategorie) &&
        Boolean(q.richtige_antwort) &&
        !isBildfrageOhneAbbildung(q) &&
        isOriginalImageQuestion(q)
    ).length;
    if (basePool.length === 0 && !shouldIncludeRandomImages() && selectedImageCount > 0) {
      msgEl.textContent =
        "Die Auswahl enthält Bildfragen. Aktiviere „Bildfragen einbeziehen“, um sie zu trainieren.";
    } else if (mode === "wrong") {
      msgEl.textContent = "In diesem Pool gibt es keine falsch beantworteten Fragen.";
    } else if (mode === "unanswered") {
      msgEl.textContent = "Alle passenden Fragen wurden bereits beantwortet.";
    } else {
      msgEl.textContent = "In diesen Sachgebieten sind keine passenden Fragen verfügbar.";
    }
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
  pushRoute(`#/${state.bundesland}/${VIEW_TO_SLUG.practice}/runde`);
  document
    .getElementById("randomPracticeScreen")
    .scrollIntoView({ behavior: "smooth", block: "start" });
}

function initRandomPractice() {
  const toggleAllBtn = document.getElementById("randomToggleAllCatsBtn");

  document.getElementById("randomIncludeImages")?.addEventListener("change", updateRandomPromptCounts);

  toggleAllBtn?.addEventListener("click", () => {
    const checkboxes = [
      ...document.querySelectorAll('#randomCategoryCheckboxes input[type="checkbox"]'),
    ];
    const allChecked = checkboxes.length > 0 && checkboxes.every((cb) => cb.checked);
    checkboxes.forEach((cb) => {
      cb.checked = !allChecked;
      cb.closest(".random-cat-chip")?.classList.toggle("selected", cb.checked);
    });
    updateRandomPromptCounts();
  });

  document.querySelectorAll("[data-random-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedRandomMode = btn.dataset.randomMode;
      updateRandomPromptCounts();
    });
  });
  document
    .getElementById("randomStartBtn")
    .addEventListener("click", () => startRandomPractice(selectedRandomMode));

  document.getElementById("exitRandomBtn").addEventListener("click", () => {
    document.getElementById("randomPracticeScreen").classList.add("hidden");
    document.getElementById("practiceHomeScreen").classList.remove("hidden");
    updateModeGuideVisibility();
    updateRandomPromptCounts();
    renderCatalogResults(false);
    pushRoute(buildCurrentRouteHash());
    document.getElementById("randomSetupCard").scrollIntoView({ behavior: "smooth", block: "start" });
  });

  document.getElementById("randomNextBtn").addEventListener("click", () => {
    state.random.pos += 1;
    state.random.answered = false;
    state.random.selectedKey = null;
    renderRandomQuestion();
  });
}

function renderRandomQuestion() {
  const nextBtn = document.getElementById("randomNextBtn");
  const feedbackSlot = document.getElementById("randomFeedbackSlot");
  const optContainer = document.getElementById("randomOptionsList");
  const aiBadge = document.getElementById("randomAiBadge");
  const bildBadge = document.getElementById("randomBildfrageBadge");
  const imgNotice = document.getElementById("randomImageNotice");

  if (state.random.pos >= state.random.items.length) {
    const { items, score } = state.random;
    const pct = items.length > 0 ? Math.round((score / items.length) * 100) : 0;
    document.getElementById("randomCategoryBadge").textContent = "Abgeschlossen";
    if (aiBadge) aiBadge.classList.add("hidden");
    if (bildBadge) bildBadge.classList.add("hidden");
    if (imgNotice) {
      imgNotice.innerHTML = "";
      imgNotice.classList.add("hidden");
    }
    document.getElementById("randomProgressText").textContent = `${items.length} / ${items.length}`;
    document.getElementById("randomQuestionText").textContent =
      `Runde beendet: ${score} von ${items.length} Fragen richtig (${pct} %).`;
    document.getElementById("randomCatalogNum").textContent = "";
    optContainer.innerHTML = "";
    feedbackSlot.innerHTML = "";
    nextBtn.classList.add("hidden");
    return;
  }

  const q = state.random.items[state.random.pos];
  const isImg = isOriginalImageQuestion(q);
  if (isImg && q.richtige_antwort && !state.random.answered) {
    state.random.answered = true;
    state.random.selectedKey = q.richtige_antwort;
    state.random.score += 1;
    if (state.progress.questionStatus[questionUid(q)] !== "correct") {
      state.progress.questionStatus[questionUid(q)] = "correct";
      saveProgress();
    }
  }

  const { items, pos, score, answered, selectedKey } = state.random;
  document.getElementById("randomCategoryBadge").textContent = q.kategorie;
  if (aiBadge) aiBadge.classList.toggle("hidden", !isAiQuestion(q));
  if (bildBadge) bildBadge.classList.toggle("hidden", !isImg);
  if (imgNotice) {
    imgNotice.innerHTML = isImg ? renderImageCopyrightNoticeHtml(q) : "";
    imgNotice.classList.toggle("hidden", !isImg);
  }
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
    btn.innerHTML = `<span class="option-key">${escapeHtml(optionNum(key))}</span><span>${escapeHtml(
      text
    )}</span>`;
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
    const badges = renderQuestionBadgesHtml(q);
    const headline = isImg
      ? `Richtige Antwort (direkt ausgewählt): <strong>${escapeHtml(
          optionNum(q.richtige_antwort)
        )})</strong> ${escapeHtml(q.richtige_antwort_text)}`
      : isOk
      ? "Richtig!"
      : `Leider falsch. Richtig ist <strong>${escapeHtml(
          optionNum(q.richtige_antwort)
        )})</strong> ${escapeHtml(q.richtige_antwort_text)}`;
    feedbackSlot.innerHTML = `
      <div class="quiz-feedback ${isOk ? "ok" : "err"}">
        <div>
          ${headline}
          ${badges ? ` ${badges}` : ""}
        </div>
        ${
          (!isOk || isImg) && q.erklaerung
            ? `<div class="explanation-text"><strong>Erklärung:</strong> ${escapeHtml(q.erklaerung)}</div>`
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

/* ---------------- Sync & QR Code ---------------- */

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

function packExamItemsV3(items) {
  const indexByUid = new Map(state.questions.map((q, idx) => [questionUid(q), idx]));
  const ansToCode = { a: 1, b: 2, c: 3 };
  const bytes = [];
  items.forEach((item) => {
    const qIdx = indexByUid.get(`${item.k}::${String(item.n)}`);
    if (qIdx === undefined) return;
    const ansCode = ansToCode[item.u] || 0;
    const val = (qIdx << 2) | ansCode;
    bytes.push((val >> 8) & 255);
    bytes.push(val & 255);
  });
  return toBase64Url(new Uint8Array(bytes));
}

function unpackExamItemsV3(encoded, questions) {
  if (!encoded || typeof encoded !== "string") return [];
  const codeToAns = [null, "a", "b", "c"];
  const bytes = fromBase64Url(encoded);
  const items = [];
  const rules = getPruefungsordnung();
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const val = (bytes[i] << 8) | bytes[i + 1];
    const qIdx = val >> 2;
    const ansCode = val & 3;
    const q = questions[qIdx];
    if (q) {
      items.push({
        k: q.kategorie,
        n: q.nummer,
        ec: findGroupTitleForKategorie(q.kategorie, rules),
        u: codeToAns[ansCode],
      });
    }
  }
  return items;
}

function unpackExamItemsLegacy(encoded, questions) {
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
    const q = questions[qIdx];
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
  if (topicIds.length === 0) return [];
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
  const rules = getPruefungsordnung();
  const groupDefs = rules.sachgebiete || [];
  const byteLen = Math.ceil((state.questions.length * 2) / 8);
  const packed = new Uint8Array(byteLen);
  state.questions.forEach((q, idx) => {
    const status = state.progress.questionStatus[questionUid(q)];
    const code = status === "correct" ? 1 : status === "wrong" ? 2 : 0;
    const bitPos = idx * 2;
    packed[bitPos >> 3] |= code << (bitPos & 7);
  });

  const compactExams = (state.progress.examHistory || []).slice(0, 5).map((h) => [
    h.date,
    h.totalCorrect,
    h.passed ? 1 : 0,
    h.elapsedSeconds,
    groupDefs.map((g) => h.perCategory?.[g.titel]?.correct ?? 0),
    Array.isArray(h.items) && h.items.length > 0 ? packExamItemsV3(h.items) : "",
    h.autoSubmitted ? 1 : 0,
  ]);

  const jsonBytes = new TextEncoder().encode(
    JSON.stringify({
      v: 3,
      s: state.bundesland,
      q: toBase64Url(packed),
      e: compactExams,
      d: packDoneTopics(),
    })
  );
  const token = toBase64Url(jsonBytes);
  return `${window.location.origin}${window.location.pathname}#sync=${token}`;
}

function peekSyncPayload(token) {
  try {
    const jsonBytes = fromBase64Url(token);
    const payload = JSON.parse(new TextDecoder().decode(jsonBytes));
    if (!payload || !payload.q) return null;
    if (payload.v !== 1 && payload.v !== 2 && payload.v !== 3) return null;
    const targetState = payload.v === 3 && payload.s ? String(payload.s).toLowerCase() : DEFAULT_BUNDESLAND;
    return { payload, targetState };
  } catch {
    return null;
  }
}

function decodeSyncPayload(payload, targetState) {
  try {
    const rules = getPruefungsordnung(getActiveStateMeta(targetState));
    const packed = fromBase64Url(payload.q);
    const questionStatus = {};
    state.questions.forEach((q, idx) => {
      const bitPos = idx * 2;
      const code = (packed[bitPos >> 3] >> (bitPos & 7)) & 3;
      if (code === 1) questionStatus[questionUid(q)] = "correct";
      else if (code === 2) questionStatus[questionUid(q)] = "wrong";
    });

    const isV3 = payload.v === 3;
    const groupDefs = isV3
      ? rules.sachgebiete || []
      : state.categories.map((c) => ({ titel: c, anzahl: 12 }));
    const minPerGroup = rules.mindestpunktzahl_pro_sachgebiet ?? 0;

    const examHistory = (payload.e || []).map((row) => {
      const perCategory = {};
      const failedCategories = [];
      const groupOrder = [];
      groupDefs.forEach((g, catIdx) => {
        const titel = g.titel;
        const correct = row[4]?.[catIdx] ?? 0;
        perCategory[titel] = { correct, total: g.anzahl || 12 };
        groupOrder.push(titel);
        if (minPerGroup > 0 && correct < minPerGroup) failedCategories.push(titel);
      });
      const entry = {
        date: row[0],
        totalCorrect: row[1],
        totalQuestions: rules.anzahl_fragen || 60,
        minTotal: rules.mindestpunktzahl_gesamt ?? 45,
        minPerGroup,
        durationSeconds: (rules.zeitlimit_minuten || 120) * 60,
        groupOrder,
        passed: Boolean(row[2]),
        elapsedSeconds: row[3],
        perCategory,
        failedCategories,
        autoSubmitted: Boolean(row[6]),
      };
      if (typeof row[5] === "string" && row[5].length > 0) {
        entry.items = isV3
          ? unpackExamItemsV3(row[5], state.questions)
          : unpackExamItemsLegacy(row[5], state.questions);
      }
      return entry;
    });

    const doneTopics = unpackDoneTopics(payload.d);
    return { targetState, questionStatus, examHistory, doneTopics };
  } catch {
    return null;
  }
}

function initShareAndSync() {
  const modal = document.getElementById("shareModal");
  const qrContainer = document.getElementById("qrCodeContainer");
  const urlInput = document.getElementById("syncUrlInput");
  const copyFeedback = document.getElementById("copySyncFeedback");

  document.getElementById("shareProgressBtn").addEventListener("click", async () => {
    const meta = getActiveStateMeta();
    if (!meta.verfuegbar) {
      alert(`Für ${meta.bundesland} ist kein Fragenkatalog verfügbar – Lernstand-Sync ist nur für verfügbare Bundesländer möglich.`);
      return;
    }
    const loads = [ensureQuestionsLoaded(state.bundesland)];
    if (meta.lernen_verfuegbar) {
      loads.push(ensureLearnDataLoaded(state.bundesland));
    }
    await Promise.all(loads);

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
        // Retry with lower error correction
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

async function checkIncomingSync() {
  const hash = window.location.hash || "";
  if (!hash.startsWith("#sync=")) return;

  const peeked = peekSyncPayload(hash.slice(6));
  if (!peeked) return;

  const { payload, targetState } = peeked;
  const targetMeta = getActiveStateMeta(targetState);
  if (!targetMeta.verfuegbar) return;

  if (targetState !== state.bundesland) {
    resetStateWorkspace(targetState);
  }
  showAvailableWorkspace();

  const loads = [ensureQuestionsLoaded(targetState)];
  if (targetMeta.lernen_verfuegbar) {
    loads.push(ensureLearnDataLoaded(targetState));
  }
  await Promise.all(loads);
  ensureStateDataCached(targetState);

  const incoming = decodeSyncPayload(payload, targetState);
  if (!incoming) return;

  const correctCount = Object.values(incoming.questionStatus).filter((v) => v === "correct").length;
  const wrongCount = Object.values(incoming.questionStatus).filter((v) => v === "wrong").length;
  const examCount = incoming.examHistory.length;

  const banner = document.getElementById("syncImportBanner");
  document.getElementById("syncImportSummary").textContent =
    `Bundesland: ${targetMeta.bundesland} · Richtig: ${correctCount} · Falsch: ${wrongCount} · Klausuren: ${examCount}. Möchtest du diesen Stand übernehmen?`;
  banner.classList.remove("hidden");

  const finishSync = () => {
    banner.classList.add("hidden");
    history.replaceState(null, "", buildCurrentRouteHash());
    syncQuestionStatusFromExamHistory();
    saveLearnDone();
    saveProgress();
    renderExamHistory();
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

/* ---------------- Keyboard Shortcuts & Theme ---------------- */

function initKeyboardShortcuts() {
  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    const shareModalOpen = !document.getElementById("shareModal").classList.contains("hidden");
    const learnModalOpen = !document.getElementById("learnQuestionModal").classList.contains("hidden");
    const pickerModalOpen = !document.getElementById("statePickerModal").classList.contains("hidden");
    const legalModalOpen = !document.getElementById("legalModal").classList.contains("hidden");

    if (e.key === "Escape") {
      if (pickerModalOpen) {
        closeStatePickerModal();
        return;
      }
      if (learnModalOpen) {
        closeLearnQuestionModal();
        return;
      }
      if (shareModalOpen) {
        document.getElementById("shareModal").classList.add("hidden");
        return;
      }
      if (legalModalOpen) {
        document.getElementById("legalModal").classList.add("hidden");
        return;
      }
    }

    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (shareModalOpen || pickerModalOpen || legalModalOpen) return;

    if (learnModalOpen) {
      if (e.key === "1" || e.key === "2" || e.key === "3") {
        const idx = Number(e.key) - 1;
        document.querySelectorAll("#learnModalOptions .option-btn")[idx]?.click();
      }
      return;
    }

    if (!getActiveStateMeta().verfuegbar) return;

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
      const focusedQuestion = document.activeElement?.closest(".catalog-question-card");

      if (e.key === "1" || e.key === "2" || e.key === "3") {
        const idx = Number(e.key) - 1;
        if (randomVisible) {
          document.querySelectorAll("#randomOptionsList .option-btn")[idx]?.click();
        } else if (focusedQuestion) {
          focusedQuestion.querySelectorAll(".option-btn")[idx]?.click();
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

/* ---------------- Lazy Data Loading ---------------- */

async function ensureIndexLoaded() {
  if (state.indexData && state.states.length > 0) {
    return state.indexData;
  }
  if (!lazyLoadCache.index) {
    lazyLoadCache.index = (async () => {
      try {
        const res = await fetch("./data/index.json", { cache: "no-cache" });
        if (res.ok) {
          const data = await res.json();
          const list = Array.isArray(data?.bundeslaender) ? data.bundeslaender : [];
          state.indexData = data;
          state.states = list;
          state.stateMap = new Map(list.map((entry) => [entry.slug, entry]));
          if (!state.stateMap.has(state.bundesland)) {
            state.bundesland = DEFAULT_BUNDESLAND;
            saveActiveState(DEFAULT_BUNDESLAND);
            state.progress = loadProgress(DEFAULT_BUNDESLAND);
            state.learn.doneTopics = loadLearnDone(DEFAULT_BUNDESLAND);
          }
          return data;
        }
      } catch {
        // Fallback below if index.json cannot be read
      }
      const fallback = [getActiveStateMeta(DEFAULT_BUNDESLAND)];
      state.indexData = { bundeslaender: fallback };
      state.states = fallback;
      state.stateMap = new Map(fallback.map((e) => [e.slug, e]));
      return state.indexData;
    })();
  }
  return lazyLoadCache.index;
}

async function fetchQuestionsPayload(bundesland = state.bundesland) {
  try {
    const res = await fetch(`./data/${encodeURIComponent(bundesland)}/fragen.json`, { cache: "no-cache" });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        return { meta: null, fragen: data };
      }
      const { fragen = [], ...meta } = data || {};
      return { meta, fragen: Array.isArray(fragen) ? fragen : [] };
    }
  } catch {
    // Fallback to local API if needed
  }
  if (bundesland === DEFAULT_BUNDESLAND) {
    try {
      const apiRes = await fetch("/api/questions");
      if (apiRes.ok) {
        const apiData = await apiRes.json();
        const fragen = Array.isArray(apiData) ? apiData : apiData?.fragen || [];
        return { meta: null, fragen };
      }
    } catch {
      // Ignore API fallback failure
    }
  }
  return { meta: null, fragen: [] };
}

async function fetchLearnData(bundesland = state.bundesland) {
  try {
    const res = await fetch(`./data/${encodeURIComponent(bundesland)}/lernen.json`, { cache: "no-cache" });
    if (res.ok) {
      const data = await res.json();
      return Array.isArray(data) ? data : data?.kategorien || [];
    }
  } catch {
    // Ignore fetch error; UI will show empty state
  }
  return [];
}

async function ensureQuestionsLoaded(bundesland = state.bundesland) {
  if (state.loaded.questions && state.bundesland === bundesland) {
    return state.questions;
  }
  let promise = lazyLoadCache.questions.get(bundesland);
  if (!promise) {
    promise = fetchQuestionsPayload(bundesland).catch((err) => {
      lazyLoadCache.questions.delete(bundesland);
      throw err;
    });
    lazyLoadCache.questions.set(bundesland, promise);
  }
  const payload = await promise;
  if (state.bundesland !== bundesland) {
    return payload.fragen || [];
  }

  state.loadedQuestionsMeta = payload.meta || null;
  state.questions = payload.fragen || [];
  state.categories = [...new Set(state.questions.map((q) => q.kategorie))];
  state.loaded.questions = true;

  if (syncQuestionStatusFromExamHistory()) {
    saveProgress();
  }
  autoMarkCompletedLearnTopics();
  updateTopbarUi();
  updateAiBanner();
  updateExamRulesUi();
  renderFooter();
  populateReviewCategories();
  renderRandomCategoryCheckboxes();
  renderExamHistory();
  renderCatalogResults(false);
  syncLearnProgressUi();
  updateModeGuideMeta();
  return state.questions;
}

async function ensureLearnDataLoaded(bundesland = state.bundesland) {
  const meta = getActiveStateMeta(bundesland);
  if (!meta.lernen_verfuegbar) {
    return [];
  }
  if (state.loaded.learn && state.bundesland === bundesland) {
    return state.learn.categories;
  }
  let promise = lazyLoadCache.learn.get(bundesland);
  if (!promise) {
    promise = fetchLearnData(bundesland).catch((err) => {
      lazyLoadCache.learn.delete(bundesland);
      throw err;
    });
    lazyLoadCache.learn.set(bundesland, promise);
  }
  const learnData = await promise;
  if (state.bundesland !== bundesland) {
    return Array.isArray(learnData) ? learnData : [];
  }

  state.learn.categories = Array.isArray(learnData) ? learnData : [];
  state.loaded.learn = true;
  showLearnLayout();
  autoMarkCompletedLearnTopics();
  renderLearnCategoryPills();
  renderLearnSidebar();
  renderLearnContent();
  updateModeGuideMeta();
  updateDocumentTitle();
  return state.learn.categories;
}

async function loadActiveViewData() {
  const meta = getActiveStateMeta();
  if (!meta.verfuegbar) return;
  if (state.activeView === "learn") {
    if (meta.lernen_verfuegbar) {
      await ensureLearnDataLoaded(state.bundesland);
    } else {
      renderLearnUnavailableCard(meta);
    }
  } else {
    await ensureQuestionsLoaded(state.bundesland);
  }
}

/* ---------------- Navigation ---------------- */

async function switchView(viewName, options = {}) {
  const { force = false, scroll = true, updateHistory = true } =
    typeof options === "boolean" ? { force: options } : options;
  if (!VALID_VIEWS.has(viewName)) return;

  const meta = getActiveStateMeta();
  if (!meta.verfuegbar) {
    await renderUnavailableStateView(meta);
    return;
  }

  if (!force && viewName === state.activeView) return;
  if (
    !force &&
    state.exam.active &&
    state.activeView === "exam" &&
    viewName !== "exam" &&
    !confirm(
      "Eine Probeklausur läuft gerade (Timer läuft im Hintergrund weiter). Trotzdem den Bereich wechseln?"
    )
  ) {
    return;
  }

  state.activeView = viewName;
  try {
    localStorage.setItem(VIEW_STORAGE_KEY, viewName);
  } catch {
    // Ignore storage errors
  }

  document.getElementById("unavailableStateCard")?.classList.add("hidden");
  document.getElementById("view-learn").classList.toggle("active", viewName === "learn");
  document.getElementById("view-practice").classList.toggle("active", viewName === "practice");
  document.getElementById("view-exam").classList.toggle("active", viewName === "exam");

  document.querySelectorAll(".mode-card[data-view]").forEach((card) => {
    card.classList.toggle("active", card.dataset.view === viewName);
  });

  if (viewName === "practice" || viewName === "exam") {
    if (!state.loaded.questions) {
      const resultsEl = document.getElementById("catalogResultsList");
      if (resultsEl && !resultsEl.children.length) {
        resultsEl.innerHTML = '<div class="muted small" style="padding:12px;">Lade Fragenkatalog...</div>';
      }
      await ensureQuestionsLoaded(state.bundesland);
    } else if (viewName === "practice") {
      updateRandomPromptCounts();
      renderCatalogResults(false);
    }
  } else if (viewName === "learn") {
    if (!meta.lernen_verfuegbar) {
      renderLearnUnavailableCard(meta);
    } else if (!state.loaded.learn) {
      showLearnLayout();
      const learnEl = document.getElementById("learnSectionsContainer");
      if (learnEl && !learnEl.children.length) {
        learnEl.innerHTML = '<div class="muted small" style="padding:12px;">Lade Kompaktwissen...</div>';
      }
      await ensureLearnDataLoaded(state.bundesland);
    } else {
      showLearnLayout();
      syncLearnProgressUi();
    }
  }

  updateTopbarUi();
  updateAiBanner();
  updateExamRulesUi();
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

/* ---------------- Learn View ---------------- */

function getFilteredLearnData() {
  const query = state.learn.query.trim().toLowerCase();
  const numQuery = query.replace(/^#/, "");
  const isNumSearch = Boolean(numQuery) && (query.startsWith("#") || /^[a-z]?\d+(\.\d+)?$/i.test(numQuery));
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
            const refMatch =
              isNumSearch && f.q.some((n) => String(n).toLowerCase() === numQuery);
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
    pushRoute(`#/${state.bundesland}/${VIEW_TO_SLUG.learn}`);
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
      pushRoute(`#/${state.bundesland}/${VIEW_TO_SLUG.learn}/${cat.id}`);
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
  const { totalQuestions, correctCount: totalCorrect } = getProgressCountsFallback();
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
          ? `#/${state.bundesland}/${VIEW_TO_SLUG.learn}`
          : `#/${state.bundesland}/${VIEW_TO_SLUG.learn}/${cat.id}`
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
        pushRoute(`#/${state.bundesland}/${VIEW_TO_SLUG.learn}/${cat.id}/${topic.id}`);
      });
      group.appendChild(tBtn);
    });

    treeEl.appendChild(group);
  });
}

async function practiceCategoryFromLearn(kategorie) {
  await switchView("practice", { scroll: false, updateHistory: false });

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
    pushRoute(buildCurrentRouteHash());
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
        <span class="badge badge-info learn-cat-qstat" data-cat-id="${escapeHtml(cat.id)}">${escapeHtml(
      cat.kategorie
    )}</span>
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
          const uid = `${cat.kategorie}::${String(num)}`;
          const status = state.progress.questionStatus[uid];
          chip.dataset.uid = uid;
          chip.className = `learn-ref-chip ${
            status === "correct" ? "is-correct" : status === "wrong" ? "is-wrong" : ""
          }`;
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

async function openLearnQuestionModal(kategorie, nummer) {
  await ensureQuestionsLoaded(state.bundesland);
  const q = state.questions.find(
    (item) => item.kategorie === kategorie && String(item.nummer) === String(nummer)
  );
  if (!q) return;
  state.learn.modalQuestion = q;
  if (isOriginalImageQuestion(q) && q.richtige_antwort) {
    state.learn.modalAnsweredKey = q.richtige_antwort;
    if (state.progress.questionStatus[questionUid(q)] !== "correct") {
      state.progress.questionStatus[questionUid(q)] = "correct";
      saveProgress();
      syncLearnProgressUi();
    }
  } else {
    state.learn.modalAnsweredKey = null;
  }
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

  const hasAnswer = Boolean(q.richtige_antwort);
  const isImg = isOriginalImageQuestion(q);
  const answeredKey = state.learn.modalAnsweredKey;
  const answered = answeredKey !== null;
  const isRevealed = answeredKey === "__revealed__";
  const isOk = hasAnswer && answeredKey === q.richtige_antwort;

  document.getElementById("learnModalMeta").textContent = `${q.kategorie} · Nr. ${q.nummer}`;
  document.getElementById("learnModalQuestion").textContent = `${q.nummer}. ${q.frage}`;

  const aiBadge = document.getElementById("learnModalAiBadge");
  if (aiBadge) aiBadge.classList.toggle("hidden", !isAiQuestion(q));
  const bildBadge = document.getElementById("learnModalBildfrageBadge");
  if (bildBadge) bildBadge.classList.toggle("hidden", !isImg);
  const learnImgNotice = document.getElementById("learnModalImageNotice");
  if (learnImgNotice) {
    learnImgNotice.innerHTML = isImg ? renderImageCopyrightNoticeHtml(q) : "";
    learnImgNotice.classList.toggle("hidden", !isImg);
  }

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
    btn.disabled = answered || !hasAnswer;
    if (answered && hasAnswer) {
      if (key === q.richtige_antwort) btn.classList.add("correct");
      else if (key === answeredKey) btn.classList.add("wrong");
    }
    btn.innerHTML = `<span class="option-key">${escapeHtml(optionNum(key))}</span><span>${escapeHtml(
      text
    )}</span>`;
    btn.addEventListener("click", () => {
      if (!hasAnswer) return;
      state.learn.modalAnsweredKey = key;
      state.progress.questionStatus[questionUid(q)] =
        key === q.richtige_antwort ? "correct" : "wrong";
      saveProgress();
      renderLearnQuestionModal();
    });
    optContainer.appendChild(btn);
  });

  const revealBtn = document.getElementById("learnModalRevealBtn");
  if (revealBtn) revealBtn.classList.toggle("hidden", !hasAnswer || isImg);

  const feedbackEl = document.getElementById("learnModalFeedback");
  if (!hasAnswer) {
    feedbackEl.innerHTML = q.erklaerung
      ? `<div class="quiz-feedback"><div><strong>Hinweis:</strong> ${escapeHtml(q.erklaerung)}</div></div>`
      : "";
  } else if (answered) {
    const aiTag = isAiQuestion(q) ? ` <span class="badge badge-warning">KI-Vorschlag</span>` : "";
    const headline = isImg
      ? `Richtige Antwort (direkt ausgewählt, da das Originalbild urheberrechtlich geschützt ist): <strong>${escapeHtml(
          optionNum(q.richtige_antwort)
        )})</strong> ${escapeHtml(q.richtige_antwort_text)}${aiTag}`
      : isOk
      ? `Richtig!${aiTag}`
      : isRevealed
      ? `Richtige Antwort: <strong>${escapeHtml(
          optionNum(q.richtige_antwort)
        )})</strong> ${escapeHtml(q.richtige_antwort_text)}${aiTag}`
      : `Leider falsch. Richtig ist <strong>${escapeHtml(
          optionNum(q.richtige_antwort)
        )})</strong> ${escapeHtml(q.richtige_antwort_text)}${aiTag}`;
    feedbackEl.innerHTML = `
      <div class="quiz-feedback ${isOk || isRevealed ? "ok" : "err"}">
        <div>${headline}</div>
        ${
          (!isOk || isImg) && q.erklaerung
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

function initScrollToTopButton() {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "scroll-to-top-btn";
  button.setAttribute("aria-label", "Nach oben scrollen");
  button.title = "Nach oben scrollen";
  button.innerHTML = '<span aria-hidden="true">↑</span>';
  document.body.append(button);

  const updateVisibility = () => {
    const isVisible = window.scrollY > 300;
    button.classList.toggle("is-visible", isVisible);
    button.setAttribute("aria-hidden", String(!isVisible));
    button.tabIndex = isVisible ? 0 : -1;
  };

  window.addEventListener("scroll", updateVisibility, { passive: true });
  button.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
  updateVisibility();
}

/* ---------------- Bootstrap ---------------- */

async function init() {
  initTheme();
  initScrollToTopButton();
  initLegalInformation();
  initStatePicker();
  initNavigation();
  initExamControls();
  initRandomPractice();
  initCatalogSearch();
  initShareAndSync();
  initLearnView();
  initKeyboardShortcuts();

  document.getElementById("resetProgressBtn").addEventListener("click", () => {
    const meta = getActiveStateMeta();
    if (
      !confirm(
        `Gespeicherten Lernstand für ${meta.bundesland} (richtige/falsche Fragen, Klausuren & gelernte Themen) wirklich zurücksetzen?`
      )
    ) {
      return;
    }
    state.progress = { examHistory: [], questionStatus: {} };
    state.learn.doneTopics = new Set();
    saveProgress(state.bundesland);
    saveLearnDone(state.bundesland);
    if (state.bundesland === DEFAULT_BUNDESLAND) {
      LEGACY_PROGRESS_KEYS.forEach((k) => localStorage.removeItem(k));
      localStorage.removeItem(LEGACY_LEARN_DONE_KEY);
    }
    syncAllProgressViews();
    renderExamHistory();
    renderCatalogResults();
    renderLearnSidebar();
    renderLearnContent();
  });

  await registerPwaServiceWorker();
  await ensureIndexLoaded();
  renderLegalSources();
  updateTopbarUi();
  updateExamRulesUi();
  renderFooter();

  const initialHash = window.location.hash || "";
  if (initialHash.startsWith("#sync=")) {
    await checkIncomingSync();
  } else if (initialHash.startsWith("#/")) {
    await applyRouteFromHash({ replaceInvalid: true, scroll: false });
  } else {
    const meta = getActiveStateMeta();
    if (!meta.verfuegbar) {
      await renderUnavailableStateView(meta);
    } else {
      showAvailableWorkspace();
      await loadActiveViewData();
      await switchView(state.activeView, { force: true, scroll: false, updateHistory: false });
    }
    pushRoute(buildCurrentRouteHash(), true);
  }

  await ensureStateDataCached(state.bundesland);
  updateModeGuideMeta();
  window.addEventListener("popstate", handleRouteChange);
  window.addEventListener("hashchange", handleRouteChange);
  window.addEventListener("storage", (e) => {
    if (e.key === PROGRESS_STORAGE_KEY || LEGACY_PROGRESS_KEYS.includes(e.key)) {
      state.progress = loadProgress(state.bundesland);
      syncQuestionStatusFromExamHistory();
      renderExamHistory();
      syncAllProgressViews();
    } else if (e.key === LEARN_DONE_STORAGE_KEY || e.key === LEGACY_LEARN_DONE_KEY) {
      state.learn.doneTopics = loadLearnDone(state.bundesland);
      renderLearnSidebar();
      renderLearnContent();
    } else if (e.key === ACTIVE_STATE_STORAGE_KEY && e.newValue && state.stateMap.has(e.newValue)) {
      if (e.newValue !== state.bundesland) {
        selectBundesland(e.newValue, { updateHistory: false });
      }
    }
  });
}

function requirePasswordAccess() {
  if (localStorage.getItem(ACCESS_STORAGE_KEY) !== "true") {
    while (window.prompt("Bitte Passwort eingeben:") !== "tester") {
      // Ask again until the correct password is entered.
    }
    localStorage.setItem(ACCESS_STORAGE_KEY, "true");
  }
  document.documentElement.classList.add("access-granted");
}

requirePasswordAccess();
init();

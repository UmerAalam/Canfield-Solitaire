import { Game, DIFFICULTIES, DIFFICULTY_RULES } from "./game.js";
import { View } from "./view.js";
import { DragController } from "./drag.js";
import { Sound } from "./audio.js";
import { animate } from "./motion.js";
import { cardName } from "./deck.js";

const AUTO_FINISH_STEP_MS = 150;
const SAVE_KEY = "canfield-solitaire:save:v1";
const STATS_KEY = "canfield-solitaire:stats:v1";
const PREFS_KEY = "canfield-solitaire:prefs:v1";
const PRELOAD_MIN_MS = 700;
const PRELOAD_TIMEOUT_MS = 20000;
const STAGE_WIDTH = 1600;
const STAGE_HEIGHT = 900;
// Felt is fetched while the loader hides it, so the first home paint never waits for art.
const PRELOAD_IMAGES = [
  "assets/fog/processed/game-icon.webp",
  "assets/fog/processed/menu-start.webp",
  "assets/fog/processed/menu-stats.webp",
  "assets/fog/processed/menu-settings.webp",
  "assets/fog/processed/menu-rules.webp",
  "assets/fog/processed/menu-quit.webp",
  "assets/fog/processed/cards.webp",
  "assets/fog/processed/card-back.webp",
  "assets/fog/processed/felt.webp",
  "assets/fog/processed/panel-head.webp",
  "assets/fog/processed/deal-panel.webp",
  "assets/fog/processed/statistics-panel.webp",
];
const RELEASE_UPGRADES = [
  "Canfield Solitaire: build from the lead rank and clear the reserve.",
  "Kings wrap onto Aces in the tableau, and foundations wrap back to Ace.",
  "Empty tableau piles refill from the reserve automatically.",
  "Hint previews fly the suggested card to its target and back.",
];

const prefs = loadPrefs();
const stats = loadStats();
const sound = new Sound({ enabled: prefs.sound });
const game = new Game({ difficulty: prefs.difficulty });
const view = new View(game);

let dragController = null;
let busy = false;
let finishing = false;
let epoch = 0;
let toastTimer = null;
let previousGame = null;
let screen = "preloader";
let gameStarted = false;
let currentDealCounted = false;
let overlayOpener = null;
let recordedWinEpoch = -1;
let resetArmed = false;
let resetTimer = null;

const timer = {
  elapsed: 0,
  startedAt: 0,
  running: false,
  id: null,
};

const els = {
  preloader: document.getElementById("preloader"),
  preloaderBar: document.getElementById("preloader-bar"),
  preloaderFill: document.getElementById("preloader-fill"),
  preloaderStatus: document.getElementById("preloader-status"),

  home: document.getElementById("home"),
  startGame: document.getElementById("start-game"),
  homeContinue: document.getElementById("home-continue"),
  homeStats: document.getElementById("home-stats"),
  homeSettings: document.getElementById("home-settings"),
  homeRules: document.getElementById("home-rules"),
  homeQuit: document.getElementById("home-quit"),
  releaseNotes: document.getElementById("release-notes"),
  releaseNotesList: document.getElementById("release-notes-list"),
  versionTriggers: [...document.querySelectorAll(".version--trigger")],

  game: document.getElementById("game"),
  menu: document.getElementById("menu"),
  score: document.getElementById("score"),
  time: document.getElementById("time"),
  moves: document.getElementById("moves"),
  undo: document.getElementById("undo"),
  autoFinish: document.getElementById("auto-finish"),
  newGame: document.getElementById("new-game"),
  gameSettings: document.getElementById("game-settings"),
  hint: document.getElementById("hint"),
  help: document.getElementById("help"),
  stock: document.getElementById("stock"),

  deal: document.getElementById("deal"),
  dealPanel: document.querySelector("#deal .win__panel"),
  dealNote: document.getElementById("deal-note"),
  dealStart: document.getElementById("deal-start"),
  dealDifficultyInputs: [...document.querySelectorAll('input[name="deal-difficulty"]')],

  win: document.getElementById("win"),
  winPanel: document.querySelector("#win .win__panel"),
  winSeal: document.querySelector("#win .win__seal"),
  winScore: document.getElementById("win-score"),
  winTime: document.getElementById("win-time"),
  winMoves: document.getElementById("win-moves"),
  winNewGame: document.getElementById("win-new-game"),
  winHome: document.getElementById("win-home"),

  stats: document.getElementById("stats"),
  statsPanel: document.querySelector("#stats .win__panel"),
  statsDone: document.getElementById("stats-done"),
  statPlayed: document.getElementById("stat-played"),
  statWon: document.getElementById("stat-won"),
  statRate: document.getElementById("stat-rate"),
  statBest: document.getElementById("stat-best"),
  statScore: document.getElementById("stat-score"),
  statMoves: document.getElementById("stat-moves"),
  statsReset: document.getElementById("stats-reset"),

  settings: document.getElementById("settings"),
  settingsPanel: document.querySelector("#settings .win__panel"),
  settingsDone: document.getElementById("settings-done"),
  settingsNote: document.getElementById("settings-note"),
  settingsDifficultyInputs: [...document.querySelectorAll('input[name="settings-difficulty"]')],
  settingsSound: document.getElementById("settings-sound"),

  rules: document.getElementById("rules"),
  rulesPanel: document.querySelector("#rules .win__panel"),
  rulesDone: document.getElementById("rules-done"),

  farewell: document.getElementById("farewell"),
  farewellPanel: document.querySelector("#farewell .win__panel"),
  farewellBack: document.getElementById("farewell-back"),

  toast: document.getElementById("toast"),
};

const modalPairs = [
  [els.deal, els.dealPanel],
  [els.stats, els.statsPanel],
  [els.settings, els.settingsPanel],
  [els.rules, els.rulesPanel],
  [els.farewell, els.farewellPanel],
];

const wait = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));

/* ------------------------------------------------------------
   Stored preferences and statistics
   ------------------------------------------------------------ */

function emptyStats() {
  return { played: 0, won: 0, bestTime: null, bestScore: null, fewestMoves: null };
}

function loadPrefs() {
  try {
    const data = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "null");
    return {
      difficulty: DIFFICULTIES.includes(data?.difficulty) ? data.difficulty : "easy",
      sound: data?.sound !== false,
    };
  } catch {
    return { difficulty: "easy", sound: true };
  }
}

function loadStats() {
  try {
    const data = JSON.parse(localStorage.getItem(STATS_KEY) ?? "null");
    if (!data || data.version !== 1) return emptyStats();

    const count = (value) => {
      const number = Number(value);
      return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
    };
    const metric = (value) =>
      Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;

    return {
      played: count(data.played),
      won: count(data.won),
      bestTime: metric(data.bestTime),
      bestScore: metric(data.bestScore),
      fewestMoves: metric(data.fewestMoves),
    };
  } catch {
    return emptyStats();
  }
}

function savePrefs() {
  try {
    localStorage.setItem(
      PREFS_KEY,
      JSON.stringify({
        version: 1,
        difficulty: prefs.difficulty,
        sound: prefs.sound,
      }),
    );
  } catch {
    // Preferences are optional; play on without them.
  }
}

function saveStats() {
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify({ version: 1, ...stats }));
  } catch {
    // Statistics are optional; play on without them.
  }
}

function recordPlay() {
  stats.played += 1;
  currentDealCounted = true;
  saveStats();
}

function recordWin() {
  if (recordedWinEpoch === epoch) return false;
  recordedWinEpoch = epoch;

  const previousBestTime = stats.bestTime;
  const previousBestScore = stats.bestScore;
  const seconds = Math.max(0, Math.floor(timerSeconds()));
  const beatTime = previousBestTime !== null && seconds < previousBestTime;
  const beatScore = previousBestScore !== null && game.score > previousBestScore;

  stats.won += 1;
  if (stats.bestTime === null || seconds < stats.bestTime) stats.bestTime = seconds;
  if (stats.bestScore === null || game.score > stats.bestScore) stats.bestScore = game.score;
  if (stats.fewestMoves === null || game.moves < stats.fewestMoves) {
    stats.fewestMoves = game.moves;
  }
  stats.played = Math.max(stats.played, stats.won);
  saveStats();

  return beatTime || beatScore;
}

function renderStats() {
  const rate = stats.played > 0 ? Math.round((stats.won / stats.played) * 100) : null;

  els.statPlayed.textContent = String(stats.played);
  els.statWon.textContent = String(stats.won);
  els.statRate.textContent = rate === null ? "—" : `${rate}%`;
  els.statBest.textContent =
    stats.bestTime === null ? "—" : formatDuration(stats.bestTime);
  els.statScore.textContent = stats.bestScore === null ? "—" : String(stats.bestScore);
  els.statMoves.textContent = stats.fewestMoves === null ? "—" : String(stats.fewestMoves);
}

function disarmReset() {
  resetArmed = false;
  window.clearTimeout(resetTimer);
  resetTimer = null;
  els.statsReset.classList.remove("is-armed");
  els.statsReset.textContent = "Reset statistics";
}

function resetStats() {
  Object.assign(stats, emptyStats());
  saveStats();
  renderStats();
  disarmReset();
  toast("Statistics reset");
}

/* ------------------------------------------------------------
   Timer
   ------------------------------------------------------------ */

function timerSeconds() {
  const running = timer.running ? (Date.now() - timer.startedAt) / 1000 : 0;
  return timer.elapsed + Math.floor(running);
}

function formatDuration(total) {
  const seconds = Math.max(0, Math.floor(total));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`
    : `${minutes}:${String(rest).padStart(2, "0")}`;
}

function renderTime() {
  els.time.textContent = formatDuration(timerSeconds());
}

function startTimer(elapsed = 0) {
  window.clearInterval(timer.id);
  timer.elapsed = Math.max(0, Math.floor(elapsed));
  timer.startedAt = Date.now();
  timer.running = true;
  timer.id = window.setInterval(renderTime, 500);
  renderTime();
}

function pauseTimer() {
  if (!timer.running) return;
  timer.elapsed = timerSeconds();
  timer.running = false;
  window.clearInterval(timer.id);
  timer.id = null;
  renderTime();
}

function resumeTimer() {
  if (timer.running) return;
  timer.startedAt = Date.now();
  timer.running = true;
  timer.id = window.setInterval(renderTime, 500);
  renderTime();
}

/* ------------------------------------------------------------
   Save game
   ------------------------------------------------------------ */

function persist() {
  if (screen !== "game" || !gameStarted) return;

  try {
    if (game.isWon()) {
      localStorage.removeItem(SAVE_KEY);
      return;
    }
    localStorage.setItem(
      SAVE_KEY,
      JSON.stringify({
        version: 1,
        savedAt: Date.now(),
        elapsed: timerSeconds(),
        game: game.serialize(),
      }),
    );
  } catch {
    // Storage can be unavailable (private mode, quota); play on without it.
  }
}

function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;

    const data = JSON.parse(raw);
    if (!data || data.version !== 1) return null;

    const saved = Game.fromJSON(data.game);
    if (!saved || saved.isWon()) return null;

    return {
      game: saved,
      elapsed: Number.isFinite(data.elapsed) ? Math.max(0, Math.floor(data.elapsed)) : 0,
    };
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------
   Screens
   ------------------------------------------------------------ */

function showScreen(next) {
  els.releaseNotes.hidePopover();
  screen = next;
  document.body.dataset.screen = next;
  els.preloader.hidden = next !== "preloader";
  els.home.hidden = next !== "home";
  els.game.hidden = next !== "game";
}

function fitStage() {
  const scale = Math.min(window.innerWidth / STAGE_WIDTH, window.innerHeight / STAGE_HEIGHT);
  els.game.style.setProperty("--stage-scale", String(scale));
  view.stageScale = scale;
}

/* ------------------------------------------------------------
   Deal settings
   ------------------------------------------------------------ */

const DIFFICULTY_LABELS = { easy: "Easy", medium: "Medium", hard: "Hard" };

function dealSummary(difficulty) {
  return `${DIFFICULTY_LABELS[difficulty]} · Draw ${DIFFICULTY_RULES[difficulty].drawMode}`;
}
function syncDealInputs() {
  const difficulty = screen === "game" ? game.difficulty : prefs.difficulty;

  for (const input of els.settingsDifficultyInputs) {
    input.checked = input.value === difficulty;
  }
  els.settingsSound.checked = prefs.sound;
}

function refreshHome() {
  els.homeContinue.hidden = !loadSave();

  syncDealInputs();
  renderStats();
}

function animateHomeIntro() {
  const menu = els.home.querySelector(".menu");
  const logo = els.home.querySelector(".logo--menu");
  const primary = els.home.querySelector(".menu__primary");
  const actions = els.home.querySelector(".menu__actions");
  const version = els.home.querySelector(".version");
  const cornerCards = [...els.home.querySelectorAll(".home-card")];
  const cornerMoves = [
    { x: -90, y: -70, rotate: -32 },
    { x: 90, y: -70, rotate: 32 },
    { x: -90, y: 70, rotate: 28 },
    { x: 90, y: 70, rotate: -28 },
  ];

  cornerCards.forEach((card, index) => {
    const move = cornerMoves[index];
    const tilt = parseFloat(card.style.getPropertyValue("--tilt")) || 0;
    animate(
      card,
      {
        x: [move.x, 0],
        y: [move.y, 0],
        rotate: [move.rotate, tilt],
        opacity: [0, 1],
      },
      { type: "spring", stiffness: 150, damping: 20, delay: 0.08 + index * 0.07 },
    );
  });

  if (menu) {
    animate(menu, { opacity: [0, 1] }, { duration: 0.4, ease: "easeOut" });
  }
  if (logo) {
    logo.classList.remove("is-intro");
    void logo.offsetWidth;
    logo.classList.add("is-intro");
    animate(
      logo,
      { y: [-48, 0], opacity: [0, 1], scale: [0.82, 1], rotate: [-5, 0] },
      { type: "spring", stiffness: 170, damping: 13, delay: 0.04 },
    );
  }
  if (primary) {
    animate(
      primary,
      { y: [16, 0], opacity: [0, 1] },
      { type: "spring", stiffness: 220, damping: 25, delay: 0.2 },
    );
  }
  if (actions) {
    animate(
      actions,
      { y: [12, 0], opacity: [0, 1] },
      { duration: 0.5, ease: "easeOut", delay: 0.28 },
    );
  }
  if (version) {
    animate(version, { opacity: [0, 1] }, { duration: 0.5, ease: "easeOut", delay: 0.36 });
  }
}

async function runPreloader() {
  const startedAt = performance.now();
  const imageTasks = PRELOAD_IMAGES.map(preloadImage);
  const soundTasks = sound.preloadTasks();
  const fontTask = preloadFonts();
  const total = imageTasks.length + soundTasks.length + 1;
  let settled = 0;

  const progress = () => {
    settled += 1;
    const ratio = Math.min(1, settled / total);
    els.preloaderFill.style.transform = `scaleX(${ratio})`;
    els.preloaderBar.setAttribute("aria-valuenow", String(Math.round(ratio * 100)));
    els.preloaderStatus.textContent = `Loading ${Math.round(ratio * 100)}%`;
  };

  await Promise.all([...imageTasks, ...soundTasks].map((task) => task.then(progress)));
  await fontTask;
  progress();

  const elapsed = performance.now() - startedAt;
  if (elapsed < PRELOAD_MIN_MS) await wait(PRELOAD_MIN_MS - elapsed);

  els.preloaderStatus.textContent = "Ready";
  await wait(180);

  const controls = animate(
    els.preloader,
    { opacity: [1, 0] },
    { duration: 0.45, ease: "easeInOut" },
  );
  await (controls.finished ?? Promise.resolve());

  els.preloader.hidden = true;
  els.preloader.style.opacity = "";

  showScreen("home");
  refreshHome();
  animateHomeIntro();
}

// Keeping the loader's Image objects referenced stops the browser from
// discarding the decoded frames before the game screens reuse them.
const preloadedImages = [];

function preloadImage(src) {
  return new Promise((resolve) => {
    const image = new Image();
    let settled = false;
    const timer = window.setTimeout(finish, PRELOAD_TIMEOUT_MS);

    function finish() {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve();
    }

    image.addEventListener(
      "load",
      () => {
        preloadedImages.push(image);
        // Decode before play so the first paint never stalls on a compressed image.
        if (image.decode) image.decode().catch(() => {}).then(finish);
        else finish();
      },
      { once: true },
    );
    image.addEventListener("error", finish, { once: true });
    image.src = src;
  });
}

function preloadFonts() {
  if (!document.fonts?.load) return Promise.resolve();

  return Promise.allSettled([
    document.fonts.load('400 1em "Baloo 2"'),
    document.fonts.load('700 1em "Baloo 2"'),
    document.fonts.load('400 1em "Fraunces"'),
  ]);
}

function goHome() {
  if (screen !== "game") return;

  epoch += 1;
  busy = false;
  finishing = false;

  closeAllModals({ focus: false, resume: false });
  hideWin();
  view.clearEffects();
  dragController?.clearSelection();
  persist();
  pauseTimer();

  gameStarted = false;
  showScreen("home");
  refreshHome();
  animateHomeIntro();
}

function startGame({ continueSaved = false, difficulty } = {}) {
  if (screen !== "home") return;

  const saved = loadSave();

  if (continueSaved && saved) {
    game.state = saved.game.state;
    game.difficulty = saved.game.difficulty;
    game.undoStack = [];
    previousGame = null;
    gameStarted = true;
    currentDealCounted = true;
    prefs.difficulty = game.difficulty;
    savePrefs();

    showScreen("game");
    dragController.clearSelection();
    dragController.disabled = false;
    view.render({ animate: false });
    view.fadeIn();
    updateHud();
    startTimer(saved.elapsed);
    persist();
    toast("Saved game restored");
    return;
  }

  const seed = saved
    ? {
        state: saved.game.snapshot(),
        difficulty: saved.game.difficulty,
        elapsed: saved.elapsed,
      }
    : null;

  gameStarted = true;
  showScreen("game");
  startNewGame({
    difficulty: difficulty ?? prefs.difficulty,
    remember: false,
    previous: seed,
  });
}

/* ------------------------------------------------------------
   HUD + render
   ------------------------------------------------------------ */

function updateHud() {
  els.score.textContent = String(game.score);
  els.moves.textContent = String(game.moves);
  els.undo.disabled = busy || finishing || !(game.canUndo || previousGame);
  els.autoFinish.disabled = busy || finishing || !game.canAutoFinish();
  els.hint.disabled = busy || finishing;
  syncDealInputs();
}

function refresh({ flipIds = [], ignore = new Set(), animateMoves = true } = {}) {
  view.clearHint();
  view.render({ flipIds, ignore, animate: animateMoves });
  updateHud();
}

function toast(message, duration = 1900) {
  els.toast.textContent = message;
  els.toast.classList.add("is-visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => els.toast.classList.remove("is-visible"), duration);
}

/* ------------------------------------------------------------
   Game actions
   ------------------------------------------------------------ */

function startNewGame({ difficulty = prefs.difficulty, remember = true, previous } = {}) {
  // Keep exactly one deal to step back to, so an accidental shuffle is
  // recoverable. A finished game is not worth restoring.
  if (remember) {
    previousGame = game.isWon()
      ? null
      : {
          state: game.snapshot(),
          difficulty: game.difficulty,
          elapsed: timerSeconds(),
        };
  } else if (previous !== undefined) {
    previousGame = previous;
  } else {
    previousGame = null;
  }

  epoch += 1;
  busy = false;
  finishing = false;
  currentDealCounted = false;

  if (dragController) {
    dragController.disabled = false;
    dragController.clearSelection();
  }

  view.clearEffects();
  view.clearHint();
  hideWin();

  game.newGame({ difficulty });
  prefs.difficulty = game.difficulty;
  savePrefs();
  recordPlay();

  view.render({ animate: false });
  view.dealIn();
  updateHud();
  startTimer(0);
  persist();
}

function drawFromStock() {
  if (screen !== "game" || busy || finishing) return;

  dragController?.clearSelection();
  const result = game.draw();
  if (!result.ok) {
    if (result.reason === "passes") {
      sound.play("putback");
      toast("No passes left");
    }
    return;
  }

  sound.play("flip");
  refresh({ flipIds: result.cards ? result.cards.map((card) => card.id) : [] });
  if (result.type === "recycle") view.shuffleIn();
  persist();
}

function undo() {
  if (screen !== "game" || busy || finishing) return;
  dragController?.clearSelection();

  if (game.undo()) {
    sound.play("undo");
    refresh();
    persist();
    return;
  }

  if (!previousGame) return;

  sound.play("undo");
  const session = previousGame;
  previousGame = null;
  epoch += 1;

  if (currentDealCounted) {
    stats.played = Math.max(0, stats.played - 1);
    saveStats();
    renderStats();
  }
  currentDealCounted = true;

  hideWin();
  view.clearEffects();
  view.clearHint();
  game.state = session.state;
  game.difficulty = session.difficulty;
  game.undoStack = [];
  prefs.difficulty = game.difficulty;
  savePrefs();
  view.render({ animate: false });
  view.fadeIn();
  startTimer(session.elapsed);
  dragController.disabled = false;
  updateHud();
  persist();
  toast("Back to your previous game");
}

function useHint() {
  if (screen !== "game" || busy || finishing || !els.win.hidden) return;

  dragController?.clearSelection();
  const hint = game.findHint();

  if (!hint) {
    view.clearHint();
    sound.play("lose");
    toast("No moves available. Try Undo or a new game.");
    return;
  }

  sound.play("hint");
  view.showHint(hint);
  toast(describeHint(hint), 2800);
}

function describeHint(hint) {
  if (hint.type === "draw") return "No useful moves — draw from the stock.";
  if (hint.type === "recycle") return "No useful moves — recycle the waste.";

  const card = hint.cards[0];
  const name = cardName(card);

  if (hint.target.type === "foundation") {
    return `Send ${name} to the foundation.`;
  }

  const top = game.tableau[hint.target.col].at(-1);
  const subject =
    hint.cards.length > 1 ? `Move the run starting with ${name}` : `Play ${name}`;
  const from =
    hint.source.type === "reserve"
      ? " from the reserve"
      : hint.source.type === "waste"
        ? " from the waste"
        : "";

  if (top) return `${subject}${from} onto ${cardName(top)}.`;
  return `${subject}${from} onto the empty column.`;
}

function cardCompletedSet(result) {
  const card = result.cards?.at(-1);
  if (!card) return false;
  return game.foundations.some(
    (pile) => pile.length === 13 && pile.at(-1)?.id === card.id,
  );
}

function onMove(result) {
  sound.play(cardCompletedSet(result) ? "complete" : "fit");
  if (result.flipped) sound.play("flip", 130);

  refresh({
    flipIds: result.flipped ? [result.flipped.id] : [],
    ignore: result.draggedIds,
  });
  persist();
  void checkWin();
}

function onAuto(result) {
  sound.play(cardCompletedSet(result) ? "complete" : "auto");
  if (result.flipped) sound.play("flip", 130);

  refresh({ flipIds: result.flipped ? [result.flipped.id] : [] });
  persist();
  void checkWin();
}

/* ------------------------------------------------------------
   Auto-finish + victory
   ------------------------------------------------------------ */

async function autoFinish() {
  if (screen !== "game" || busy || finishing || !game.canAutoFinish()) return;

  const token = epoch;
  busy = true;
  dragController.disabled = true;
  dragController.clearSelection();
  updateHud();

  while (token === epoch && game.canAutoFinish()) {
    const result = game.autoFinishStep();
    if (!result) break;
    sound.play(cardCompletedSet(result) ? "complete" : "auto");
    refresh({ flipIds: result.flipped ? [result.flipped.id] : [] });
    persist();
    await wait(AUTO_FINISH_STEP_MS);
  }

  if (token !== epoch) return;

  busy = false;
  dragController.disabled = game.isWon();
  updateHud();

  if (game.isWon()) await checkWin();
  else toast("No cards can move to the foundations");
}

async function checkWin() {
  if (!game.isWon() || finishing) return;

  const token = epoch;
  finishing = true;
  dragController.disabled = true;
  dragController.clearSelection();
  pauseTimer();
  updateHud();
  const isRecord = recordWin();
  persist();
  renderStats();
  sound.play("win");

  // Let the winning card's FLIP settle before cloning the foundations.
  await wait(240);
  if (token !== epoch) return;

  await view.winCascade();

  if (token !== epoch) return;

  showWin(isRecord);
  finishing = false;
  updateHud();
}

function showWin(record = false) {
  els.releaseNotes.hidePopover();
  closeAllModals({ focus: false, resume: false });
  view.clearHint();
  els.winScore.textContent = String(game.score);
  els.winTime.textContent = els.time.textContent;
  els.winMoves.textContent = String(game.moves);
  els.win.hidden = false;

  if (record) sound.play("record", 420);

  animate(els.win, { opacity: [0, 1] }, { duration: 0.3, ease: "easeOut" });
  animate(
    els.winPanel,
    { scale: [0.93, 1], y: [24, 0], opacity: [0, 1] },
    { type: "spring", stiffness: 250, damping: 24, delay: 0.06 },
  );
  animate(
    els.winSeal,
    { scale: [0.6, 1], rotate: [-18, 0], opacity: [0, 1] },
    { type: "spring", stiffness: 260, damping: 20, delay: 0.16 },
  );

  els.winNewGame.focus({ preventScroll: true });
}

function hideWin() {
  els.win.hidden = true;
  els.win.style.opacity = "";
  els.winPanel.style.transform = "";
  els.winPanel.style.opacity = "";
  els.winSeal.style.transform = "";
  els.winSeal.style.opacity = "";
}

/* ------------------------------------------------------------
   Modals
   ------------------------------------------------------------ */

function isAnyModalOpen() {
  return modalPairs.some(([overlay]) => !overlay.hidden);
}

function openModal(overlay, panel, focusEl) {
  if (!overlay.hidden) return;
  els.releaseNotes.hidePopover();

  closeAllModals({ focus: false, resume: false });
  if (screen === "game") pauseTimer();

  overlayOpener = document.activeElement;
  overlay.hidden = false;

  animate(overlay, { opacity: [0, 1] }, { duration: 0.25, ease: "easeOut" });
  animate(
    panel,
    { scale: [0.94, 1], y: [20, 0], opacity: [0, 1] },
    { type: "spring", stiffness: 260, damping: 26 },
  );

  focusEl?.focus({ preventScroll: true });
}

function closeModal(overlay, panel, { focus = true } = {}) {
  if (overlay.hidden) return;

  overlay.hidden = true;
  overlay.style.opacity = "";
  panel.style.transform = "";
  panel.style.opacity = "";
  if (overlay === els.stats) disarmReset();

  if (focus && overlayOpener instanceof HTMLElement) {
    overlayOpener.focus({ preventScroll: true });
  }
  overlayOpener = null;

  if (screen === "game" && gameStarted && !game.isWon() && els.win.hidden) {
    resumeTimer();
  }
}

function closeAllModals({ focus = false, resume = true } = {}) {
  let closed = false;

  for (const [overlay, panel] of modalPairs) {
    if (overlay.hidden) continue;

    overlay.hidden = true;
    overlay.style.opacity = "";
    panel.style.transform = "";
    panel.style.opacity = "";
    if (overlay === els.stats) disarmReset();
    closed = true;
  }

  if (!closed) return;

  if (focus && overlayOpener instanceof HTMLElement) {
    overlayOpener.focus({ preventScroll: true });
  }
  overlayOpener = null;

  if (resume && screen === "game" && gameStarted && !game.isWon() && els.win.hidden) {
    resumeTimer();
  }
}

function wireModal(overlay, panel) {
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay || event.target.closest("[data-close]")) {
      closeModal(overlay, panel);
    }
  });
}

function openStats() {
  renderStats();
  openModal(els.stats, els.statsPanel, els.statsDone);
}

function openSettings() {
  syncDealInputs();
  els.settingsNote.textContent =
    screen === "game"
      ? "Changing the deal starts a new table right away."
      : "The deal applies to your next game.";
  openModal(els.settings, els.settingsPanel, els.settingsDone);
}

function openRules() {
  els.rulesPanel.scrollTop = 0;
  openModal(els.rules, els.rulesPanel, els.rulesDone);
}

function openDeal() {
  const difficulty = screen === "game" ? game.difficulty : prefs.difficulty;

  for (const input of els.dealDifficultyInputs) {
    input.checked = input.value === difficulty;
  }

  els.dealNote.textContent =
    screen === "game"
      ? "This deal replaces the current table."
      : "Difficulty sets how many cards the stock turns.";
  openModal(els.deal, els.dealPanel, els.dealStart);
}

function confirmDeal() {
  const difficulty = els.dealDifficultyInputs.find((input) => input.checked)?.value ?? "easy";
  const inGame = screen === "game";

  closeAllModals({ focus: false, resume: false });

  if (inGame) {
    startNewGame({ difficulty });
  } else {
    startGame({ difficulty });
  }

  toast(`New deal · ${dealSummary(difficulty)}`);
}

function applyDeal(next, restart) {
  if (next.difficulty !== undefined) {
    prefs.difficulty = DIFFICULTIES.includes(next.difficulty) ? next.difficulty : "easy";
  }
  savePrefs();

  if (screen === "game" && restart) {
    closeAllModals({ focus: false, resume: false });
    startNewGame({ difficulty: prefs.difficulty });
    toast(`New deal · ${dealSummary(prefs.difficulty)}`);
    return;
  }

  syncDealInputs();
}

function quit() {
  renderStats();
  openModal(els.farewell, els.farewellPanel, els.farewellBack);
}

/* ------------------------------------------------------------
   Wiring
   ------------------------------------------------------------ */

function initTable() {
  dragController = new DragController({
    game,
    table: view.table,
    layer: view.layer,
    onMove,
    onAuto,
    onInvalid(el) {
      sound.play("putback");
      view.shake(el);
    },
    onPick() {
      sound.play("pick");
    },
    onPutback() {
      sound.play("putback");
    },
  });

  dragController.attach();

  els.stock.addEventListener("click", drawFromStock);
  els.stock.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      drawFromStock();
    }
  });

  els.undo.addEventListener("click", undo);
  els.hint.addEventListener("click", useHint);
  els.autoFinish.addEventListener("click", () => void autoFinish());
  els.newGame.addEventListener("click", openDeal);
  els.dealStart.addEventListener("click", confirmDeal);
  els.menu.addEventListener("click", goHome);
  els.winNewGame.addEventListener("click", () => startNewGame());
  els.winHome.addEventListener("click", goHome);

  els.help.addEventListener("click", openRules);
  els.gameSettings.addEventListener("click", openSettings);
  els.homeRules.addEventListener("click", openRules);
  els.homeStats.addEventListener("click", openStats);
  els.homeSettings.addEventListener("click", openSettings);
  els.homeQuit.addEventListener("click", quit);
  els.startGame.addEventListener("click", openDeal);
  els.homeContinue.addEventListener("click", () => startGame({ continueSaved: true }));
  els.farewellBack.addEventListener("click", () => closeAllModals({ focus: true }));

  for (const upgrade of RELEASE_UPGRADES) {
    const item = document.createElement("li");
    item.textContent = upgrade;
    els.releaseNotesList.append(item);
  }

  let releaseNotesTimer;
  const hideReleaseNotesSoon = () => {
    clearTimeout(releaseNotesTimer);
    releaseNotesTimer = setTimeout(() => {
      if (!els.versionTriggers.some((trigger) => trigger.matches(":focus-visible"))) {
        els.releaseNotes.hidePopover();
      }
    }, 150);
  };
  for (const trigger of els.versionTriggers) {
    const positionReleaseNotes = () => {
      const rect = trigger.getBoundingClientRect();
      els.releaseNotes.style.left = `${rect.left}px`;
      els.releaseNotes.style.bottom = `${window.innerHeight - rect.top + 8}px`;
    };
    trigger.addEventListener("pointerenter", (event) => {
      if (event.pointerType === "touch") return;
      clearTimeout(releaseNotesTimer);
      positionReleaseNotes();
      els.releaseNotes.showPopover();
    });
    trigger.addEventListener("pointerleave", (event) => {
      if (event.pointerType !== "touch") hideReleaseNotesSoon();
    });
    trigger.addEventListener("click", () => {
      clearTimeout(releaseNotesTimer);
      positionReleaseNotes();
    });
    trigger.addEventListener("focus", () => {
      clearTimeout(releaseNotesTimer);
      positionReleaseNotes();
      if (trigger.matches(":focus-visible")) els.releaseNotes.showPopover();
    });
    trigger.addEventListener("blur", hideReleaseNotesSoon);
  }
  els.releaseNotes.addEventListener("pointerenter", () => clearTimeout(releaseNotesTimer));
  els.releaseNotes.addEventListener("pointerleave", hideReleaseNotesSoon);

  for (const [overlay, panel] of modalPairs) wireModal(overlay, panel);

  els.statsReset.addEventListener("click", () => {
    if (!resetArmed) {
      resetArmed = true;
      els.statsReset.classList.add("is-armed");
      els.statsReset.textContent = "Tap again to reset";
      resetTimer = window.setTimeout(disarmReset, 3200);
      return;
    }
    resetStats();
  });

  for (const input of els.settingsDifficultyInputs) {
    input.addEventListener("change", (event) => {
      if (event.target.checked) {
        applyDeal({ difficulty: event.target.value }, screen === "game");
      }
    });
  }

  els.settingsSound.addEventListener("change", (event) => {
    prefs.sound = event.target.checked;
    sound.setEnabled(prefs.sound);
    savePrefs();
    if (prefs.sound) sound.play("click");
  });

  const choiceInputs = [
    ...els.dealDifficultyInputs,
    ...els.settingsDifficultyInputs,
  ];
  for (const input of choiceInputs) {
    input.addEventListener("change", () => {
      if (input.checked) sound.play("click");
    });
  }

  document.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button === els.undo || button === els.hint) return;
    sound.play("click");
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (isAnyModalOpen()) {
        closeAllModals({ focus: true });
        return;
      }
      if (!els.win.hidden) {
        goHome();
        return;
      }
    }

    const undoShortcut =
      (event.ctrlKey || event.metaKey) &&
      !event.shiftKey &&
      event.key.toLowerCase() === "z";

    if (undoShortcut && screen === "game" && els.win.hidden && !isAnyModalOpen()) {
      event.preventDefault();
      undo();
    }
  });

  window.addEventListener("resize", () => {
    els.releaseNotes.hidePopover();
    fitStage();
    if (screen === "game") view.layout();
  });
  window.addEventListener("pagehide", () => {
    if (screen === "game") persist();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (screen === "game") {
        pauseTimer();
        persist();
      }
    } else if (
      screen === "game" &&
      gameStarted &&
      !game.isWon() &&
      els.win.hidden &&
      !isAnyModalOpen()
    ) {
      resumeTimer();
    }
  });

  fitStage();
  renderStats();
  syncDealInputs();
  document.body.dataset.screen = screen;
  void runPreloader();
}

if (document.readyState === "loading") {
  window.addEventListener("DOMContentLoaded", initTable, { once: true });
} else {
  initTable();
}

import { cardName } from "./deck.js";
import { animate, stagger } from "./motion.js";

const TABLEAU_FACE_UP_FAN = 0.3;
const TABLEAU_FACE_DOWN_FAN = 0.14;
const WASTE_FAN = 0.17;
/* The reserve is a side stack: every card shows its edge, top card face up
   at the bottom of the run. */
const RESERVE_FAN = 0.2;
const FACE_SUIT_ROW = { D: 0, H: 1, S: 2, C: 3 };

export class View {
  constructor(game) {
    this.game = game;
    this.table = document.getElementById("table");
    this.tableauEl = document.getElementById("tableau");
    this.hintEl = document.querySelector(".table__hint");
    this.dockEl = document.querySelector(".dock-row");
    this.stockEl = document.getElementById("stock");
    this.stockPassesEl = document.getElementById("stock-passes");
    this.stockPassesCountEl = document.getElementById("stock-passes-count");
    this.wasteEl = document.getElementById("waste");
    this.reserveEl = document.getElementById("reserve");
    this.foundationEls = [...document.querySelectorAll('[data-drop="foundation"]')];
    this.columnEls = [...document.querySelectorAll('[data-drop="tableau"]')];
    this.layer = document.getElementById("drag-layer");
    this.effects = new Set();
    this.hintTimer = null;
    this.hintGhosts = new Set();
    this.previewTimers = [];
    this.fanSpace = 0;
    this.fanSpaceScaled = 0;
    this.stageScale = 1;
  }

  /* ------------------------------------------------------------
     Rendering
     ------------------------------------------------------------ */

  render({ flipIds = [], ignore = new Set(), animate: animateMoves = true } = {}) {
    this.clearHint();
    const previous = animateMoves ? this.captureRects() : null;

    this.paint();
    this.layout();

    if (!previous) return;

    this.animateMoves(previous, new Set(ignore));
    if (flipIds.length) this.animateFlips(flipIds);
    if (ignore.size) this.popCards(ignore);
  }

  paint() {
    const { stock, waste, reserve, foundations, tableau } = this.game.state;

    this.paintStock(stock);
    this.paintWaste(waste);
    this.paintReserve(reserve);
    this.paintFoundations(foundations);
    this.paintTableau(tableau);
  }

  paintStock(cards) {
    const fragment = document.createDocumentFragment();
    for (const card of cards) {
      fragment.append(this.createCard(card, { pile: "stock" }));
    }
    this.stockEl.replaceChildren(fragment);
    if (this.stockPassesEl) this.stockEl.append(this.stockPassesEl);

    const wasteCount = this.game.waste.length;
    const maxPasses = this.game.maxPasses;
    const canRecycle = this.game.canRecycle();
    const locked = cards.length === 0 && wasteCount > 0 && !canRecycle;

    this.stockEl.classList.toggle("is-empty", cards.length === 0);
    this.stockEl.classList.toggle("has-cards", cards.length > 0);
    this.stockEl.classList.toggle("is-locked", locked);

    if (this.stockPassesEl) {
      const limited = maxPasses !== null;
      this.stockPassesEl.hidden = !limited;
      if (limited) {
        this.stockPassesCountEl.textContent = `${this.game.state.passes}/${maxPasses}`;
        this.stockPassesEl.classList.toggle("is-spent", locked);
      }
    }

    const passNote = maxPasses === null ? "" : ` Pass ${this.game.state.passes} of ${maxPasses}.`;
    this.stockEl.setAttribute(
      "aria-label",
      cards.length > 0
        ? `Stock pile, ${cards.length} cards. Click to draw.${passNote}`
        : wasteCount > 0
          ? `Stock empty. ${canRecycle ? "Click to recycle the waste pile." : "No passes left."}`
          : "Stock and waste piles are empty.",
    );
  }

  paintWaste(cards) {
    const fragment = document.createDocumentFragment();
    const fanStart = Math.max(0, cards.length - 3);

    cards.forEach((card, index) => {
      const el = this.createCard(card, {
        pile: "waste",
        pickable: index === cards.length - 1,
      });
      el.style.setProperty("--fan", String(Math.max(0, index - fanStart)));
      fragment.append(el);
    });

    this.wasteEl.replaceChildren(fragment);
    const top = cards.at(-1);
    this.wasteEl.setAttribute(
      "aria-label",
      top ? `Waste pile, ${cardName(top)} on top.` : "Waste pile, empty.",
    );
  }

  paintReserve(cards) {
    const fragment = document.createDocumentFragment();

    cards.forEach((card, index) => {
      const el = this.createCard(card, {
        pile: "reserve",
        pickable: index === cards.length - 1,
      });
      el.style.setProperty("--stack", String(index * RESERVE_FAN));
      fragment.append(el);
    });

    this.reserveEl.replaceChildren(fragment);
    this.reserveEl.classList.toggle("is-empty", cards.length === 0);

    const top = cards.at(-1);
    this.reserveEl.setAttribute(
      "aria-label",
      top
        ? `Reserve pile, ${cards.length} cards, ${cardName(top)} on top.`
        : "Reserve pile, empty.",
    );
  }

  paintFoundations(foundations) {
    this.foundationEls.forEach((el, index) => {
      const cards = foundations[index];
      const fragment = document.createDocumentFragment();

      cards.forEach((card, position) => {
        fragment.append(
          this.createCard(card, {
            pile: "foundation",
            foundation: index,
            pickable: position === cards.length - 1,
          }),
        );
      });

      el.replaceChildren(fragment);
      el.classList.toggle("is-empty", cards.length === 0);

      const top = cards.at(-1);
      el.setAttribute(
        "aria-label",
        top ? `Foundation ${index + 1}, ${cardName(top)} on top.` : `Foundation ${index + 1}, empty.`,
      );
    });
  }

  paintTableau(tableau) {
    this.columnEls.forEach((el, col) => {
      const pile = tableau[col];
      const fragment = document.createDocumentFragment();
      let offset = 0;

      pile.forEach((card, position) => {
        const cardEl = this.createCard(card, {
          pile: "tableau",
          col,
          position,
          pickable: card.faceUp,
        });
        cardEl.style.setProperty("--stack", String(offset));
        offset += card.faceUp ? TABLEAU_FACE_UP_FAN : TABLEAU_FACE_DOWN_FAN;
        fragment.append(cardEl);
      });

      el.replaceChildren(fragment);
      el.classList.toggle("is-empty", pile.length === 0);
      el.setAttribute(
        "aria-label",
        pile.length === 0
          ? `Column ${col + 1}, empty.`
          : `Column ${col + 1}, ${pile.length} cards, ${cardName(pile.at(-1))} on top.`,
      );
    });
  }

  createCard(card, meta) {
    const el = document.createElement("div");
    el.className = ["card", card.faceUp ? "is-up" : "is-down", meta.pickable ? "is-pickable" : ""]
      .filter(Boolean)
      .join(" ");
    el.dataset.cardId = card.id;
    el.dataset.pile = meta.pile;
    el.setAttribute("role", "img");
    el.setAttribute("aria-label", card.faceUp ? cardName(card) : "Face-down card");

    if (meta.pile === "tableau") {
      el.dataset.col = String(meta.col);
      el.dataset.position = String(meta.position);
    }

    if (meta.pile === "foundation") {
      el.dataset.foundation = String(meta.foundation);
    }

    const inner = document.createElement("div");
    inner.className = "card__inner";

    const front = document.createElement("div");
    front.className = "card__face card__face--front";
    front.style.backgroundPosition = `${((card.rank - 1) / 12) * 100}% ${
      (FACE_SUIT_ROW[card.suit] / 3) * 100
    }%`;

    const back = document.createElement("div");
    back.className = "card__face card__face--back";
    back.setAttribute("aria-hidden", "true");

    inner.append(front, back);
    el.append(inner);
    return el;
  }

  /* ------------------------------------------------------------
     Layout
     ------------------------------------------------------------ */

  layout() {
    const app = this.table.closest(".app");
    const dockH = this.dockEl ? this.dockEl.offsetHeight : 0;
    const appGap = app ? parseFloat(getComputedStyle(app).rowGap) || 0 : 0;

    if (app && dockH) app.style.paddingBottom = `${dockH + appGap}px`;

    // Rects are in screen pixels; the canvas transform scales them to design pixels.
    const scale = this.stageScale || 1;
    const tableGap = parseFloat(getComputedStyle(this.table).rowGap) || 0;
    const hintH = this.hintEl ? this.hintEl.offsetHeight : 0;
    const appBottom = app ? app.getBoundingClientRect().bottom / scale : window.innerHeight / scale;
    const tableauTop = this.tableauEl.getBoundingClientRect().top / scale;
    const available = appBottom - dockH - appGap - hintH - tableGap - tableauTop;
    this.fanSpace = available;
    this.fanSpaceScaled = available * scale;

    // Columns and the reserve stack share the space below the top row, so the
    // tall side stack fans out until it fits and then stops shrinking.
    for (const pile of [...this.columnEls, this.reserveEl]) {
      if (!pile) continue;
      const cards = pile.querySelectorAll(".card");
      if (cards.length === 0) {
        pile.style.height = "";
        pile.style.removeProperty("--fan-scale");
        continue;
      }
      const last = cards[cards.length - 1];
      const cardH = last.offsetHeight;
      const units = Number(last.style.getPropertyValue("--stack")) || 0;
      const fanScale = this.fanScaleFor(units, cardH);

      if (fanScale < 1) pile.style.setProperty("--fan-scale", fanScale.toFixed(4));
      else pile.style.removeProperty("--fan-scale");
      pile.style.height = `${cardH + units * cardH * fanScale}px`;
    }
  }

  fanScaleFor(units, cardH, space = this.fanSpace) {
    if (!(space > 0) || !(units > 0) || cardH + units * cardH <= space) {
      return 1;
    }
    return Math.max(0.05, (space - cardH) / (units * cardH));
  }

  /* ------------------------------------------------------------
     Animations
     ------------------------------------------------------------ */

  captureRects() {
    const rects = new Map();
    for (const el of this.table.querySelectorAll(".card[data-card-id]")) {
      rects.set(el.dataset.cardId, el.getBoundingClientRect());
    }
    return rects;
  }

  findCard(id) {
    return this.table.querySelector(`.card[data-card-id="${id}"]`);
  }

  animateMoves(previous, ignore) {
    for (const el of this.table.querySelectorAll(".card[data-card-id]")) {
      const id = el.dataset.cardId;
      if (ignore.has(id)) continue;

      const before = previous.get(id);
      if (!before) continue;

      const after = el.getBoundingClientRect();
      const dx = before.left - after.left;
      const dy = before.top - after.top;

      if (Math.hypot(dx, dy) < 0.75) continue;

      el.classList.add("is-lifting");
      const controls = animate(
        el,
        { x: [dx, 0], y: [dy, 0], rotate: [dx === 0 ? 0 : (dx > 0 ? 1.4 : -1.4), 0] },
        { type: "spring", stiffness: 430, damping: 33, mass: 0.85 },
      );

      controls.finished?.then(() => {
        if (!el.isConnected) return;
        el.classList.remove("is-lifting");
        el.style.transform = "";
      });
      window.setTimeout(() => {
        if (!el.isConnected) return;
        el.classList.remove("is-lifting");
        el.style.transform = "";
      }, 800);
    }
  }

  animateFlips(ids) {
    const delayFor = stagger(0.07);

    ids.forEach((id, index) => {
      const el = this.findCard(id);
      if (!el) return;
      const inner = el.querySelector(".card__inner");
      animate(
        inner,
        { rotateY: [180, 0] },
        {
          type: "spring",
          stiffness: 300,
          damping: 27,
          mass: 0.8,
          delay: delayFor(index, ids.length) + 0.08,
        },
      );
    });
  }

  popCards(ids) {
    for (const id of ids) {
      const el = this.findCard(id);
      if (!el) continue;
      animate(el, { scale: [0.94, 1] }, { type: "spring", stiffness: 480, damping: 28 });
    }
  }

  dealIn() {
    const stockRect = this.stockEl.getBoundingClientRect();

    // Fly every dealt card in from the stock: foundations, reserve and the
    // tableau, in DOM order, like a hand coming off the deck.
    const cards = [...this.table.querySelectorAll(".card")]
      .filter((el) => !el.closest(".pile--stock"))
      .map((el) => {
        const rect = el.getBoundingClientRect();
        return {
          el,
          dx: stockRect.left - rect.left,
          dy: stockRect.top - rect.top,
        };
      });

    if (cards.length === 0) return;

    const delayFor = stagger(0.032);

    cards.forEach(({ el, dx, dy }, index) => {
      const delay = delayFor(index, cards.length);
      const inner = el.classList.contains("is-up")
        ? el.querySelector(".card__inner")
        : null;

      if (inner) {
        // Turn the card over just as it settles, not while it is flying.
        inner.style.transform = "rotateY(180deg)";
        animate(
          inner,
          { rotateY: [180, 0] },
          {
            type: "spring",
            stiffness: 280,
            damping: 24,
            mass: 0.75,
            delay: delay + 0.3,
          },
        );
        // Guarantee the card ends face-up even if animations are interrupted.
        window.setTimeout(() => {
          if (inner.isConnected) inner.style.transform = "";
        }, (delay + 0.95) * 1000);
      }

      el.style.opacity = "0";
      const controls = animate(
        el,
        {
          x: [dx, dx * 0.52, 0],
          y: [dy, dy * 0.52 - 26, 0],
          rotate: [-13, 0],
          opacity: [0, 1, 1],
        },
        { duration: 0.56, ease: [0.16, 0.84, 0.32, 1], delay },
      );

      controls.finished?.then(() => {
        if (!el.isConnected) return;
        el.style.opacity = "";
        el.style.transform = "";
      });

      // Belt and braces: clear the inline flight styles even if the animation
      // promise is interrupted by a re-render.
      window.setTimeout(() => {
        if (!el.isConnected) return;
        el.style.opacity = "";
        el.style.transform = "";
      }, (delay + 0.8) * 1000);
    });

    animate(this.stockEl, { opacity: [0, 1] }, { duration: 0.35 });
  }

  /** Riffle the rebuilt stock when the waste is recycled. */
  shuffleIn() {
    const cards = [...this.stockEl.querySelectorAll(".card")];
    if (cards.length === 0) return;
    const delayFor = stagger(0.014);

    cards.forEach((el, index) => {
      el.style.opacity = "0";
      const controls = animate(
        el,
        { opacity: [0, 1], y: [-10, 0], rotate: [-4, 0] },
        { duration: 0.28, ease: "easeOut", delay: delayFor(index, cards.length) },
      );
      const clear = () => {
        if (!el.isConnected) return;
        el.style.opacity = "";
        el.style.transform = "";
      };
      controls.finished?.then(clear);
      window.setTimeout(clear, 600);
    });
  }

  /** Fade a restored table in without re-dealing every card. */
  fadeIn() {
    const cards = [...this.table.querySelectorAll(".card[data-card-id]")];
    if (cards.length === 0) return;
    const delayFor = stagger(0.005);

    cards.forEach((el, index) => {
      el.style.opacity = "0";
      const controls = animate(
        el,
        { opacity: [0, 1], y: [6, 0] },
        { duration: 0.3, ease: "easeOut", delay: delayFor(index, cards.length) },
      );
      const clear = () => {
        if (!el.isConnected) return;
        el.style.opacity = "";
        el.style.transform = "";
      };
      controls.finished?.then(clear);
      window.setTimeout(clear, 600);
    });
  }

  /**
   * Victory flourish: fan every foundation card out into a 4x13 spread on
   * cloned cards so the real piles (and any running FLIP animation) are left
   * untouched. Resolves once the spread has settled so the win panel can open.
   */
  async winCascade() {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const entries = [];
    this.foundationEls.forEach((pileEl, suit) => {
      [...pileEl.querySelectorAll(".card")].forEach((el, index) => {
        entries.push({ el, suit, rank: index + 1 });
      });
    });

    if (entries.length === 0) return;

    const tableRect = this.table.getBoundingClientRect();
    const { width: cardW, height: cardH } = entries[0].el.getBoundingClientRect();
    const colStep = (tableRect.width - cardW) / 12;
    const rowStep = cardH * 1.02;
    const startX = tableRect.left + (tableRect.width - (cardW + colStep * 12)) / 2;
    const startY = tableRect.top + cardH * 1.4;
    const delayFor = stagger(0.01);

    const ordered = [...entries].sort((a, b) => a.suit - b.suit || a.rank - b.rank);
    const flights = ordered.map(({ el, suit, rank }, index) => {
      const rect = el.getBoundingClientRect();
      const clone = el.cloneNode(true);
      clone.removeAttribute("data-card-id");
      clone.classList.add("is-celebrating");
      clone.style.position = "fixed";
      clone.style.left = `${rect.left}px`;
      clone.style.top = `${rect.top}px`;
      clone.style.width = `${rect.width}px`;
      clone.style.height = `${rect.height}px`;
      clone.style.zIndex = String(20 + rank);
      this.layer.append(clone);
      this.effects.add(clone);

      const dx = startX + colStep * (rank - 1) - rect.left;
      const dy = startY + rowStep * suit - rect.top;

      const controls = animate(
        clone,
        {
          x: [0, dx],
          y: [0, dy],
          rotate: [0, (rank - 7) * 0.9],
        },
        {
          type: "spring",
          stiffness: 230,
          damping: 23,
          mass: 0.8,
          delay: delayFor(index, ordered.length),
        },
      );

      return controls.finished ?? Promise.resolve();
    });

    await Promise.allSettled(flights);
    await new Promise((resolve) => window.setTimeout(resolve, 280));
    this.clearEffects();
  }

  clearEffects() {
    for (const clone of this.effects) clone.remove();
    this.effects.clear();
  }

  /* ------------------------------------------------------------
     Hints
     ------------------------------------------------------------ */

  showHint(hint) {
    this.clearHint();

    if (hint.type === "draw" || hint.type === "recycle") {
      this.stockEl.classList.add("is-hint-target");
      this.hintTimer = window.setTimeout(() => this.clearHint(), 2400);
      return;
    }

    if (hint.type !== "move") return;

    const sourceEl = this.hintSourceElement(hint.source);
    const targetEl = this.hintTargetElement(hint.target);

    if (sourceEl) {
      sourceEl.classList.add("is-hint");
      animate(
        sourceEl,
        { y: [0, -7, 0] },
        { duration: 0.55, ease: "easeInOut" },
      );
    }

    if (targetEl) targetEl.classList.add("is-hint-target");
    this.previewMove(hint, targetEl);
    this.hintTimer = window.setTimeout(() => this.clearHint(), 2400);
  }

  /** Fly a ghost of the hinted cards to their destination, then return them. */
  previewMove(hint, targetEl) {
    const sourceCards = this.hintSourceCards(hint.source);
    if (!targetEl || sourceCards.length === 0) return;

    const targetRect = targetEl.getBoundingClientRect();
    const cardH = sourceCards[0].getBoundingClientRect().height;
    const isTableau = targetEl.classList.contains("column");
    const targetCards = targetEl.querySelectorAll(".card");
    let destTop = targetRect.top;
    let destStep = 0;

    if (isTableau) {
      const last = targetCards[targetCards.length - 1];
      const baseUnits = last
        ? (Number(last.style.getPropertyValue("--stack")) || 0) +
          (last.classList.contains("is-up") ? TABLEAU_FACE_UP_FAN : TABLEAU_FACE_DOWN_FAN)
        : 0;
      const totalUnits = baseUnits + Math.max(0, sourceCards.length - 1) * TABLEAU_FACE_UP_FAN;
      const scale = this.fanScaleFor(totalUnits, cardH, this.fanSpaceScaled);
      destTop = targetRect.top + baseUnits * cardH * scale;
      destStep = TABLEAU_FACE_UP_FAN * cardH * scale;
    }

    const delayFor = stagger(0.02);
    const flights = sourceCards.map((cardEl, index) => {
      const rect = cardEl.getBoundingClientRect();
      const ghost = cardEl.cloneNode(true);
      ghost.removeAttribute("data-card-id");
      ghost.classList.remove("is-selected", "is-source", "is-lifting");
      ghost.classList.add("hint-ghost");
      Object.assign(ghost.style, {
        position: "fixed",
        left: `${rect.left}px`,
        top: `${rect.top}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
        transform: "translate3d(0, 0, 0)",
      });
      this.layer.append(ghost);
      this.hintGhosts.add(ghost);

      const dx = targetRect.left - rect.left;
      const dy = destTop + index * destStep - rect.top;
      animate(ghost, { x: [0, dx], y: [0, dy] }, {
        duration: 0.45,
        ease: "easeInOut",
        delay: delayFor(index, sourceCards.length),
      });
      return { ghost, dx, dy };
    });

    const arrival = 0.45 + delayFor(sourceCards.length - 1, sourceCards.length);
    this.previewTimers.push(
      window.setTimeout(() => {
        for (const { ghost, dx, dy } of flights) {
          if (!this.hintGhosts.has(ghost)) continue;
          animate(ghost, { x: [dx, 0], y: [dy, 0] }, {
            type: "spring",
            stiffness: 480,
            damping: 34,
          });
        }
        this.previewTimers.push(
          window.setTimeout(() => {
            for (const { ghost } of flights) {
              this.hintGhosts.delete(ghost);
              ghost.remove();
            }
          }, 600),
        );
      }, (arrival + 0.8) * 1000),
    );
  }

  clearHint() {
    window.clearTimeout(this.hintTimer);
    this.hintTimer = null;

    for (const timer of this.previewTimers) window.clearTimeout(timer);
    this.previewTimers = [];
    for (const ghost of this.hintGhosts) ghost.remove();
    this.hintGhosts.clear();

    for (const el of this.table.querySelectorAll(".is-hint, .is-hint-target")) {
      el.classList.remove("is-hint", "is-hint-target");
    }
  }

  hintSourceCards(source) {
    if (source.type === "waste") {
      const top = this.wasteEl.querySelector(".card:last-child");
      return top ? [top] : [];
    }
    if (source.type === "reserve") {
      const top = this.reserveEl?.querySelector(".card:last-child");
      return top ? [top] : [];
    }
    const column = this.columnEls[source.col];
    if (!column) return [];
    return [...column.querySelectorAll(".card")].filter(
      (el) => Number(el.dataset.position) >= source.index,
    );
  }

  hintSourceElement(source) {
    if (source.type === "waste") {
      return this.wasteEl.querySelector(".card:last-child");
    }
    if (source.type === "reserve") {
      return this.reserveEl?.querySelector(".card:last-child") ?? null;
    }
    const column = this.columnEls[source.col];
    return column?.querySelector(`.card[data-position="${source.index}"]`) ?? null;
  }

  hintTargetElement(target) {
    if (target.type === "tableau") return this.columnEls[target.col] ?? null;
    if (target.type === "foundation") return this.foundationEls[target.index] ?? null;
    return null;
  }

  shake(el) {
    if (!el) return;
    animate(el, { rotate: [0, -2.4, 2.4, 0] }, { duration: 0.3, ease: "easeInOut" });
  }
}

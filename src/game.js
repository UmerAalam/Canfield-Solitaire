import { createDeck, shuffle, colorOf, SUIT_BY_ID } from "./deck.js";

/** Casino scoring: $5 for every card placed on a foundation. */
export const FOUNDATION_SCORE = 5;

/**
 * Difficulty maps to how the stock is flipped. Canfield never limits tableau
 * play, so only the draw changes: Easy deals one card at a time, Medium
 * deals three, and Hard deals three with a single pass through the stock.
 */
export const DIFFICULTY_RULES = {
  easy: { drawMode: 1, passes: null },
  medium: { drawMode: 3, passes: null },
  hard: { drawMode: 3, passes: 1 },
};
export const DIFFICULTIES = Object.keys(DIFFICULTY_RULES);

const MAX_UNDO = 500;

function normalizeDifficulty(value) {
  return Object.hasOwn(DIFFICULTY_RULES, value) ? value : "easy";
}

function normalizeState(state) {
  const copy = structuredClone(state);
  if (!Number.isInteger(copy.passes) || copy.passes < 1) copy.passes = 1;
  return copy;
}

/** Ranks descend with an Ace-to-King wrap: A -> K -> Q -> ... -> A. */
export function prevRank(rank) {
  return rank === 1 ? 13 : rank - 1;
}

/** Ranks climb with a King-to-Ace wrap: K -> A -> 2 -> ... -> K. */
export function nextRank(rank) {
  return rank === 13 ? 1 : rank + 1;
}

/**
 * Pure Canfield rules engine. Holds no DOM references so the same code can
 * run in the browser and under Node's test runner.
 */
export class Game {
  constructor({ difficulty = "easy", deck = null, state = null } = {}) {
    this.undoStack = [];
    this.difficulty = normalizeDifficulty(difficulty);
    this.state = state ? normalizeState(state) : this.createState(deck);
  }

  /* ------------------------------------------------------------
     Setup
     ------------------------------------------------------------ */

  createState(deck = null) {
    const cards = (deck ?? shuffle(createDeck())).map((card) => ({
      ...card,
      faceUp: false,
    }));

    if (cards.length !== 52) {
      throw new Error("A deck must contain exactly 52 cards.");
    }

    // The first card dealt lands on a foundation and sets the lead rank;
    // every foundation then builds up by suit from that rank.
    const foundations = [[], [], [], []];
    const lead = cards[0];
    lead.faceUp = true;
    foundations[0].push(lead);

    const tableau = [[], [], [], []];
    let index = 1;
    for (let col = 0; col < 4; col += 1) {
      const card = cards[index];
      index += 1;
      card.faceUp = true;
      tableau[col].push(card);
    }

    const reserve = [];
    for (let i = 0; i < 13; i += 1) {
      const card = cards[index];
      index += 1;
      card.faceUp = i === 12;
      reserve.push(card);
    }

    return {
      stock: cards.slice(index),
      waste: [],
      reserve,
      foundations,
      tableau,
      score: 0,
      moves: 0,
      passes: 1,
    };
  }

  newGame({ difficulty = this.difficulty, deck = null } = {}) {
    this.difficulty = normalizeDifficulty(difficulty);
    this.state = this.createState(deck);
    this.undoStack = [];
  }

  static fromJSON(data) {
    if (!data || data.version !== 1 || !isValidState(data.state)) return null;
    return new Game({ difficulty: data.difficulty, state: data.state });
  }

  serialize() {
    return {
      version: 1,
      difficulty: this.difficulty,
      state: this.snapshot(),
    };
  }

  /* ------------------------------------------------------------
     Accessors
     ------------------------------------------------------------ */

  get stock() {
    return this.state.stock;
  }

  get waste() {
    return this.state.waste;
  }

  get reserve() {
    return this.state.reserve;
  }

  get foundations() {
    return this.state.foundations;
  }

  get tableau() {
    return this.state.tableau;
  }

  get score() {
    return this.state.score;
  }

  get moves() {
    return this.state.moves;
  }

  get drawMode() {
    return DIFFICULTY_RULES[this.difficulty].drawMode;
  }

  get maxPasses() {
    return DIFFICULTY_RULES[this.difficulty].passes;
  }

  canRecycle() {
    return this.maxPasses === null || this.state.passes < this.maxPasses;
  }

  get canUndo() {
    return this.undoStack.length > 0;
  }

  /** The rank every foundation starts from, set by the lead card. */
  leadRank() {
    for (const pile of this.state.foundations) {
      if (pile.length) return pile[0].rank;
    }
    return null;
  }

  suitOnFoundations(suit) {
    return this.state.foundations.some(
      (pile) => pile.length > 0 && pile[0].suit === suit,
    );
  }

  isWon() {
    return this.state.foundations.every((pile) => pile.length === 13);
  }

  /* ------------------------------------------------------------
     Undo
     ------------------------------------------------------------ */

  snapshot() {
    return structuredClone(this.state);
  }

  pushUndo() {
    this.undoStack.push(this.snapshot());
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
  }

  undo() {
    const previous = this.undoStack.pop();
    if (!previous) return false;
    this.state = previous;
    return true;
  }

  /* ------------------------------------------------------------
     Drawing
     ------------------------------------------------------------ */

  draw() {
    const state = this.state;

    if (state.stock.length === 0) {
      if (state.waste.length === 0) return { ok: false, reason: "empty" };
      if (!this.canRecycle()) return { ok: false, reason: "passes" };

      this.pushUndo();
      state.stock = state.waste.reverse().map((card) => ({ ...card, faceUp: false }));
      state.waste = [];
      state.passes += 1;
      state.moves += 1;
      const refilled = this.fillFromReserve();
      return { ok: true, type: "recycle", refilled };
    }

    this.pushUndo();
    const count = Math.min(this.drawMode, state.stock.length);
    const cards = [];

    for (let i = 0; i < count; i += 1) {
      const card = state.stock.pop();
      card.faceUp = true;
      state.waste.push(card);
      cards.push(card);
    }

    state.moves += 1;
    const refilled = this.fillFromReserve();
    return { ok: true, type: "draw", cards, refilled };
  }

  /* ------------------------------------------------------------
     Move validation
     ------------------------------------------------------------ */

  /**
   * Returns the cards that a drag would pick up, or null when the source is
   * not a legal movable unit. Tableau runs may be picked up from any
   * face-up card onward, even out of sequence.
   */
  getSourceCards(source) {
    if (!source) return null;

    if (source.type === "waste") {
      if (this.state.waste.length === 0) return null;
      return [this.state.waste[this.state.waste.length - 1]];
    }

    if (source.type === "reserve") {
      if (this.state.reserve.length === 0) return null;
      return [this.state.reserve[this.state.reserve.length - 1]];
    }

    if (source.type === "tableau") {
      const pile = this.state.tableau[source.col];
      if (!pile || source.index < 0 || source.index >= pile.length) return null;

      const run = pile.slice(source.index);
      if (!run.every((card) => card.faceUp)) return null;

      return run;
    }

    return null;
  }

  /**
   * Tableau builds downward in alternating colors, wrapping King onto Ace.
   * Empty piles take any movable card while the reserve is empty; when the
   * reserve still has cards, its top card is required to fill empties, so
   * dropping onto an empty pile is pointless but harmless.
   */
  canPlaceOnTableau(card, col) {
    const pile = this.state.tableau[col];
    if (!pile) return false;
    if (pile.length === 0) return true;

    const top = pile[pile.length - 1];
    return (
      top.faceUp &&
      prevRank(top.rank) === card.rank &&
      colorOf(top) !== colorOf(card)
    );
  }

  canPlaceOnFoundation(card, index) {
    const pile = this.state.foundations[index];
    if (!pile) return false;

    if (pile.length === 0) {
      return card.rank === this.leadRank() && !this.suitOnFoundations(card.suit);
    }

    const top = pile[pile.length - 1];
    return top.suit === card.suit && nextRank(top.rank) === card.rank;
  }

  canDrop(source, target) {
    if (!target) return false;
    const cards = this.getSourceCards(source);
    if (!cards) return false;

    if (target.type === "tableau") {
      if (source.type === "tableau" && source.col === target.col) return false;
      return this.canPlaceOnTableau(cards[0], target.col);
    }

    if (target.type === "foundation") {
      if (cards.length !== 1) return false;
      return this.canPlaceOnFoundation(cards[0], target.index);
    }

    return false;
  }

  findFoundationIndex(card) {
    const foundations = this.state.foundations;

    for (let i = 0; i < foundations.length; i += 1) {
      const pile = foundations[i];
      if (pile.length && pile[0].suit === card.suit && this.canPlaceOnFoundation(card, i)) {
        return i;
      }
    }

    if (card.rank === this.leadRank()) {
      for (let i = 0; i < foundations.length; i += 1) {
        if (foundations[i].length === 0 && !this.suitOnFoundations(card.suit)) {
          return i;
        }
      }
    }

    return -1;
  }

  /* ------------------------------------------------------------
     Mutations
     ------------------------------------------------------------ */

  removeCards(source) {
    if (source.type === "waste") {
      return [this.state.waste.pop()];
    }
    if (source.type === "reserve") {
      return [this.state.reserve.pop()];
    }
    return this.state.tableau[source.col].splice(source.index);
  }

  /**
   * Canfield's required move: whenever a tableau pile is empty and the
   * reserve still has cards, its top card must fill the gap immediately.
   * This is automatic and never counts as a move.
   */
  fillFromReserve() {
    if (this.state.reserve.length === 0) return null;

    const empty = this.state.tableau.findIndex((pile) => pile.length === 0);
    if (empty === -1) return null;

    const card = this.state.reserve.pop();
    card.faceUp = true;
    this.state.tableau[empty].push(card);
    return { col: empty, card };
  }

  applyMove(source, target) {
    if (!this.canDrop(source, target)) return { ok: false };

    this.pushUndo();
    const cards = this.removeCards(source);

    if (target.type === "tableau") {
      this.state.tableau[target.col].push(...cards);
    } else {
      this.state.foundations[target.index].push(...cards);
      this.state.score += FOUNDATION_SCORE;
    }

    this.state.moves += 1;
    const refilled = this.fillFromReserve();
    return { ok: true, cards, refilled };
  }

  /** Double-click helper: send an exposed single card to a foundation. */
  autoMove(source) {
    const cards = this.getSourceCards(source);
    if (!cards || cards.length !== 1) return { ok: false };

    const foundation = this.findFoundationIndex(cards[0]);
    if (foundation === -1) return { ok: false };

    return this.applyMove(source, { type: "foundation", index: foundation });
  }

  /* ------------------------------------------------------------
     Hints
     ------------------------------------------------------------ */

  /**
   * Suggests the next move. Priorities: any card to a foundation, tableau
   * moves that open piles, reserve to tableau, waste to tableau, drawing.
   */
  findHint() {
    const reserveTop = this.state.reserve.at(-1);
    const wasteTop = this.state.waste.at(-1);

    for (const [source, cards] of [
      [reserveTop ? { type: "reserve" } : null, reserveTop],
      [wasteTop ? { type: "waste" } : null, wasteTop],
      ...this.state.tableau.map((pile, col) => {
        const top = pile.at(-1);
        return [top ? { type: "tableau", col, index: pile.length - 1 } : null, top];
      }),
    ]) {
      if (!source || !cards) continue;

      const foundation = this.findFoundationIndex(cards);
      if (foundation !== -1) {
        return hintFor(source, { type: "foundation", index: foundation }, [cards], "foundation");
      }
    }

    let fallback = null;

    for (let col = 0; col < 4; col += 1) {
      const pile = this.state.tableau[col];

      // A whole-pile move onto an empty column never helps, so start the
      // search at the second card.
      for (let index = pile.length - 1; index >= 1; index -= 1) {
        const run = pile.slice(index);
        for (let targetCol = 0; targetCol < 4; targetCol += 1) {
          if (targetCol === col) continue;
          if (!this.canDrop({ type: "tableau", col, index }, { type: "tableau", col: targetCol })) {
            continue;
          }

          const hint = hintFor(
            { type: "tableau", col, index },
            { type: "tableau", col: targetCol },
            run,
            "tableau",
          );
          fallback ??= hint;
        }
      }
    }

    if (reserveTop) {
      for (let col = 0; col < 4; col += 1) {
        if (this.state.tableau[col].length > 0 && this.canPlaceOnTableau(reserveTop, col)) {
          return hintFor({ type: "reserve" }, { type: "tableau", col }, [reserveTop], "reserve");
        }
      }
    }

    if (wasteTop) {
      for (let col = 0; col < 4; col += 1) {
        if (this.state.tableau[col].length > 0 && this.canPlaceOnTableau(wasteTop, col)) {
          return hintFor({ type: "waste" }, { type: "tableau", col }, [wasteTop], "waste");
        }
      }
    }

    if (fallback) return fallback;
    if (this.state.stock.length > 0) return { type: "draw" };
    if (this.state.waste.length > 0 && this.canRecycle()) return { type: "recycle" };
    return null;
  }

  /* ------------------------------------------------------------
     Auto-finish
     ------------------------------------------------------------ */

  canAutoFinish() {
    if (this.isWon()) return false;
    if (this.state.stock.length || this.state.waste.length) return false;
    if (this.state.reserve.length) return false;
    return this.state.tableau.every((pile) => pile.every((card) => card.faceUp));
  }

  autoFinishStep() {
    if (!this.canAutoFinish()) return null;

    const lead = this.leadRank();
    let best = null;

    for (let col = 0; col < 4; col += 1) {
      const pile = this.state.tableau[col];
      if (pile.length === 0) continue;

      const card = pile[pile.length - 1];
      const foundation = this.findFoundationIndex(card);
      if (foundation === -1) continue;

      // Play the card closest to the lead rank first so nothing blocks later.
      const distance = (card.rank - lead + 13) % 13;
      if (!best || distance < best.distance) {
        best = { col, card, foundation, distance };
      }
    }

    if (!best) return null;

    const result = this.applyMove(
      { type: "tableau", col: best.col, index: this.state.tableau[best.col].length - 1 },
      { type: "foundation", index: best.foundation },
    );

    return result.ok ? { ...result, col: best.col } : null;
  }
}

function hintFor(source, target, cards, reason) {
  return { type: "move", source, target, cards, reason };
}

/* ------------------------------------------------------------
   Persistence validation
   ------------------------------------------------------------ */

export function isValidState(state) {
  if (!state || typeof state !== "object") return false;
  if (!Array.isArray(state.stock) || !Array.isArray(state.waste)) return false;
  if (!Array.isArray(state.reserve)) return false;
  if (!Array.isArray(state.foundations) || state.foundations.length !== 4) return false;
  if (!Array.isArray(state.tableau) || state.tableau.length !== 4) return false;

  const piles = [
    state.stock,
    state.waste,
    state.reserve,
    ...state.foundations,
    ...state.tableau,
  ];
  if (!piles.every(Array.isArray)) return false;

  const seen = new Set();
  let count = 0;

  for (const pile of piles) {
    for (const card of pile) {
      if (!card || typeof card !== "object") return false;
      if (typeof card.suit !== "string" || !SUIT_BY_ID[card.suit]) return false;
      if (!Number.isInteger(card.rank) || card.rank < 1 || card.rank > 13) return false;
      if (typeof card.faceUp !== "boolean") return false;
      if (card.id !== `${card.suit}${card.rank}`) return false;
      if (seen.has(card.id)) return false;
      seen.add(card.id);
      count += 1;
    }
  }

  if (count !== 52) return false;
  if (!Number.isFinite(state.score) || !Number.isInteger(state.moves)) return false;
  if (state.passes !== undefined && (!Number.isInteger(state.passes) || state.passes < 1)) {
    return false;
  }

  for (const pile of [...state.tableau, ...state.foundations]) {
    let revealed = false;
    for (const card of pile) {
      if (card.faceUp) revealed = true;
      else if (revealed) return false;
    }
  }

  return true;
}

import { createDeck, shuffle, colorOf, SUIT_BY_ID } from "./deck.js";

export const WASTE_TO_TABLEAU_SCORE = 5;
export const FOUNDATION_SCORE = 10;
export const REVEAL_SCORE = 5;
export const RECYCLE_PENALTY_DRAW_THREE = 20;

export const DIFFICULTY_RULES = {
  easy: { drawMode: 1, passes: null },
  medium: { drawMode: 3, passes: 3 },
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

/**
 * Pure Klondike rules engine. Holds no DOM references so the same code can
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

    const tableau = [[], [], [], [], [], [], []];
    let index = 0;

    for (let col = 0; col < 7; col += 1) {
      for (let row = 0; row <= col; row += 1) {
        const card = cards[index];
        index += 1;
        card.faceUp = row === col;
        tableau[col].push(card);
      }
    }

    return {
      stock: cards.slice(index),
      waste: [],
      foundations: [[], [], [], []],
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
      if (this.drawMode === 3) {
        state.score = Math.max(0, state.score - RECYCLE_PENALTY_DRAW_THREE);
      }
      state.moves += 1;
      return { ok: true, type: "recycle" };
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
    return { ok: true, type: "draw", cards };
  }

  /* ------------------------------------------------------------
     Move validation
     ------------------------------------------------------------ */

  /**
   * Returns the cards that a drag would pick up, or null when the source is
   * not a legal movable unit.
   */
  getSourceCards(source) {
    if (!source) return null;

    if (source.type === "waste") {
      if (this.state.waste.length === 0) return null;
      return [this.state.waste[this.state.waste.length - 1]];
    }

    if (source.type === "tableau") {
      const pile = this.state.tableau[source.col];
      if (!pile || source.index < 0 || source.index >= pile.length) return null;

      const run = pile.slice(source.index);
      if (!run.every((card) => card.faceUp)) return null;

      for (let i = 0; i < run.length - 1; i += 1) {
        if (run[i].rank !== run[i + 1].rank + 1) return null;
        if (colorOf(run[i]) === colorOf(run[i + 1])) return null;
      }

      return run;
    }

    return null;
  }

  canPlaceOnTableau(card, col) {
    const pile = this.state.tableau[col];
    if (!pile) return false;
    if (pile.length === 0) return card.rank === 13;

    const top = pile[pile.length - 1];
    return (
      top.faceUp && top.rank === card.rank + 1 && colorOf(top) !== colorOf(card)
    );
  }

  canPlaceOnFoundation(card, index) {
    const pile = this.state.foundations[index];
    if (!pile) return false;
    if (pile.length === 0) return card.rank === 1;

    const top = pile[pile.length - 1];
    return top.suit === card.suit && top.rank + 1 === card.rank;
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

    if (card.rank === 1) {
      for (let i = 0; i < foundations.length; i += 1) {
        if (foundations[i].length === 0) return i;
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
    return this.state.tableau[source.col].splice(source.index);
  }

  applyMove(source, target) {
    if (!this.canDrop(source, target)) return { ok: false };

    this.pushUndo();
    const cards = this.removeCards(source);
    let flipped = null;

    if (target.type === "tableau") {
      this.state.tableau[target.col].push(...cards);
      if (source.type === "waste") {
        this.state.score += WASTE_TO_TABLEAU_SCORE;
      }
    } else {
      this.state.foundations[target.index].push(...cards);
      this.state.score += FOUNDATION_SCORE;
    }

    if (source.type === "tableau") {
      const pile = this.state.tableau[source.col];
      const top = pile[pile.length - 1];
      if (top && !top.faceUp) {
        top.faceUp = true;
        this.state.score += REVEAL_SCORE;
        flipped = top;
      }
    }

    this.state.moves += 1;
    return { ok: true, cards, flipped };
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
   * Suggests the next move. Priorities: foundation, a move that reveals a
   * face-down card, waste to tableau, any tableau move, then drawing.
   */
  findHint() {
    const wasteTop = this.state.waste.at(-1);

    if (wasteTop) {
      const foundation = this.findFoundationIndex(wasteTop);
      if (foundation !== -1) {
        return hintFor(
          { type: "waste" },
          { type: "foundation", index: foundation },
          [wasteTop],
          "foundation",
        );
      }
    }

    for (let col = 0; col < 7; col += 1) {
      const pile = this.state.tableau[col];
      const top = pile.at(-1);
      if (!top || !top.faceUp) continue;

      const foundation = this.findFoundationIndex(top);
      if (foundation !== -1) {
        return hintFor(
          { type: "tableau", col, index: pile.length - 1 },
          { type: "foundation", index: foundation },
          [top],
          "foundation",
        );
      }
    }

    let fallback = null;

    for (let col = 0; col < 7; col += 1) {
      const pile = this.state.tableau[col];

      for (let index = pile.length - 1; index >= 0; index -= 1) {
        if (!pile[index].faceUp) break;
        const run = pile.slice(index);

        for (let targetCol = 0; targetCol < 7; targetCol += 1) {
          if (targetCol === col) continue;
          if (!this.canPlaceOnTableau(pile[index], targetCol)) continue;

          const hint = hintFor(
            { type: "tableau", col, index },
            { type: "tableau", col: targetCol },
            run,
            index > 0 && !pile[index - 1].faceUp ? "reveal" : "tableau",
          );

          if (hint.reason === "reveal") return hint;
          fallback ??= hint;
        }
      }
    }

    if (wasteTop) {
      for (let col = 0; col < 7; col += 1) {
        if (this.canPlaceOnTableau(wasteTop, col)) {
          return hintFor(
            { type: "waste" },
            { type: "tableau", col },
            [wasteTop],
            "waste",
          );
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
    return this.state.tableau.every((pile) => pile.every((card) => card.faceUp));
  }

  autoFinishStep() {
    if (!this.canAutoFinish()) return null;

    let best = null;

    for (let col = 0; col < 7; col += 1) {
      const pile = this.state.tableau[col];
      if (pile.length === 0) continue;

      const card = pile[pile.length - 1];
      const foundation = this.findFoundationIndex(card);
      if (foundation === -1) continue;

      if (!best || card.rank < best.card.rank) {
        best = { col, index: pile.length - 1, card, foundation };
      }
    }

    if (!best) return null;

    const result = this.applyMove(
      { type: "tableau", col: best.col, index: best.index },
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
  if (!Array.isArray(state.foundations) || state.foundations.length !== 4) return false;
  if (!Array.isArray(state.tableau) || state.tableau.length !== 7) return false;

  const piles = [state.stock, state.waste, ...state.foundations, ...state.tableau];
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

  for (const pile of state.tableau) {
    let revealed = false;
    for (const card of pile) {
      if (card.faceUp) revealed = true;
      else if (revealed) return false;
    }
  }

  return true;
}

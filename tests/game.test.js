import test from "node:test";
import assert from "node:assert/strict";

import { createDeck, SUITS } from "../src/deck.js";
import { Game, isValidState } from "../src/game.js";

/* ------------------------------------------------------------
   Helpers
   ------------------------------------------------------------ */

function card(suit, rank, faceUp = true) {
  return { id: `${suit}${rank}`, suit, rank, faceUp };
}

function emptyTableau() {
  return [[], [], [], [], [], [], []];
}

function makeGame({
  tableau = emptyTableau(),
  stock = [],
  waste = [],
  foundations = [[], [], [], []],
  score = 0,
  moves = 0,
  difficulty = "easy",
} = {}) {
  return new Game({
    difficulty,
    state: { stock, waste, foundations, tableau, score, moves },
  });
}

function fullTableauDeck() {
  return new Game({ difficulty: "easy", deck: createDeck() });
}

/* ------------------------------------------------------------
   Deck + deal
   ------------------------------------------------------------ */

test("deck contains 52 unique cards, 13 per suit", () => {
  const deck = createDeck();
  assert.equal(deck.length, 52);
  assert.equal(new Set(deck.map((c) => c.id)).size, 52);

  for (const suit of SUITS) {
    assert.equal(deck.filter((c) => c.suit === suit.id).length, 13);
  }
});

test("deal creates a 1..7 tableau with only the top cards face up", () => {
  const game = fullTableauDeck();

  assert.deepEqual(
    game.tableau.map((pile) => pile.length),
    [1, 2, 3, 4, 5, 6, 7],
  );

  game.tableau.forEach((pile, col) => {
    pile.forEach((c, row) => assert.equal(c.faceUp, row === col));
  });

  assert.equal(game.stock.length, 24);
  assert.equal(game.waste.length, 0);
  assert.equal(game.stock.every((c) => !c.faceUp), true);
  assert.equal(game.score, 0);
  assert.equal(game.moves, 0);
  assert.equal(game.isWon(), false);
});

/* ------------------------------------------------------------
   Drawing
   ------------------------------------------------------------ */

test("draw 1 moves one card from stock to waste", () => {
  const game = new Game({ difficulty: "easy", deck: createDeck() });
  const result = game.draw();

  assert.equal(result.ok, true);
  assert.equal(result.cards.length, 1);
  assert.equal(game.stock.length, 23);
  assert.equal(game.waste.length, 1);
  assert.equal(game.waste[0].faceUp, true);
  assert.equal(game.moves, 1);
  assert.equal(game.canUndo, true);
});

test("draw 3 moves three cards and reveals the last one", () => {
  const game = new Game({ difficulty: "medium", deck: createDeck() });
  const result = game.draw();

  assert.equal(result.cards.length, 3);
  assert.equal(game.stock.length, 21);
  assert.equal(game.waste.length, 3);
  assert.equal(game.waste.every((c) => c.faceUp), true);
  assert.equal(result.cards.at(-1).id, game.waste.at(-1).id);
});

test("recycling the waste preserves draw order", () => {
  const game = new Game({ difficulty: "easy", deck: createDeck() });
  const firstPass = [];

  for (let i = 0; i < 24; i += 1) {
    firstPass.push(...game.draw().cards.map((c) => c.id));
  }

  assert.equal(game.stock.length, 0);
  assert.equal(game.waste.length, 24);

  const recycled = game.draw();
  assert.equal(recycled.type, "recycle");
  assert.equal(game.stock.length, 24);
  assert.equal(game.waste.length, 0);
  assert.equal(game.stock.every((c) => !c.faceUp), true);

  const secondPass = game.draw().cards.map((c) => c.id);
  assert.deepEqual(secondPass, firstPass.slice(0, 1));
});

test("draw 3 recycling costs 20 points", () => {
  const game = new Game({ difficulty: "medium", deck: createDeck() });
  for (let i = 0; i < 8; i += 1) game.draw();

  assert.equal(game.stock.length, 0);
  game.state.score = 100;

  const result = game.draw();
  assert.equal(result.type, "recycle");
  assert.equal(game.score, 80);
});

test("difficulty bundles the draw mode and stock passes", () => {
  const easy = new Game({ difficulty: "easy" });
  const medium = new Game({ difficulty: "medium" });
  const hard = new Game({ difficulty: "hard" });

  assert.equal(easy.drawMode, 1);
  assert.equal(easy.maxPasses, null);
  assert.equal(medium.drawMode, 3);
  assert.equal(medium.maxPasses, 3);
  assert.equal(hard.drawMode, 3);
  assert.equal(hard.maxPasses, 1);
});

test("a new game switches draw mode and passes with the difficulty", () => {
  const game = new Game({ difficulty: "easy" });
  game.draw();

  game.newGame({ difficulty: "hard" });

  assert.equal(game.difficulty, "hard");
  assert.equal(game.drawMode, 3);
  assert.equal(game.maxPasses, 1);
  assert.equal(game.stock.length, 24);
  assert.equal(game.waste.length, 0);
});

test("easy difficulty allows unlimited passes", () => {
  const game = new Game({ difficulty: "easy", deck: createDeck() });

  for (let pass = 0; pass < 4; pass += 1) {
    while (game.stock.length) game.draw();
    assert.equal(game.draw().type, "recycle");
  }

  assert.equal(game.state.passes, 5);
  assert.equal(game.canRecycle(), true);
});

test("medium difficulty allows three passes and then locks the stock", () => {
  const game = new Game({ difficulty: "medium", deck: createDeck() });
  const drain = () => {
    while (game.stock.length) game.draw();
  };

  drain();
  assert.equal(game.draw().type, "recycle");
  drain();
  assert.equal(game.draw().type, "recycle");
  drain();

  assert.equal(game.state.passes, 3);
  const before = game.snapshot();
  const blocked = game.draw();

  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, "passes");
  assert.deepEqual(game.snapshot(), before);
});

test("hard difficulty allows a single pass with no recycle", () => {
  const game = new Game({ difficulty: "hard", deck: createDeck() });
  while (game.stock.length) game.draw();

  assert.equal(game.canRecycle(), false);
  assert.equal(game.draw().reason, "passes");
  assert.equal(game.stock.length, 0);
});

test("drawing an empty stock and waste fails without touching state", () => {
  const game = makeGame();
  const before = game.snapshot();

  const result = game.draw();
  assert.equal(result.ok, false);
  assert.deepEqual(game.snapshot(), before);
  assert.equal(game.canUndo, false);
});

test("undo restores a draw", () => {
  const game = fullTableauDeck();
  game.draw();

  assert.equal(game.undo(), true);
  assert.equal(game.stock.length, 24);
  assert.equal(game.waste.length, 0);
  assert.equal(game.moves, 0);
});

/* ------------------------------------------------------------
   Tableau rules
   ------------------------------------------------------------ */

test("tableau accepts descending alternating colors and kings only on empty", () => {
  const tableau = emptyTableau();
  tableau[0] = [card("C", 7)];
  const game = makeGame({ tableau });

  assert.equal(game.canPlaceOnTableau(card("H", 6), 0), true);
  assert.equal(game.canPlaceOnTableau(card("D", 6), 0), true);
  assert.equal(game.canPlaceOnTableau(card("S", 6), 0), false, "same color");
  assert.equal(game.canPlaceOnTableau(card("H", 5), 0), false, "wrong rank");
  assert.equal(game.canPlaceOnTableau(card("H", 8), 0), false, "rank must descend");

  assert.equal(game.canPlaceOnTableau(card("S", 13), 1), true, "king on empty");
  assert.equal(game.canPlaceOnTableau(card("H", 12), 1), false, "only kings on empty");
});

test("a face-down tableau card cannot be used or covered", () => {
  const tableau = emptyTableau();
  tableau[0] = [card("C", 7, false)];
  const game = makeGame({ tableau });

  assert.equal(game.getSourceCards({ type: "tableau", col: 0, index: 0 }), null);
  assert.equal(game.canPlaceOnTableau(card("H", 6), 0), false);
});

test("getSourceCards returns a valid run and rejects broken runs", () => {
  const tableau = emptyTableau();
  tableau[0] = [card("S", 9, false), card("H", 7), card("S", 6), card("H", 5)];
  tableau[1] = [card("H", 7), card("D", 6)];
  const game = makeGame({ tableau });

  assert.deepEqual(
    game.getSourceCards({ type: "tableau", col: 0, index: 1 }).map((c) => c.id),
    ["H7", "S6", "H5"],
  );
  assert.equal(game.getSourceCards({ type: "tableau", col: 0, index: 0 }), null);
  assert.equal(game.getSourceCards({ type: "tableau", col: 1, index: 0 }), null);
});

/* ------------------------------------------------------------
   Foundation rules
   ------------------------------------------------------------ */

test("foundations build ascending in suit starting with aces", () => {
  const game = makeGame({ foundations: [[card("S", 1)], [], [], []] });

  assert.equal(game.canPlaceOnFoundation(card("S", 2), 0), true);
  assert.equal(game.canPlaceOnFoundation(card("H", 2), 0), false);
  assert.equal(game.canPlaceOnFoundation(card("S", 3), 0), false);
  assert.equal(game.canPlaceOnFoundation(card("H", 1), 1), true);
  assert.equal(game.canPlaceOnFoundation(card("H", 2), 1), false);
});

test("multi-card runs cannot be dropped on a foundation", () => {
  const tableau = emptyTableau();
  tableau[0] = [card("H", 7), card("S", 6)];
  const game = makeGame({ tableau, foundations: [[card("S", 5)], [], [], []] });

  assert.equal(
    game.canDrop({ type: "tableau", col: 0, index: 0 }, { type: "foundation", index: 0 }),
    false,
  );
});

test("autoMove sends a valid exposed card to its foundation", () => {
  const game = makeGame({ waste: [card("H", 1)] });
  const result = game.autoMove({ type: "waste" });

  assert.equal(result.ok, true);
  assert.equal(game.foundations[0][0].id, "H1");
  assert.equal(game.score, 10);
});

/* ------------------------------------------------------------
   Hints
   ------------------------------------------------------------ */

test("hint prefers a foundation move and names the full target", () => {
  const game = makeGame({ waste: [card("S", 1)] });
  const hint = game.findHint();

  assert.equal(hint.type, "move");
  assert.equal(hint.reason, "foundation");
  assert.deepEqual(hint.source, { type: "waste" });
  assert.deepEqual(hint.target, { type: "foundation", index: 0 });
  assert.equal(hint.cards[0].id, "S1");
});

test("hint sends an exposed ace from the tableau to a foundation", () => {
  const tableau = emptyTableau();
  tableau[2] = [card("D", 1)];
  const game = makeGame({ tableau });
  const hint = game.findHint();

  assert.equal(hint.reason, "foundation");
  assert.deepEqual(hint.source, { type: "tableau", col: 2, index: 0 });
  assert.deepEqual(hint.target, { type: "foundation", index: 0 });
});

test("hint suggests a move that reveals a face-down card", () => {
  const tableau = emptyTableau();
  tableau[0] = [card("S", 9, false), card("H", 7)];
  tableau[1] = [card("C", 8)];
  const game = makeGame({ tableau });
  const hint = game.findHint();

  assert.equal(hint.reason, "reveal");
  assert.deepEqual(hint.source, { type: "tableau", col: 0, index: 1 });
  assert.deepEqual(hint.target, { type: "tableau", col: 1 });
  assert.equal(hint.cards[0].id, "H7");
});

test("hint prefers waste-to-tableau over a plain tableau move", () => {
  const tableau = emptyTableau();
  tableau[1] = [card("S", 7)];
  tableau[2] = [card("S", 4)];
  tableau[3] = [card("H", 5)];
  const game = makeGame({ tableau, waste: [card("H", 6)] });
  const hint = game.findHint();

  assert.equal(hint.reason, "waste");
  assert.deepEqual(hint.source, { type: "waste" });
  assert.deepEqual(hint.target, { type: "tableau", col: 1 });
});

test("hint falls back to making space and then to drawing", () => {
  const tableau = emptyTableau();
  tableau[2] = [card("S", 4)];
  tableau[3] = [card("H", 5)];
  const spaced = makeGame({ tableau, stock: [card("C", 2)] });

  assert.equal(spaced.findHint().reason, "tableau");

  const stuck = emptyTableau();
  stuck[0] = [card("D", 9), card("H", 7)];
  const drawing = makeGame({ tableau: stuck, stock: [card("C", 2)] });
  assert.deepEqual(drawing.findHint(), { type: "draw" });
});

test("hint recommends recycling or reports no moves", () => {
  const tableau = emptyTableau();
  tableau[0] = [card("D", 9)];
  const recycling = makeGame({ tableau, waste: [card("C", 5)] });
  assert.deepEqual(recycling.findHint(), { type: "recycle" });

  const stuck = makeGame({ tableau });
  assert.equal(stuck.findHint(), null);
});

test("hint stops recommending recycle once the passes are spent", () => {
  const tableau = emptyTableau();
  tableau[0] = [card("D", 9)];
  const game = makeGame({
    tableau,
    waste: [card("C", 5)],
    difficulty: "hard",
  });

  assert.equal(game.findHint(), null);
});

/* ------------------------------------------------------------
   Applying moves + undo
   ------------------------------------------------------------ */

test("moving a run reveals and scores the hidden card", () => {
  const tableau = emptyTableau();
  tableau[0] = [card("S", 9, false), card("H", 7), card("S", 6), card("H", 5)];
  tableau[1] = [card("C", 8)];
  const game = makeGame({ tableau });

  const result = game.applyMove(
    { type: "tableau", col: 0, index: 1 },
    { type: "tableau", col: 1 },
  );

  assert.equal(result.ok, true);
  assert.equal(game.tableau[0].length, 1);
  assert.equal(game.tableau[0][0].faceUp, true);
  assert.equal(game.tableau[1].length, 4);
  assert.equal(game.tableau[1].at(-1).id, "H5");
  assert.equal(result.flipped.id, "S9");
  assert.equal(game.score, 5);
  assert.equal(game.moves, 1);
});

test("undo restores a move, the reveal and the score", () => {
  const tableau = emptyTableau();
  tableau[0] = [card("S", 9, false), card("H", 7), card("S", 6), card("H", 5)];
  tableau[1] = [card("C", 8)];
  const game = makeGame({ tableau });

  game.applyMove({ type: "tableau", col: 0, index: 1 }, { type: "tableau", col: 1 });
  assert.equal(game.undo(), true);

  assert.deepEqual(
    game.tableau[0].map((c) => c.id),
    ["S9", "H7", "S6", "H5"],
  );
  assert.equal(game.tableau[0][0].faceUp, false);
  assert.equal(game.tableau[1].length, 1);
  assert.equal(game.score, 0);
  assert.equal(game.moves, 0);
});

test("illegal moves do not mutate state or create undo entries", () => {
  const game = makeGame({ waste: [card("S", 2)] });
  const before = game.snapshot();

  const result = game.applyMove(
    { type: "waste" },
    { type: "foundation", index: 0 },
  );

  assert.equal(result.ok, false);
  assert.deepEqual(game.snapshot(), before);
  assert.equal(game.canUndo, false);
});

test("waste to foundation and waste to tableau score correctly", () => {
  const tableauGame = makeGame({ waste: [card("H", 6)], foundations: [[], [], [], []] });
  tableauGame.state.tableau[0] = [card("C", 7)];
  const toTableau = tableauGame.applyMove({ type: "waste" }, { type: "tableau", col: 0 });
  assert.equal(toTableau.ok, true);
  assert.equal(tableauGame.score, 5);

  const foundationGame = makeGame({ waste: [card("D", 1)] });
  const toFoundation = foundationGame.applyMove(
    { type: "waste" },
    { type: "foundation", index: 0 },
  );
  assert.equal(toFoundation.ok, true);
  assert.equal(foundationGame.score, 10);
});

test("cannot drop a run onto the same column", () => {
  const tableau = emptyTableau();
  tableau[0] = [card("H", 7), card("S", 6)];
  const game = makeGame({ tableau });

  assert.equal(
    game.canDrop({ type: "tableau", col: 0, index: 0 }, { type: "tableau", col: 0 }),
    false,
  );
});

/* ------------------------------------------------------------
   Win, auto-finish, persistence
   ------------------------------------------------------------ */

test("win detection requires four complete foundations", () => {
  const foundations = ["S", "H", "D", "C"].map((suit) =>
    Array.from({ length: 13 }, (_, i) => card(suit, i + 1)),
  );
  const game = makeGame({ foundations });

  assert.equal(game.isWon(), true);
});

test("auto-finish plays out a solvable endgame", () => {
  const foundations = ["S", "H", "D", "C"].map((suit) =>
    Array.from({ length: 12 }, (_, i) => card(suit, i + 1)),
  );
  const tableau = emptyTableau();
  ["S", "H", "D", "C"].forEach((suit, col) => {
    tableau[col] = [card(suit, 13)];
  });
  const game = makeGame({ foundations, tableau });

  assert.equal(game.canAutoFinish(), true);

  let steps = 0;
  while (game.autoFinishStep()) steps += 1;

  assert.equal(steps, 4);
  assert.equal(game.isWon(), true);
});

test("auto-finish is unavailable while the stock still has cards", () => {
  const game = makeGame({ stock: [card("S", 13, false)] });
  assert.equal(game.canAutoFinish(), false);
});

test("serialize/fromJSON round-trips a game", () => {
  const game = new Game({ difficulty: "medium", deck: createDeck() });
  game.draw();

  const restored = Game.fromJSON(JSON.parse(JSON.stringify(game.serialize())));

  assert.ok(restored);
  assert.equal(restored.drawMode, 3);
  assert.equal(restored.difficulty, "medium");
  assert.equal(restored.maxPasses, 3);
  assert.deepEqual(restored.snapshot(), game.snapshot());
  assert.equal(Game.fromJSON({ version: 1, state: {} }), null);
  assert.equal(Game.fromJSON(null), null);
});

test("legacy saves follow their difficulty instead of a stored draw mode", () => {
  const game = new Game({ difficulty: "medium", deck: createDeck() });
  const legacy = JSON.parse(JSON.stringify(game.serialize()));
  legacy.drawMode = 1;

  const restored = Game.fromJSON(legacy);

  assert.ok(restored);
  assert.equal(restored.drawMode, 3);
  assert.equal(restored.maxPasses, 3);
});

test("saves without difficulty or passes load as an easy first pass", () => {
  const game = new Game({ difficulty: "easy", deck: createDeck() });
  const legacy = JSON.parse(JSON.stringify(game.serialize()));
  delete legacy.difficulty;
  delete legacy.state.passes;

  const restored = Game.fromJSON(legacy);

  assert.ok(restored);
  assert.equal(restored.difficulty, "easy");
  assert.equal(restored.snapshot().passes, 1);
});

test("state validation rejects duplicates and malformed cards", () => {
  const game = fullTableauDeck();
  assert.equal(isValidState(game.snapshot()), true);

  const duplicate = game.snapshot();
  duplicate.tableau[0].push(structuredClone(duplicate.stock[0]));
  assert.equal(isValidState(duplicate), false);

  const malformed = game.snapshot();
  malformed.stock[0].rank = 14;
  assert.equal(isValidState(malformed), false);

  const faceDownAfterFaceUp = game.snapshot();
  const pile = faceDownAfterFaceUp.tableau[6];
  pile[0].faceUp = true;
  pile[1].faceUp = false;
  assert.equal(isValidState(faceDownAfterFaceUp), false);
});

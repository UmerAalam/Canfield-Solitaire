import test from "node:test";
import assert from "node:assert/strict";

import { createDeck, SUITS } from "../src/deck.js";
import { Game, isValidState, nextRank } from "../src/game.js";

/* ------------------------------------------------------------
   Helpers
   ------------------------------------------------------------ */

function card(suit, rank, faceUp = true) {
  return { id: `${suit}${rank}`, suit, rank, faceUp };
}

function emptyTableau() {
  return [[], [], [], []];
}

/**
 * Builds a Canfield state. The lead rank defaults to 5 (heart lead on
 * foundation 0) unless a foundation card is supplied directly.
 */
function makeGame({
  tableau = emptyTableau(),
  stock = [],
  waste = [],
  reserve = [],
  foundations = [[card("H", 5)], [], [], []],
  score = 0,
  moves = 0,
  difficulty = "easy",
} = {}) {
  return new Game({
    difficulty,
    state: { stock, waste, reserve, foundations, tableau, score, moves },
  });
}

function freshGame() {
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

test("nextRank wraps from King back to Ace", () => {
  assert.equal(nextRank(1), 2);
  assert.equal(nextRank(12), 13);
  assert.equal(nextRank(13), 1);
});

test("deal puts a lead card on a foundation and fills the layout", () => {
  const game = freshGame();

  assert.equal(game.foundations[0].length, 1);
  assert.equal(game.foundations[0][0].faceUp, true);
  const lead = game.foundations[0][0];
  assert.equal(game.leadRank(), lead.rank);

  assert.deepEqual(
    game.tableau.map((pile) => pile.length),
    [1, 1, 1, 1],
  );
  assert.equal(game.tableau.every((pile) => pile[0].faceUp), true);

  assert.equal(game.reserve.length, 13);
  assert.equal(game.reserve.every((c, i) => c.faceUp === (i === 12)), true);

  assert.equal(game.stock.length, 34);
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
  const game = freshGame();
  const result = game.draw();

  assert.equal(result.ok, true);
  assert.equal(result.cards.length, 1);
  assert.equal(game.stock.length, 33);
  assert.equal(game.waste.length, 1);
  assert.equal(game.waste[0].faceUp, true);
  assert.equal(game.moves, 1);
  assert.equal(game.canUndo, true);
});

test("draw 3 moves three cards face up", () => {
  const game = new Game({ difficulty: "medium", deck: createDeck() });
  const result = game.draw();

  assert.equal(result.cards.length, 3);
  assert.equal(game.stock.length, 31);
  assert.equal(game.waste.length, 3);
  assert.equal(game.waste.every((c) => c.faceUp), true);
  assert.equal(result.cards.at(-1).id, game.waste.at(-1).id);
});

test("recycling the waste preserves draw order", () => {
  const game = freshGame();
  const firstPass = [];

  for (let i = 0; i < 34; i += 1) {
    firstPass.push(...game.draw().cards.map((c) => c.id));
  }

  assert.equal(game.stock.length, 0);
  assert.equal(game.waste.length, 34);

  const recycled = game.draw();
  assert.equal(recycled.type, "recycle");
  assert.equal(game.stock.length, 34);
  assert.equal(game.waste.length, 0);
  assert.equal(game.stock.every((c) => !c.faceUp), true);

  const secondPass = game.draw().cards.map((c) => c.id);
  assert.deepEqual(secondPass, firstPass.slice(0, 1));
});

test("difficulty bundles the draw mode and stock passes", () => {
  const easy = new Game({ difficulty: "easy" });
  const medium = new Game({ difficulty: "medium" });
  const hard = new Game({ difficulty: "hard" });

  assert.equal(easy.drawMode, 1);
  assert.equal(easy.maxPasses, null);
  assert.equal(medium.drawMode, 3);
  assert.equal(medium.maxPasses, null);
  assert.equal(hard.drawMode, 3);
  assert.equal(hard.maxPasses, 1);
});

test("easy difficulty allows unlimited passes", () => {
  const game = new Game({ difficulty: "easy", deck: createDeck() });

  for (let pass = 0; pass < 4; pass += 1) {
    while (game.stock.length) game.draw();
    assert.equal(game.draw().type, "recycle");
  }

  assert.equal(game.canRecycle(), true);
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
  const game = freshGame();
  game.draw();

  assert.equal(game.undo(), true);
  assert.equal(game.stock.length, 34);
  assert.equal(game.waste.length, 0);
  assert.equal(game.moves, 0);
});

/* ------------------------------------------------------------
   Foundation rules
   ------------------------------------------------------------ */

test("foundations build up by suit from the lead rank", () => {
  const game = makeGame({ foundations: [[card("S", 5)], [], [], []] });

  assert.equal(game.leadRank(), 5);
  assert.equal(game.canPlaceOnFoundation(card("S", 6), 0), true);
  assert.equal(game.canPlaceOnFoundation(card("H", 6), 0), false, "wrong suit");
  assert.equal(game.canPlaceOnFoundation(card("S", 7), 0), false, "wrong rank");
  assert.equal(game.canPlaceOnFoundation(card("S", 4), 0), false, "must build up");
});

test("foundations wrap from King back to Ace", () => {
  const game = makeGame({ foundations: [[card("S", 5)], [], [], []] });

  game.state.foundations[0] = [
    card("S", 5),
    card("S", 6),
    card("S", 7),
    card("S", 8),
    card("S", 9),
    card("S", 10),
    card("S", 11),
    card("S", 12),
    card("S", 13),
    card("S", 1),
    card("S", 2),
    card("S", 3),
  ];

  assert.equal(game.canPlaceOnFoundation(card("S", 4), 0), true, "four sits on the three");
  assert.equal(game.canPlaceOnFoundation(card("S", 5), 0), false);
});

test("an empty foundation takes only a lead-rank card of an unclaimed suit", () => {
  const game = makeGame({ foundations: [[card("H", 5)], [], [], []] });

  assert.equal(game.canPlaceOnFoundation(card("S", 5), 1), true);
  assert.equal(game.canPlaceOnFoundation(card("S", 6), 1), false, "must be lead rank");
  assert.equal(game.canPlaceOnFoundation(card("H", 5), 1), false, "suit already claimed");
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

test("autoMove sends a valid card to its foundation", () => {
  const game = makeGame({
    reserve: [card("S", 6)],
    foundations: [[card("S", 5)], [], [], []],
  });
  const result = game.autoMove({ type: "reserve" });

  assert.equal(result.ok, true);
  assert.equal(game.foundations[0].at(-1).id, "S6");
  assert.equal(game.score, 5);
});

/* ------------------------------------------------------------
   Tableau rules
   ------------------------------------------------------------ */

test("tableau accepts descending alternating colors, any card on empty", () => {
  const tableau = emptyTableau();
  tableau[0] = [card("C", 7)];
  const game = makeGame({ tableau });

  assert.equal(game.canPlaceOnTableau(card("H", 6), 0), true);
  assert.equal(game.canPlaceOnTableau(card("D", 6), 0), true);
  assert.equal(game.canPlaceOnTableau(card("S", 6), 0), false, "same color");
  assert.equal(game.canPlaceOnTableau(card("H", 5), 0), false, "wrong rank");
  assert.equal(game.canPlaceOnTableau(card("H", 8), 0), false, "rank must descend");

  assert.equal(game.canPlaceOnTableau(card("S", 13), 1), true, "any card on empty");
  assert.equal(game.canPlaceOnTableau(card("H", 12), 1), true, "any card on empty");
});

test("tableau wraps a King onto an Ace", () => {
  const tableau = emptyTableau();
  tableau[0] = [card("C", 1)];
  const game = makeGame({ tableau });

  assert.equal(game.canPlaceOnTableau(card("H", 13), 0), true);
  assert.equal(game.canPlaceOnTableau(card("S", 13), 0), false, "same color");
});

test("any face-up run can be picked up, even out of sequence", () => {
  const tableau = emptyTableau();
  tableau[0] = [card("S", 9), card("H", 4), card("S", 6), card("H", 5)];
  const game = makeGame({ tableau });

  assert.deepEqual(
    game.getSourceCards({ type: "tableau", col: 0, index: 1 }).map((c) => c.id),
    ["H4", "S6", "H5"],
  );
  assert.equal(game.getSourceCards({ type: "tableau", col: 0, index: 4 }), null);
});

/* ------------------------------------------------------------
   Reserve rules
   ------------------------------------------------------------ */

test("only the reserve's top card is movable", () => {
  const game = makeGame({ reserve: [card("S", 6), card("H", 9)] });

  assert.deepEqual(
    game.getSourceCards({ type: "reserve" }).map((c) => c.id),
    ["H9"],
  );
});

test("an empty reserve has nothing to move", () => {
  const game = makeGame({ reserve: [] });
  assert.equal(game.getSourceCards({ type: "reserve" }), null);
});

test("an emptied tableau pile refills from the reserve automatically", () => {
  const tableau = emptyTableau();
  tableau[0] = [card("H", 7), card("S", 6)];
  const game = makeGame({
    tableau,
    reserve: [card("D", 4)],
    foundations: [[card("S", 5)], [], [], []],
  });

  const result = game.applyMove(
    { type: "tableau", col: 0, index: 0 },
    { type: "tableau", col: 1 },
  );

  assert.equal(result.ok, true);
  assert.equal(game.tableau[0].length, 1);
  assert.equal(game.tableau[0][0].id, "D4");
  assert.equal(game.tableau[0][0].faceUp, true);
  assert.equal(game.reserve.length, 0);
  assert.equal(result.refilled.card.id, "D4");
  assert.equal(game.moves, 1, "the required refill is not a separate move");
  assert.equal(game.score, 0, "refilling does not score");
});

test("drawing also refills an empty tableau pile from the reserve", () => {
  const tableau = emptyTableau();
  tableau[2] = [card("C", 8)];
  const game = makeGame({
    tableau,
    reserve: [card("D", 4)],
    stock: [card("C", 2, false)],
  });

  const result = game.draw();
  assert.equal(result.ok, true);
  assert.equal(game.tableau[0][0].id, "D4");
  assert.equal(game.reserve.length, 0);
});

test("the reserve's top card can move to a tableau column", () => {
  const game = makeGame({ reserve: [card("S", 6)] });

  assert.equal(game.canDrop({ type: "reserve" }, { type: "tableau", col: 1 }), true);
  const result = game.applyMove({ type: "reserve" }, { type: "tableau", col: 1 });

  assert.equal(result.ok, true);
  assert.equal(game.tableau[1][0].id, "S6");
  assert.equal(game.moves, 1);
});

/* ------------------------------------------------------------
   Hints
   ------------------------------------------------------------ */

test("hint prefers a foundation move from the reserve", () => {
  const game = makeGame({
    reserve: [card("S", 6)],
    foundations: [[card("S", 5)], [], [], []],
  });
  const hint = game.findHint();

  assert.equal(hint.type, "move");
  assert.equal(hint.reason, "foundation");
  assert.deepEqual(hint.source, { type: "reserve" });
  assert.deepEqual(hint.target, { type: "foundation", index: 0 });
  assert.equal(hint.cards[0].id, "S6");
});

test("hint sends a tableau card to a foundation", () => {
  const tableau = emptyTableau();
  tableau[2] = [card("D", 5)];
  const game = makeGame({ tableau, foundations: [[card("D", 4)], [], [], []] });
  const hint = game.findHint();

  assert.equal(hint.reason, "foundation");
  assert.deepEqual(hint.source, { type: "tableau", col: 2, index: 0 });
  assert.deepEqual(hint.target, { type: "foundation", index: 0 });
});

test("hint suggests a tableau move, then reserve to tableau", () => {
  const tableau = emptyTableau();
  tableau[0] = [card("S", 9), card("H", 4)];
  tableau[1] = [card("C", 5)];
  const game = makeGame({
    tableau,
    reserve: [card("D", 6)],
    foundations: [[card("H", 7)], [], [], []],
  });

  const hint = game.findHint();
  assert.equal(hint.reason, "tableau");
  assert.deepEqual(hint.source, { type: "tableau", col: 0, index: 1 });
  assert.deepEqual(hint.target, { type: "tableau", col: 1 });
});

test("hint falls back to drawing, then recycling, then no moves", () => {
  const tableau = emptyTableau();
  tableau[0] = [card("D", 9)];
  const drawing = makeGame({ tableau, stock: [card("C", 2)] });
  assert.deepEqual(drawing.findHint(), { type: "draw" });

  const recycling = makeGame({ tableau, waste: [card("C", 3)] });
  assert.deepEqual(recycling.findHint(), { type: "recycle" });

  const stuck = makeGame({ tableau });
  assert.equal(stuck.findHint(), null);
});

/* ------------------------------------------------------------
   Applying moves + undo
   ------------------------------------------------------------ */

test("moving a run to the tableau and a card to the foundation scores", () => {
  const tableau = emptyTableau();
  tableau[0] = [card("S", 9), card("H", 7), card("S", 6), card("H", 5)];
  tableau[1] = [card("C", 8)];
  const game = makeGame({ tableau, foundations: [[card("S", 8)], [], [], []] });

  const toTableau = game.applyMove(
    { type: "tableau", col: 0, index: 1 },
    { type: "tableau", col: 1 },
  );
  assert.equal(toTableau.ok, true);
  assert.equal(game.score, 0);
  assert.equal(game.moves, 1);

  const toFoundation = game.applyMove(
    { type: "tableau", col: 0, index: 0 },
    { type: "foundation", index: 0 },
  );
  assert.equal(toFoundation.ok, true);
  assert.equal(game.foundations[0].at(-1).id, "S9");
  assert.equal(game.score, 5);
  assert.equal(game.moves, 2);
});

test("undo restores a move and the score", () => {
  const game = makeGame({
    reserve: [card("S", 6)],
    foundations: [[card("S", 5)], [], [], []],
  });

  game.applyMove({ type: "reserve" }, { type: "foundation", index: 0 });
  assert.equal(game.score, 5);
  assert.equal(game.moves, 1);

  assert.equal(game.undo(), true);
  assert.deepEqual(
    game.reserve.map((c) => c.id),
    ["S6"],
  );
  assert.equal(game.score, 0);
  assert.equal(game.moves, 0);
});

test("illegal moves do not mutate state or create undo entries", () => {
  const game = makeGame({ waste: [card("S", 2)] });
  const before = game.snapshot();

  const result = game.applyMove({ type: "waste" }, { type: "foundation", index: 0 });

  assert.equal(result.ok, false);
  assert.deepEqual(game.snapshot(), before);
  assert.equal(game.canUndo, false);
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
  // Lead rank 5: each suit needs 6..13 then 1..3, one card left in play.
  const ordered = (suit) =>
    Array.from({ length: 12 }, (_, i) => card(suit, ((4 + i) % 13) + 1));

  const game = makeGame({
    foundations: [ordered("S"), ordered("H"), ordered("D"), ordered("C")],
    tableau: (() => {
      const t = emptyTableau();
      t[0] = [card("S", 4)];
      t[1] = [card("H", 4)];
      t[2] = [card("D", 4)];
      t[3] = [card("C", 4)];
      return t;
    })(),
  });

  assert.equal(game.canAutoFinish(), true);

  let steps = 0;
  while (game.autoFinishStep()) steps += 1;

  assert.equal(steps, 4);
  assert.equal(game.isWon(), true);
});

test("auto-finish is unavailable while the stock or reserve still has cards", () => {
  const tableau = emptyTableau();
  tableau[0] = [card("S", 6)];

  const withStock = makeGame({ tableau, stock: [card("S", 13, false)] });
  assert.equal(withStock.canAutoFinish(), false);

  const withReserve = makeGame({ tableau, reserve: [card("H", 2)] });
  assert.equal(withReserve.canAutoFinish(), false);
});

test("serialize/fromJSON round-trips a game", () => {
  const game = new Game({ difficulty: "medium", deck: createDeck() });
  game.draw();

  const restored = Game.fromJSON(JSON.parse(JSON.stringify(game.serialize())));

  assert.ok(restored);
  assert.equal(restored.drawMode, 3);
  assert.equal(restored.difficulty, "medium");
  assert.deepEqual(restored.snapshot(), game.snapshot());
  assert.equal(Game.fromJSON({ version: 1, state: {} }), null);
  assert.equal(Game.fromJSON(null), null);
});

test("saves without a difficulty load as easy", () => {
  const game = new Game({ difficulty: "easy", deck: createDeck() });
  const legacy = JSON.parse(JSON.stringify(game.serialize()));
  delete legacy.difficulty;

  const restored = Game.fromJSON(legacy);

  assert.ok(restored);
  assert.equal(restored.difficulty, "easy");
});

test("state validation rejects duplicates and malformed cards", () => {
  const game = freshGame();
  assert.equal(isValidState(game.snapshot()), true);

  const duplicate = game.snapshot();
  duplicate.tableau[0].push(structuredClone(duplicate.stock[0]));
  assert.equal(isValidState(duplicate), false);

  const malformed = game.snapshot();
  malformed.stock[0].rank = 14;
  assert.equal(isValidState(malformed), false);

  const wrongTableau = game.snapshot();
  wrongTableau.tableau.push([], [], []);
  assert.equal(isValidState(wrongTableau), false, "tableau must have four piles");
});

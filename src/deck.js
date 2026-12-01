export const SUITS = [
  { id: "S", symbol: "♠", name: "spades", color: "black" },
  { id: "H", symbol: "♥", name: "hearts", color: "red" },
  { id: "D", symbol: "♦", name: "diamonds", color: "red" },
  { id: "C", symbol: "♣", name: "clubs", color: "black" },
];

export const SUIT_BY_ID = Object.fromEntries(SUITS.map((suit) => [suit.id, suit]));

export const RANKS = [
  "A",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "J",
  "Q",
  "K",
];

export function createDeck() {
  const deck = [];
  for (const suit of SUITS) {
    for (let rank = 1; rank <= 13; rank += 1) {
      deck.push({ id: `${suit.id}${rank}`, suit: suit.id, rank, faceUp: false });
    }
  }
  return deck;
}

export function shuffle(cards, random = Math.random) {
  const shuffled = cards.map((card) => ({ ...card }));
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

export function colorOf(card) {
  return SUIT_BY_ID[card.suit].color;
}

export function rankLabel(card) {
  return RANKS[card.rank - 1];
}

export function cardName(card) {
  return `${rankLabel(card)} of ${SUIT_BY_ID[card.suit].name}`;
}

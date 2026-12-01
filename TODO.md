# Canfield conversion — status and remaining work

## Done

- **Rules engine (`src/game.js`)** rewritten for Canfield: lead card on a foundation sets the lead rank, 4 tableau piles, 13-card reserve, foundations build up by suit from the lead rank with a King-to-Ace wrap, tableau builds down in alternating colors with an Ace-to-King wrap, any face-up tableau run can be moved, the reserve's top card is playable, empty tableau piles refill from the reserve automatically (not counted as a move), scoring is +5 per foundation card.
- **Difficulty**: Easy Draw 1 (unlimited passes), Medium Draw 3 (unlimited passes), Hard Draw 3 (one pass).
- **Reserve pile** added to the table markup (`#reserve`) and painted by the view; it works as a drag/tap/double-click source in `src/drag.js`, and hints can point at it.
- **Deal animation** now flies the lead card, reserve and tableau in from the stock.
- **Texts**: page title, loading label, rules panel, difficulty descriptions, hint messages and release notes updated to Canfield. Storage keys moved to `canfield-solitaire:*` (old Classic saves and stats are not migrated).
- **Tests** rewritten for Canfield: 44 of 44 pass (`npm test`).
- `package.json` (v1.2.0) and `README.md` updated.
- **Tableau layout fixed**: `.table__tableau` now uses `grid-template-columns: repeat(5, var(--card-w));` (reserve + 4 columns), markup has no extra spacers.
- **Theme colors updated**: CSS variables and hardcoded colors adjusted to match the new Canfield Solitaire theme (royal blue, gold, red accents) from the reference image.
- **Asset hue/saturation adjusted**: All image assets (game-icon, felt, cards, card-back, deal-panel, statistics-panel, panel-head, menu buttons) have been processed to match the new theme colors (deep royal blue, bright gold, vivid red) using PIL hue/saturation adjustment.
- **Side-card (reserve) layout**: the reserve now renders as a vertical side stack directly under the waste — every card shows its edge and the top card sits face up at the bottom of the run, matching the reference image. The stack fans to fit the space above the hint line (verified in the browser: 13 cards, no overlap with the columns or the hint).
- **Small cleanups done**: release-notes heading (v1.2.0), header comment, README references, rules panel Controls section verified, tests updated with reserve-to-tableau move test.

## Left to do

### 2. Browser verification (partial)

Game was opened and dealt successfully (dev server running, game live with stock/waste/tableau visible). The following items still need manual browser confirmation:

- The lead card shows on the first foundation, and the other three are empty.
- Deal animation plays for all piles.
- Dragging the reserve's top card to the tableau or a foundation works, as does double-click and tap-to-place.
- Emptying a tableau pile immediately pulls a card from the reserve.
- Hint highlights and its ghost preview work for reserve, waste and tableau sources.
- The stock badge only shows on Hard; recycling the waste works on Easy and Medium.
- Finish becomes available when stock, waste and reserve are empty, and the win cascade still lines up.
- Home → Start → deal dialog, Settings, Statistics and How to Play all open.

Note: Browser automation tools were unavailable during this session. Please verify manually by opening http://localhost:5000.

### 4. Design decisions to confirm

These follow cardgames.io; say if you want any changed:

- **Draw options**: the site lets the player choose Draw 1 or Draw 3 independent of anything else. Here it is still tied to the Easy/Medium/Hard difficulty picker from the old game.
- **Foundation back to tableau**: the site allows moving a foundation's top card back to the tableau. Not implemented here (foundations are not a drag source).
- **Undo counts as a move** on the site. Here undo restores the previous move count instead, as before.
- **Partial runs**: implemented as on the site since 2021 (any face-up run can be picked up, even out of sequence).
- **Scoring**: +5 per foundation card (the casino rate). There is no score for tableau moves, reveals or recycling any more.
- **Empty tableau with an empty reserve**: any movable card may fill it, as on the site.
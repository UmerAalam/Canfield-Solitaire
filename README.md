# Canfield Solitaire

A complete Canfield Solitaire for the browser, built with plain HTML5, CSS and JavaScript. Card motion is powered by [Motion](https://motion.dev/), vendored locally so the game runs fully offline.

The interface follows the FOG visual language in royal blue: a textured felt table, gold-rimmed navy chrome, illustrated menu and dialog frames, and the supplied Classic card art for every suit and rank.

## Run it

```bash
npm start
```

Then open http://localhost:5000. Set `PORT` to serve on another port. The included `serve.mjs` is a zero-dependency static server; any other static server works too. ES modules require HTTP, so opening `index.html` directly from disk will not work.

Run the rules-engine tests with:

```bash
npm test
```

## Home screen

The game opens on a short preloader, then the FOG title page: the illustrated Canfield Solitaire icon above Start, Statistics, Settings, How to Play and Quit over the royal-blue felt.

- **Start game** opens the New game dialog to pick a difficulty — Easy (Draw 1), Medium (Draw 3, unlimited passes) or Hard (Draw 3, one pass) — before the deal. Undo can restore the previous deal afterwards.
- **Continue** appears when an autosaved deal exists and resumes it with its saved difficulty and elapsed time.
- **Statistics** tracks games played and won, win rate, best time, best score and fewest moves. Resetting requires tapping **Reset statistics** twice.
- **Settings** sets the default difficulty and game sounds. Changing the difficulty mid-game starts a new table right away; from the menu it applies to the next game.
- **How to Play** shows the full rules; **Quit** confirms the game is saved and returns to the menu.
- The version stamp sits in the bottom-left corner of every screen.

## Play

- Drag a card or any face-up run between the four tableau columns (Kings wrap onto Aces).
- Or tap a card to select it, then tap any pile to place it; legal targets glow.
- Drag a card to a foundation (each suit builds up from the lead rank, wrapping King to Ace), or double-click / double-tap it to send it home.
- Play the top card of the reserve; an emptied tableau pile is refilled from the reserve automatically.
- Click the stock to deal; Easy turns one card, Medium and Hard turn three. Click the empty stock to recycle the waste; Hard allows only one pass.
- Difficulty sets the draw — Easy is Draw 1, Medium and Hard are Draw 3 — and the passes through the stock; the badge on the stock shows the current pass on Hard.
- **Hint** highlights a useful move (or tells you to draw) when you are stuck.
- **?** opens the in-game rules; Escape or a backdrop click closes it.
- **Undo** (Ctrl+Z / Cmd+Z) steps back through moves, draws and recycles, and restores the previous deal after a New Game.
- **Finish** plays out the endgame automatically once the stock, waste and reserve are empty.
- **New** or changing difficulty starts a fresh deal.
- **Setting** opens the table settings without leaving the game.

## Design

The table is a royal-blue felt photograph lit with a radial glow and a soft vignette. Chrome is glossy navy with a gold rim: a full-width capsule HUD on the table, a dark rounded dock for the main actions, and crown-bannered panels for dialogs. The Statistics dialog uses the supplied panel artwork whole: its ornate frame, crown banner and Back button wrap the live stats as a nine-slice border. Emerald gems accent the game icon and the illustrated buttons.

Baloo 2 carries the rounded interface type and is vendored with its OFL license, so the game remains offline-first. The card faces come from a single 13-by-4 art sheet covering diamonds, hearts, spades and clubs; the sheet is positioned by suit row and rank column so every card shares one cached image. The supplied ornate card back is recolored to royal blue to sit with the table and is used for the stock, face-down tableau cards and flips.

Interface icons (back, help, new game, score, time, moves, settings, hint, undo and recycle) are [Lucide](https://lucide.dev) glyphs inlined as a single SVG sprite under the ISC licence; the suit pips remain bespoke, and the menu buttons keep their illustrated art.

Motion is applied with springs and FLIP: cards deal in an arc with a delayed turn-over, moves use spring transitions, the logo and menu settle on load, and foundations cascade on a win.

## Features

- Animated preloader and a FOG title page with Start game, Continue, Statistics, Settings, How to Play and Quit
- Royal-blue felt room with glossy gold-rimmed chrome and illustrated menu art
- Single blue theme with no theme toggle or theme state to manage
- Local statistics panel (played, won, win rate, best time/score/moves) with a two-step reset
- Canfield rules: 4 tableau piles, 13-card reserve, 4 foundations building from the lead rank with King-to-Ace wrap, stock and waste
- Difficulty modes that set the draw and stock passes: Easy (Draw 1), Medium (Draw 3, unlimited passes), Hard (Draw 3, one pass)
- Supplied FOG audio for card picks, flips, moves, hints, undo, set completions, wins and records, with a persisted sound toggle
- Face-up run moves from any card onward, required reserve fills for empty tableau piles, and the Canfield Solitaire icon and illustrated menu art
- Pointer-driven drag and drop with drop-target feedback and spring snap-back
- Tap-to-select / tap-to-place alternative for touch, with legal targets highlighted
- Double-click / double-tap auto-move to the foundations
- Priority-based hint finder and an in-game rules dialog (`?`)
- Motion-powered arced deal with delayed flips, draw, FLIP move, recycle, shake and victory cascade animations
- Scoring, move counter, and a timer that pauses while the tab is hidden
- Animated auto-finish and a crown-banner win panel with final score, time and moves
- Autosave to `localStorage` after every action, restored on reload with the elapsed time
- Keyboard-accessible stock and controls, visible focus, responsive layout for desktop and mobile
- Respects `prefers-reduced-motion`

## Stack

| Layer | Choice |
| --- | --- |
| Markup | HTML5 |
| Styling | CSS3 (custom properties, 3D transforms) |
| Logic | Vanilla JavaScript (ES modules) |
| Animation | Motion 14 (vendored UMD build) |
| Interaction | Pointer Events |
| Persistence | localStorage |
| Build step | none |

## Project layout

```
index.html          preloader, title page, game shell and dialogs
styles.css          FOG design tokens, chrome, cards and responsive sizing
src/app.js          screen flow, statistics, timer, autosave, win flow
src/game.js         pure Canfield rules engine
src/deck.js         deck, suits and ranks
src/view.js         DOM renderer and Motion animations
src/drag.js         pointer drag-and-drop controller
src/motion.js       reduced-motion-aware Motion wrapper
vendor/motion.js    Motion 14.10.0
vendor/fonts/       Baloo 2 and Fraunces (OFL)
assets/fog/         felt texture, card sheet, card back, game icon, menu buttons,
                    panel header and the whole statistics panel
tests/              Node test-runner unit tests
serve.mjs           zero-dependency static server
```

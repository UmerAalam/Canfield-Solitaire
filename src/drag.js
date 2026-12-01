import { animate } from "./motion.js";

const DRAG_THRESHOLD = 5;
const DOUBLE_TAP_MS = 340;

export class DragController {
  constructor({ game, table, layer, onMove, onAuto, onInvalid, onPick, onPutback }) {
    this.game = game;
    this.table = table;
    this.layer = layer;
    this.onMove = onMove;
    this.onAuto = onAuto;
    this.onInvalid = onInvalid;
    this.onPick = onPick;
    this.onPutback = onPutback;

    this.pending = null;
    this.drag = null;
    this.lastTap = null;
    this.selected = null;
    this.disabled = false;

    this.handlePointerDown = this.handlePointerDown.bind(this);
    this.handlePointerMove = this.handlePointerMove.bind(this);
    this.handlePointerUp = this.handlePointerUp.bind(this);
    this.handlePointerCancel = this.handlePointerCancel.bind(this);
    this.handleKeyDown = this.handleKeyDown.bind(this);
  }

  attach() {
    this.table.addEventListener("pointerdown", this.handlePointerDown);
    document.addEventListener("keydown", this.handleKeyDown);
    this.table.addEventListener("contextmenu", (event) => {
      if (event.target.closest(".card")) event.preventDefault();
    });
  }

  /* ------------------------------------------------------------
     Pointer lifecycle
     ------------------------------------------------------------ */

  handlePointerDown(event) {
    if (this.disabled) return;
    if (event.isPrimary === false) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (this.pending || this.drag) return;

    const cardEl = event.target.closest(".card");

    if (cardEl && this.table.contains(cardEl)) {
      const pile = cardEl.dataset.pile;

      if (pile === "waste" || pile === "reserve" || pile === "tableau") {
        let sourceEl = cardEl;

        // Only the top card of the waste or reserve is movable. Redirect hits
        // on lower stacked cards to the topmost one.
        if (pile === "waste" || pile === "reserve") {
          const top = (
            pile === "waste" ? this.game.waste : this.game.reserve
          ).at(-1);
          const topEl = top
            ? this.table.querySelector(
                `.card[data-card-id="${top.id}"][data-pile="${pile}"]`,
              )
            : null;
          if (topEl) sourceEl = topEl;
        }

        const source = this.sourceOf(sourceEl);
        if (source && this.game.getSourceCards(source)) {
          this.pending = {
            el: sourceEl,
            source,
            startX: event.clientX,
            startY: event.clientY,
            pointerId: event.pointerId,
          };

          window.addEventListener("pointermove", this.handlePointerMove, { passive: false });
          window.addEventListener("pointerup", this.handlePointerUp);
          window.addEventListener("pointercancel", this.handlePointerCancel);
          return;
        }
      }
    }

    // A tap while a card is selected resolves against whatever pile sits under
    // the pointer — face-down cards, empty columns and foundations included.
    if (!this.selected) return;

    const pileEl = event.target.closest('[data-drop="tableau"], [data-drop="foundation"]');
    if (!pileEl || !this.table.contains(pileEl)) return;

    this.pending = {
      el: pileEl,
      source: null,
      target: this.targetOfPile(pileEl),
      startX: event.clientX,
      startY: event.clientY,
      pointerId: event.pointerId,
    };

    window.addEventListener("pointermove", this.handlePointerMove, { passive: false });
    window.addEventListener("pointerup", this.handlePointerUp);
    window.addEventListener("pointercancel", this.handlePointerCancel);
  }

  handlePointerMove(event) {
    const activeId = this.pending?.pointerId ?? this.drag?.pointerId;
    if (event.pointerId !== activeId) return;

    if (this.pending) {
      // A tap that starts on a pile (not a card) is a placement, never a drag.
      if (!this.pending.source) return;

      const dx = event.clientX - this.pending.startX;
      const dy = event.clientY - this.pending.startY;
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;

      event.preventDefault();
      this.beginDrag();
      if (!this.drag) return;
    }

    if (!this.drag) return;
    event.preventDefault();

    this.drag.dx = event.clientX - this.drag.startX;
    this.drag.dy = event.clientY - this.drag.startY;

    for (const { clone } of this.drag.entries) {
      clone.style.transform = `translate3d(${this.drag.dx}px, ${this.drag.dy}px, 0)`;
    }

    this.updateTarget(event.clientX, event.clientY);
  }

  handlePointerUp(event) {
    if (this.pending) {
      if (event.pointerId !== this.pending.pointerId) return;

      const pending = this.pending;
      const moved = Math.hypot(
        event.clientX - pending.startX,
        event.clientY - pending.startY,
      ) >= DRAG_THRESHOLD;

      this.pending = null;
      this.endListeners();

      if (!moved) {
        if (pending.source) this.handleTap(pending.el, pending.source);
        else this.handlePlaceTap(pending.el, pending.target);
      }
      return;
    }

    if (!this.drag) {
      this.endListeners();
      return;
    }

    if (event.pointerId !== this.drag.pointerId) return;

    const drag = this.drag;
    const hover = drag.target;

    this.clearHighlights();
    this.endListeners();

    if (hover?.valid) {
      const result = this.game.applyMove(drag.source, hover.target);
      const draggedIds = new Set(result.ok ? result.cards.map((card) => card.id) : []);

      this.finishDrag();

      if (result.ok) this.onMove({ ...result, draggedIds, target: hover.target });
    } else {
      this.snapBack();
    }
  }

  handlePointerCancel(event) {
    if (this.pending && event.pointerId === this.pending.pointerId) {
      this.pending = null;
      this.endListeners();
      return;
    }

    if (this.drag && event.pointerId === this.drag.pointerId) {
      this.endListeners();
      this.snapBack();
    }
  }

  endListeners() {
    window.removeEventListener("pointermove", this.handlePointerMove);
    window.removeEventListener("pointerup", this.handlePointerUp);
    window.removeEventListener("pointercancel", this.handlePointerCancel);
  }

  sourceOf(cardEl) {
    const pile = cardEl.dataset.pile;

    if (pile === "waste") return { type: "waste" };

    if (pile === "reserve") return { type: "reserve" };

    if (pile === "tableau") {
      return {
        type: "tableau",
        col: Number(cardEl.dataset.col),
        index: Number(cardEl.dataset.position),
      };
    }

    return null;
  }

  /* ------------------------------------------------------------
     Drag state
     ------------------------------------------------------------ */

  beginDrag() {
    const pending = this.pending;
    if (!pending) return;

    const alreadyPicked = this.selected?.el === pending.el;
    this.clearSelection();
    const cards = this.game.getSourceCards(pending.source);
    if (!cards) {
      this.pending = null;
      this.endListeners();
      return;
    }

    if (!alreadyPicked) this.onPick?.();

    let sourceEls;

    if (pending.source.type === "waste" || pending.source.type === "reserve") {
      sourceEls = [pending.el];
    } else {
      const column = pending.el.closest(".column");
      sourceEls = [...column.querySelectorAll(".card")].filter(
        (el) => Number(el.dataset.position) >= pending.source.index,
      );
    }

    const entries = sourceEls.map((cardEl) => {
      const rect = cardEl.getBoundingClientRect();
      const clone = cardEl.cloneNode(true);

      clone.classList.add("is-dragging");
      clone.removeAttribute("data-card-id");
      clone.style.position = "fixed";
      clone.style.left = `${rect.left}px`;
      clone.style.top = `${rect.top}px`;
      clone.style.width = `${rect.width}px`;
      clone.style.height = `${rect.height}px`;
      clone.style.transform = "translate3d(0, 0, 0)";

      this.layer.append(clone);
      cardEl.classList.add("is-source");
      cardEl.classList.remove("is-lifting");

      return { clone, original: cardEl };
    });

    this.drag = {
      source: pending.source,
      cards,
      entries,
      pointerId: pending.pointerId,
      startX: pending.startX,
      startY: pending.startY,
      dx: 0,
      dy: 0,
      target: null,
    };

    this.pending = null;
    this.lastTap = null;
    document.body.classList.add("is-dragging");
  }

  updateTarget(x, y) {
    let hover = null;
    const candidates = this.table.querySelectorAll(
      '[data-drop="tableau"], [data-drop="foundation"]',
    );

    for (const el of candidates) {
      const rect = el.getBoundingClientRect();
      const pad = 8;

      const inside =
        x >= rect.left - pad &&
        x <= rect.right + pad &&
        y >= rect.top - pad &&
        y <= rect.bottom + pad;

      if (!inside) continue;

      const target =
        el.dataset.drop === "tableau"
          ? { type: "tableau", col: Number(el.dataset.col) }
          : { type: "foundation", index: Number(el.dataset.index) };

      if (
        this.drag.source.type === "tableau" &&
        target.type === "tableau" &&
        target.col === this.drag.source.col
      ) {
        continue;
      }

      const valid = this.game.canDrop(this.drag.source, target);
      if (!hover || (valid && !hover.valid)) {
        hover = { el, target, valid };
      }
    }

    if (this.drag.target?.el !== hover?.el) {
      this.clearHighlights();
      if (hover) hover.el.classList.add(hover.valid ? "is-drop-ok" : "is-drop-bad");
    }

    this.drag.target = hover;
  }

  clearHighlights() {
    this.table
      .querySelectorAll(".is-drop-ok, .is-drop-bad")
      .forEach((el) => el.classList.remove("is-drop-ok", "is-drop-bad"));
  }

  finishDrag() {
    if (!this.drag) return;

    for (const { clone, original } of this.drag.entries) {
      clone.remove();
      original.classList.remove("is-source");
    }

    this.drag = null;
    document.body.classList.remove("is-dragging");
    this.clearHighlights();
  }

  snapBack() {
    const drag = this.drag;
    if (!drag) return;

    this.onPutback?.();

    const finished = drag.entries.map(({ clone }) => {
      const controls = animate(
        clone,
        { x: [drag.dx, 0], y: [drag.dy, 0] },
        { type: "spring", stiffness: 480, damping: 34 },
      );
      return controls.finished ?? Promise.resolve();
    });

    Promise.allSettled(finished).then(() => {
      if (this.drag === drag) this.finishDrag();
    });
    window.setTimeout(() => {
      if (this.drag === drag) this.finishDrag();
    }, 700);
  }

  /* ------------------------------------------------------------
     Tap to select, tap to place
     ------------------------------------------------------------ */

  handleTap(el, source) {
    const key = el.dataset.cardId;
    const now = performance.now();
    const last = this.lastTap;

    if (last && last.key === key && now - last.time < DOUBLE_TAP_MS) {
      this.lastTap = null;
      this.clearSelection();
      const result = this.game.autoMove(source);

      if (result.ok) this.onAuto(result);
      else this.onInvalid?.(el);
      return;
    }

    if (this.selected) {
      const target = this.targetOfTap(source);

      if (target && this.tryMoveTo(target)) return;

      // Tapping a different movable card switches the selection instead of
      // silently doing nothing.
      if (this.selected.el !== el && this.game.getSourceCards(source)) {
        this.select(source, el);
      }

      this.lastTap = { key, time: now };
      return;
    }

    this.select(source, el);
    this.lastTap = { key, time: now };
  }

  targetOfTap(source) {
    if (source.type === "tableau") {
      return { type: "tableau", col: source.col };
    }
    return null;
  }

  targetOfPile(pileEl) {
    return pileEl.dataset.drop === "tableau"
      ? { type: "tableau", col: Number(pileEl.dataset.col) }
      : { type: "foundation", index: Number(pileEl.dataset.index) };
  }

  handlePlaceTap(pileEl, target) {
    if (!this.selected) return;

    const { source } = this.selected;

    // Tapping the pile the selected run already sits on just cancels.
    if (
      (target.type === "tableau" && source.type === "tableau" && target.col === source.col) ||
      (target.type === "foundation" && source.type === "foundation")
    ) {
      this.clearSelection();
      return;
    }

    if (this.tryMoveTo(target)) return;

    this.onInvalid?.(pileEl);
    this.clearSelection();
  }

  handleKeyDown(event) {
    if (event.key === "Escape" && this.selected) {
      this.onPutback?.();
      this.clearSelection();
    }
  }

  select(source, el) {
    this.clearSelection();
    this.selected = { source, el };
    el.classList.add("is-selected");
    this.onPick?.();

    for (const targetEl of this.table.querySelectorAll('[data-drop="tableau"]')) {
      const target = { type: "tableau", col: Number(targetEl.dataset.col) };
      if (this.game.canDrop(source, target)) targetEl.classList.add("is-move-ok");
    }

    for (const targetEl of this.table.querySelectorAll('[data-drop="foundation"]')) {
      const target = { type: "foundation", index: Number(targetEl.dataset.index) };
      if (this.game.canDrop(source, target)) targetEl.classList.add("is-move-ok");
    }
  }

  clearSelection() {
    if (!this.selected) return;
    this.selected.el.classList.remove("is-selected");
    this.selected = null;

    for (const el of this.table.querySelectorAll(".is-move-ok")) {
      el.classList.remove("is-move-ok");
    }
  }

  tryMoveTo(target) {
    if (!this.selected) return false;

    const { source } = this.selected;
    if (!this.game.canDrop(source, target)) return false;

    const result = this.game.applyMove(source, target);
    if (!result.ok) return false;

    const draggedIds = new Set(result.cards.map((card) => card.id));
    this.clearSelection();
    this.onMove({ ...result, draggedIds });
    return true;
  }
}

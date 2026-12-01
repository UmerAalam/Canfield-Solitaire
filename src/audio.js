const LIBRARY = {
  click: { file: "button_click.wav", volume: 0.32, voices: 2 },
  pick: { file: "card_pick.wav", volume: 0.28, voices: 3 },
  putback: { file: "card_putback.wav", volume: 0.3, voices: 3 },
  fit: { file: "card_fit-start.wav", volume: 0.4, voices: 3 },
  flip: { file: "card_flip.wav", volume: 0.34, voices: 4 },
  auto: { file: "card_auto_move.wav", volume: 0.42, voices: 3 },
  complete: { file: "car_moveto_completeset.wav", volume: 0.5, voices: 2 },
  hint: { file: "hint.wav", volume: 0.42, voices: 1 },
  undo: { file: "undo.wav", volume: 0.42, voices: 2 },
  win: { file: "game_complete.wav", volume: 0.52, voices: 1 },
  lose: { file: "game_over.wav", volume: 0.4, voices: 1 },
  record: { file: "high_score_time.wav", volume: 0.46, voices: 1 },
};

const BASE = "assets/fog/audio/";

export class Sound {
  constructor({ enabled = true } = {}) {
    this.enabled = enabled;
    this.pools = new Map();
    this.cursor = 0;

    for (const name of Object.keys(LIBRARY)) this.pool(name);
  }

  pool(name) {
    const cached = this.pools.get(name);
    if (cached) return cached;

    const entry = LIBRARY[name];
    if (!entry) return [];

    const voices = Array.from({ length: entry.voices }, () => {
      const audio = new Audio(`${BASE}${entry.file}`);
      audio.preload = "auto";
      audio.volume = entry.volume;
      return audio;
    });

    this.pools.set(name, voices);
    return voices;
  }

  play(name, delay = 0) {
    if (!this.enabled) return;

    if (delay > 0) {
      window.setTimeout(() => this.play(name), delay);
      return;
    }

    const voices = this.pool(name);
    if (!voices.length) return;

    let voice = voices.find((audio) => audio.paused || audio.ended);
    if (!voice) {
      voice = voices[this.cursor % voices.length];
      this.cursor += 1;
    }

    try {
      voice.currentTime = 0;
      const started = voice.play();
      started?.catch?.(() => {});
    } catch {
      // Audio is a nicety; never let a blocked clip break play.
    }
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);

    if (!this.enabled) {
      for (const voices of this.pools.values()) {
        for (const audio of voices) audio.pause();
      }
    }
  }

  /** One promise per sound, resolved once its first voice can play. */
  preloadTasks() {
    return [...this.pools.values()].map(
      (voices) =>
        new Promise((resolve) => {
          const audio = voices[0];
          if (!audio || audio.readyState >= 2) {
            resolve();
            return;
          }

          let timer = 0;
          const settle = () => {
            audio.removeEventListener("loadeddata", settle);
            audio.removeEventListener("error", settle);
            window.clearTimeout(timer);
            resolve();
          };

          audio.addEventListener("loadeddata", settle);
          audio.addEventListener("error", settle);
          timer = window.setTimeout(settle, 20000);
        }),
    );
  }
}

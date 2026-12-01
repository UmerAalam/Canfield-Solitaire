import test from "node:test";
import assert from "node:assert/strict";

class FakeAudio {
  constructor(src) {
    this.src = src;
    this.preload = "";
    this.volume = 1;
    this.currentTime = 0;
    this.paused = true;
    this.ended = false;
    this.playCalls = 0;
  }

  play() {
    this.playCalls += 1;
    this.paused = false;
    return Promise.resolve();
  }

  pause() {
    this.paused = true;
  }
}

globalThis.Audio = FakeAudio;
globalThis.window = { setTimeout };

const { Sound } = await import("../src/audio.js");

const voicesOf = (sound, name) => sound.pools.get(name);

test("preloads a voice pool for every sound", () => {
  const sound = new Sound();
  assert.equal(sound.pools.size, 12);

  for (const voices of sound.pools.values()) {
    assert.ok(voices.length >= 1);
    for (const audio of voices) assert.ok(audio.src.endsWith(".wav"));
  }
});

test("play starts an idle voice at the recorded volume", () => {
  const sound = new Sound();
  const [voice] = voicesOf(sound, "win");

  sound.play("win");

  assert.equal(voice.playCalls, 1);
  assert.equal(voice.paused, false);
  assert.equal(voice.volume, 0.52);
});

test("repeated playback rotates through the pool instead of cutting a voice off", () => {
  const sound = new Sound();
  const voices = voicesOf(sound, "flip");

  sound.play("flip");
  sound.play("flip");

  assert.equal(voices[0].playCalls, 1);
  assert.equal(voices[1].playCalls, 1);
});

test("disabled sound blocks playback and pauses anything already running", () => {
  const sound = new Sound();
  const [voice] = voicesOf(sound, "click");

  sound.play("click");
  assert.equal(voice.paused, false);

  sound.setEnabled(false);
  assert.equal(voice.paused, true);

  sound.play("click");
  assert.equal(voice.playCalls, 1);
});

test("delayed playback waits before starting", async () => {
  const sound = new Sound();
  const [voice] = voicesOf(sound, "putback");

  sound.play("putback", 20);
  assert.equal(voice.playCalls, 0);

  await new Promise((resolve) => setTimeout(resolve, 35));
  assert.equal(voice.playCalls, 1);
});

test("unknown sounds are ignored", () => {
  const sound = new Sound();
  assert.doesNotThrow(() => sound.play("missing"));
});

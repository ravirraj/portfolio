import { DIALOGUES, SPRITE_SPEC, type Facing, type MascotState } from "./types";

export interface MascotRuntime {
  state: MascotState;
  frame: number;
  facing: Facing;
  gazeCol: 0 | 1 | 2;
  gazeRow: 0 | 1 | 2;
  offsetX: number; // 0 = anchored right, negative = walked left
  mood: number; // 0 (calm) -> 10 (furious)
  dialogue: string | null;
}

interface InternalContext {
  state: MascotState;
  stateEnteredAt: number;
  stateDurationMs: number | null;
  frame: number;
  frameElapsedMs: number;
  facing: Facing;
  offsetX: number;
  walkTargetX: number;
  mood: number;
  clickTimestamps: number[];
  lastActivityAt: number;
  lastDialogueAt: number;
  dialogue: string | null;
  dialogueUntil: number;
  pointerX: number | null;
  pointerY: number | null;
  reducedMotion: boolean;
}

const FRAME_INTERVAL_MS: Record<MascotState, number> = {
  idle: 520,
  blinking: 160,
  looking_left: 400,
  looking_right: 400,
  looking_up: 400,
  looking_down: 400,
  walking: 150,
  happy: 220,
  surprised: 180,
  annoyed: 240,
  comically_angry: 130,
  sitting: 600,
  sleeping: 700,
  waking_up: 280,
  celebrating: 170,
};

const PERSONAL_SPACE_PX = 120;
const MAX_WANDER_LEFT_PX = -96;
const SIT_AFTER_MS = 14_000;
const SLEEP_AFTER_MS = 28_000;

export class MascotEngine {
  private ctx: InternalContext;
  private onDialogueChange?: (dialogue: string | null) => void;

  constructor(
    reducedMotion: boolean,
    onDialogueChange?: (dialogue: string | null) => void,
  ) {
    const now = performance.now();
    this.onDialogueChange = onDialogueChange;
    this.ctx = {
      state: "idle",
      stateEnteredAt: now,
      stateDurationMs: null,
      frame: 0,
      frameElapsedMs: 0,
      facing: "left",
      offsetX: 0,
      walkTargetX: 0,
      mood: 0,
      clickTimestamps: [],
      lastActivityAt: now,
      lastDialogueAt: 0,
      dialogue: null,
      dialogueUntil: 0,
      pointerX: null,
      pointerY: null,
      reducedMotion,
    };
  }

  setReducedMotion(reduced: boolean) {
    this.ctx.reducedMotion = reduced;
    if (reduced && this.ctx.state === "walking") {
      this.transition("idle", null);
    }
  }

  private transition(
    next: MascotState,
    durationMs: number | null,
    now = performance.now(),
  ) {
    if (this.ctx.state === next && durationMs === null) return;
    this.ctx.state = next;
    this.ctx.stateEnteredAt = now;
    this.ctx.stateDurationMs = durationMs;
    this.ctx.frame = 0;
    this.ctx.frameElapsedMs = 0;
  }

  private maybeSpeak(state: MascotState, force = false, now = performance.now()) {
    const lines = DIALOGUES[state];
    if (!lines || lines.length === 0) return;
    if (!force && now - this.ctx.lastDialogueAt < 5500) return;
    if (!force && Math.random() > 0.45) return;

    const line = lines[Math.floor(Math.random() * lines.length)];
    this.ctx.dialogue = line;
    this.ctx.dialogueUntil = now + 2200;
    this.ctx.lastDialogueAt = now;
    this.onDialogueChange?.(line);
  }

  handlePointerMove(
    clientX: number,
    clientY: number,
    spriteCenterX: number,
    spriteCenterY: number,
  ) {
    const now = performance.now();
    this.ctx.pointerX = clientX;
    this.ctx.pointerY = clientY;

    const wasResting =
      this.ctx.state === "sleeping" || this.ctx.state === "sitting";
    this.ctx.lastActivityAt = now;

    if (this.ctx.state === "sleeping") {
      this.transition("waking_up", 700, now);
      return;
    }

    if (wasResting && this.ctx.state === "sitting") {
      this.transition("idle", null, now);
    }

    const dx = clientX - spriteCenterX;
    const dy = clientY - spriteCenterY;
    const dist = Math.hypot(dx, dy);

    // Avoid interrupting expressive reactions
    if (
      this.ctx.state === "happy" ||
      this.ctx.state === "surprised" ||
      this.ctx.state === "annoyed" ||
      this.ctx.state === "comically_angry" ||
      this.ctx.state === "celebrating" ||
      this.ctx.state === "waking_up" ||
      this.ctx.state === "walking"
    ) {
      return;
    }

    if (dist < PERSONAL_SPACE_PX) {
      this.ctx.facing = dx < 0 ? "left" : "right";
      if (Math.abs(dy) > Math.abs(dx) * 1.15) {
        this.transition(dy < 0 ? "looking_up" : "looking_down", 600, now);
      } else {
        this.transition(dx < 0 ? "looking_left" : "looking_right", 600, now);
      }
    }
  }

  handleClick() {
    const now = performance.now();
    this.ctx.lastActivityAt = now;

    if (this.ctx.state === "sleeping") {
      this.transition("waking_up", 700, now);
      return;
    }

    // Prune clicks older than 4.5s for rapid-click escalation
    this.ctx.clickTimestamps = this.ctx.clickTimestamps.filter(
      (t) => now - t < 4500,
    );
    this.ctx.clickTimestamps.push(now);

    const recentCount = this.ctx.clickTimestamps.length;
    this.ctx.mood = Math.min(10, this.ctx.mood + 2.5);

    if (recentCount >= 5 || this.ctx.mood >= 8) {
      this.transition("comically_angry", 1800, now);
      this.maybeSpeak("comically_angry", true, now);
      return;
    }

    if (recentCount >= 3 || this.ctx.mood >= 5) {
      this.transition("annoyed", 1400, now);
      this.maybeSpeak("annoyed", true, now);
      return;
    }

    if (recentCount === 2) {
      this.transition("surprised", 1000, now);
      this.maybeSpeak("surprised", false, now);
      return;
    }

    this.transition("happy", 1200, now);
    this.maybeSpeak("happy", false, now);
  }

  triggerCelebrate() {
    const now = performance.now();
    this.ctx.lastActivityAt = now;
    this.ctx.mood = 0;
    this.transition("celebrating", 2600, now);
    this.maybeSpeak("celebrating", true, now);
  }

  tick(dtMs: number, spriteCenterX: number, spriteCenterY: number): MascotRuntime {
    const now = performance.now();

    // Clear expired dialogue
    if (this.ctx.dialogue && now >= this.ctx.dialogueUntil) {
      this.ctx.dialogue = null;
      this.onDialogueChange?.(null);
    }

    // Gradual mood recovery
    if (this.ctx.mood > 0 && now - this.ctx.lastActivityAt > 1800) {
      this.ctx.mood = Math.max(0, this.ctx.mood - dtMs * 0.0012);
    }

    // Timed state completion
    if (
      this.ctx.stateDurationMs !== null &&
      now - this.ctx.stateEnteredAt >= this.ctx.stateDurationMs
    ) {
      if (this.ctx.state === "waking_up") {
        this.transition("idle", null, now);
      } else {
        this.transition("idle", null, now);
      }
    }

    // Inactivity transitions (idle -> sitting -> sleeping)
    const idleFor = now - this.ctx.lastActivityAt;
    if (
      this.ctx.state === "idle" &&
      idleFor >= SIT_AFTER_MS &&
      idleFor < SLEEP_AFTER_MS
    ) {
      this.transition("sitting", null, now);
    } else if (
      (this.ctx.state === "idle" || this.ctx.state === "sitting") &&
      idleFor >= SLEEP_AFTER_MS
    ) {
      this.transition("sleeping", null, now);
      this.maybeSpeak("sleeping", false, now);
    }

    // Occasional idle blink or bounded wander
    if (this.ctx.state === "idle" && !this.ctx.reducedMotion) {
      const inStateFor = now - this.ctx.stateEnteredAt;
      if (inStateFor > 2800 && Math.random() < 0.008) {
        this.transition("blinking", 180, now);
      } else if (inStateFor > 4200 && Math.random() < 0.004) {
        const nextTarget =
          Math.random() < 0.5 ? 0 : Math.round(Math.random() * MAX_WANDER_LEFT_PX);
        if (Math.abs(nextTarget - this.ctx.offsetX) > 12) {
          this.ctx.walkTargetX = nextTarget;
          this.ctx.facing = nextTarget < this.ctx.offsetX ? "left" : "right";
          this.transition("walking", 2600, now);
        }
      }
    }

    // Gaze tracking while idle across the viewport
    let gazeCol: 0 | 1 | 2 = 1;
    let gazeRow: 0 | 1 | 2 = 1;
    if (
      this.ctx.state === "idle" &&
      this.ctx.pointerX !== null &&
      this.ctx.pointerY !== null
    ) {
      const dx = this.ctx.pointerX - spriteCenterX;
      const dy = this.ctx.pointerY - spriteCenterY;
      const dist = Math.hypot(dx, dy);
      if (dist >= 36) {
        gazeCol = dx < -60 ? 0 : dx > 60 ? 2 : 1;
        gazeRow = dy < -60 ? 0 : dy > 60 ? 2 : 1;
        this.ctx.facing = dx < 0 ? "left" : "right";
      }
    }

    // Walking motion
    if (this.ctx.state === "walking" && !this.ctx.reducedMotion) {
      const diff = this.ctx.walkTargetX - this.ctx.offsetX;
      const step = Math.sign(diff) * Math.min(Math.abs(diff), dtMs * 0.036);
      this.ctx.offsetX += step;
      if (Math.abs(this.ctx.walkTargetX - this.ctx.offsetX) < 1) {
        this.ctx.offsetX = this.ctx.walkTargetX;
        this.transition("idle", null, now);
      }
    }

    // Advance animation frame
    const frameCount = SPRITE_SPEC.framesPerState[this.ctx.state];
    const interval = FRAME_INTERVAL_MS[this.ctx.state];
    this.ctx.frameElapsedMs += dtMs;
    if (this.ctx.frameElapsedMs >= interval) {
      this.ctx.frameElapsedMs %= interval;
      if (!this.ctx.reducedMotion || this.ctx.state === "sleeping") {
        this.ctx.frame = (this.ctx.frame + 1) % frameCount;
      }
    }

    return {
      state: this.ctx.state,
      frame: this.ctx.frame,
      facing: this.ctx.facing,
      gazeCol,
      gazeRow,
      offsetX: this.ctx.offsetX,
      mood: this.ctx.mood,
      dialogue: this.ctx.dialogue,
    };
  }
}

export type MascotState =
  | "idle"
  | "blinking"
  | "looking_left"
  | "looking_right"
  | "looking_up"
  | "looking_down"
  | "walking"
  | "happy"
  | "surprised"
  | "annoyed"
  | "comically_angry"
  | "sitting"
  | "sleeping"
  | "waking_up"
  | "celebrating";

export type Facing = "left" | "right";

export interface SpriteSpec {
  logicalWidth: number;
  logicalHeight: number;
  displayWidth: number;
  displayHeight: number;
  framesPerState: Record<MascotState, number>;
}

/**
 * Sprite dimensions and frame counts for the Thorfinn chibi pixel-art bust PFP.
 * All frames share a 32x32 logical pixel grid rendered crisp at 84x84px.
 */
export const SPRITE_SPEC: SpriteSpec = {
  logicalWidth: 32,
  logicalHeight: 32,
  displayWidth: 84,
  displayHeight: 84,
  framesPerState: {
    idle: 2,
    blinking: 1,
    looking_left: 1,
    looking_right: 1,
    looking_up: 1,
    looking_down: 1,
    walking: 2,
    happy: 2,
    surprised: 2,
    annoyed: 2,
    comically_angry: 2,
    sitting: 2,
    sleeping: 2,
    waking_up: 2,
    celebrating: 3,
  },
};

export const DIALOGUES: Partial<Record<MascotState, readonly string[]>> = {
  happy: ["Hm?", "I have no enemies..."],
  surprised: ["Hm?", "Whoa."],
  annoyed: ["Again?", "Quit poking."],
  comically_angry: ["Enough already.", "Seriously?!"],
  sleeping: ["Let me rest."],
  celebrating: ["Clean move.", "Well played."],
};

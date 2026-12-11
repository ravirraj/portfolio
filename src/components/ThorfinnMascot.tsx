"use client";

import { useEffect, useRef, useState } from "react";
import { MascotEngine, type MascotRuntime } from "@/lib/mascot/fsm";
import { SPRITE_SPEC } from "@/lib/mascot/types";

export const CHESS_SOLVED_EVENT = "portfolio:chess-solved";

const DIRECTIONS_URL = "/mascots/thorfinn-directions.png";
const REACTIONS_URL = "/mascots/thorfinn-reactions.png";

function getSpritePosition(runtime: MascotRuntime): {
  sheet: string;
  pos: string;
} {
  switch (runtime.state) {
    case "blinking":
      return { sheet: REACTIONS_URL, pos: "0% 0%" };
    case "happy":
      return {
        sheet: REACTIONS_URL,
        pos: runtime.frame % 2 === 0 ? "50% 0%" : "100% 0%",
      };
    case "surprised":
      return { sheet: REACTIONS_URL, pos: "0% 50%" };
    case "annoyed":
      return { sheet: REACTIONS_URL, pos: "50% 50%" };
    case "comically_angry":
      return { sheet: REACTIONS_URL, pos: "100% 50%" };
    case "sleeping":
      return { sheet: REACTIONS_URL, pos: "0% 100%" };
    case "waking_up":
      return { sheet: REACTIONS_URL, pos: "50% 100%" };
    case "celebrating":
      return { sheet: REACTIONS_URL, pos: "100% 100%" };
    case "looking_left":
      return { sheet: DIRECTIONS_URL, pos: "0% 50%" };
    case "looking_right":
      return { sheet: DIRECTIONS_URL, pos: "100% 50%" };
    case "looking_up":
      return { sheet: DIRECTIONS_URL, pos: "50% 0%" };
    case "looking_down":
    case "sitting":
      return { sheet: DIRECTIONS_URL, pos: "50% 100%" };
    default: {
      const x = runtime.gazeCol * 50;
      const y = runtime.gazeRow * 50;
      return { sheet: DIRECTIONS_URL, pos: `${x}% ${y}%` };
    }
  }
}

export function ThorfinnMascot() {
  const [dialogue, setDialogue] = useState<string | null>(null);
  const spriteRef = useRef<HTMLSpanElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const engineRef = useRef<MascotEngine | null>(null);

  useEffect(() => {
    // Preload both sprite sheets cleanly so reactions never flicker on first click.
    const img1 = new Image();
    img1.src = DIRECTIONS_URL;
    const img2 = new Image();
    img2.src = REACTIONS_URL;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const engine = new MascotEngine(motionQuery.matches, setDialogue);
    engineRef.current = engine;

    let rafId = 0;
    let lastTime = performance.now();
    let lastKey = "";

    function getSpriteCenter() {
      const el = buttonRef.current;
      if (!el) return { x: 180, y: 140 };
      const rect = el.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }

    function loop(now: number) {
      const dt = Math.min(100, now - lastTime);
      lastTime = now;

      const center = getSpriteCenter();
      const runtime = engine.tick(dt, center.x, center.y);
      const { sheet, pos } = getSpritePosition(runtime);
      const key = `${sheet}:${pos}`;

      if (spriteRef.current && key !== lastKey) {
        spriteRef.current.style.backgroundImage = `url("${sheet}")`;
        spriteRef.current.style.backgroundPosition = pos;
        lastKey = key;
      }

      rafId = requestAnimationFrame(loop);
    }

    function startLoop() {
      if (rafId || document.hidden) return;
      lastTime = performance.now();
      rafId = requestAnimationFrame(loop);
    }

    function stopLoop() {
      if (!rafId) return;
      cancelAnimationFrame(rafId);
      rafId = 0;
    }

    function onVisibilityChange() {
      if (document.hidden) stopLoop();
      else startLoop();
    }

    function onPointerMove(e: PointerEvent) {
      if (e.pointerType !== "mouse") return;
      const center = getSpriteCenter();
      engine.handlePointerMove(e.clientX, e.clientY, center.x, center.y);
    }

    function onMotionChange(e: MediaQueryListEvent) {
      engine.setReducedMotion(e.matches);
    }

    function onChessSolved() {
      engine.triggerCelebrate();
    }

    startLoop();
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    motionQuery.addEventListener("change", onMotionChange);
    window.addEventListener(CHESS_SOLVED_EVENT, onChessSolved);

    return () => {
      stopLoop();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pointermove", onPointerMove);
      motionQuery.removeEventListener("change", onMotionChange);
      window.removeEventListener(CHESS_SOLVED_EVENT, onChessSolved);
      engineRef.current = null;
    };
  }, []);

  return (
    <div className="relative -my-4 -ms-2 shrink-0">
      {dialogue && (
        <div
          role="status"
          aria-live="polite"
          className="fade-enter pointer-events-none absolute -top-6 start-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-md border border-line bg-card/95 px-2 py-0.5 font-mono text-[10.5px] text-fg shadow-[var(--shadow)] backdrop-blur-sm"
        >
          {dialogue}
        </div>
      )}

      <button
        ref={buttonRef}
        type="button"
        onClick={() => engineRef.current?.handleClick()}
        aria-label="Boop the mini Thorfinn"
        className="pressable block cursor-pointer rounded-xl p-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        style={{
          width: `${SPRITE_SPEC.displayWidth}px`,
          height: `${SPRITE_SPEC.displayHeight}px`,
        }}
      >
        <span
          ref={spriteRef}
          aria-hidden="true"
          className="block h-full w-full bg-no-repeat"
          style={{
            backgroundImage: `url("${DIRECTIONS_URL}")`,
            backgroundSize: "300% 300%",
            backgroundPosition: "50% 50%",
            transformOrigin: "50% 78%",
          }}
        />
      </button>
    </div>
  );
}

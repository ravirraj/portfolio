"use client";

import Lenis from "lenis";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef } from "react";

function syncLenisTo(lenis: Lenis | null, y: number): void {
  if (!lenis) return;
  lenis.resize();
  lenis.scrollTo(y, { immediate: true, force: true });
}

export function SmoothScroll() {
  const pathname = usePathname();
  const lenisRef = useRef<Lenis | null>(null);
  const isPopStateRef = useRef(false);
  const isFirstMountRef = useRef(true);

  useEffect(() => {
    const onPopState = () => {
      isPopStateRef.current = true;
    };
    const onHashChange = () => {
      requestAnimationFrame(() => syncLenisTo(lenisRef.current, window.scrollY));
    };

    window.addEventListener("popstate", onPopState);
    window.addEventListener("hashchange", onHashChange);
    return () => {
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("hashchange", onHashChange);
    };
  }, []);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }

    const lenis = new Lenis({
      lerp: 0.1,
      smoothWheel: true,
    });
    lenisRef.current = lenis;

    let rafId = 0;
    function raf(time: number) {
      lenis.raf(time);
      rafId = requestAnimationFrame(raf);
    }

    rafId = requestAnimationFrame(raf);

    return () => {
      cancelAnimationFrame(rafId);
      lenis.destroy();
      if (lenisRef.current === lenis) {
        lenisRef.current = null;
      }
    };
  }, []);

  useLayoutEffect(() => {
    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      return;
    }

    const lenis = lenisRef.current;
    const isPopState = isPopStateRef.current;
    isPopStateRef.current = false;

    if (isPopState || window.location.hash) {
      if (!lenis) return;
      const id = requestAnimationFrame(() => syncLenisTo(lenis, window.scrollY));
      return () => cancelAnimationFrame(id);
    }

    syncLenisTo(lenis, 0);
    window.scrollTo(0, 0);
  }, [pathname]);

  return null;
}

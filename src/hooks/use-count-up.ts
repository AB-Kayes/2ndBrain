"use client";

import { useEffect, useState } from "react";

export function useCountUp(target: number, durationMs = 900): number {
  const [current, setCurrent] = useState(0);

  useEffect(() => {
    let frameId = 0;
    const startedAt = performance.now();

    const step = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setCurrent(target * eased);
      if (progress < 1) {
        frameId = requestAnimationFrame(step);
      }
    };

    frameId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frameId);
  }, [target, durationMs]);

  return current;
}

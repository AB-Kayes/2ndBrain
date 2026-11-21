export const transitionCurve = [0.25, 0.1, 0.25, 1] as const;

export const routeMotion = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.25, ease: transitionCurve } },
  exit: { opacity: 0, y: -4, transition: { duration: 0.15, ease: transitionCurve } },
};

export const staggeredGroup = {
  animate: { transition: { staggerChildren: 0.05, delayChildren: 0.05 } },
};

export const staggeredChild = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.3, ease: transitionCurve } },
};

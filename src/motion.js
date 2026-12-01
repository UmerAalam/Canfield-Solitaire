const reduceMotion = () =>
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Thin wrapper around the vendored Motion UMD build. Resolving the API at
 * call time keeps module load order irrelevant.
 */
export function animate(element, keyframes, options = {}) {
  const api = window.Motion;

  if (!api?.animate) {
    return { finished: Promise.resolve() };
  }

  if (reduceMotion()) {
    return api.animate(element, keyframes, { duration: 0, delay: 0 });
  }

  return api.animate(element, keyframes, options);
}

export function stagger(value, options) {
  return window.Motion?.stagger ? window.Motion.stagger(value, options) : 0;
}

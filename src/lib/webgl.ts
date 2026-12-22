let cachedSupport: boolean | null = null;

/**
 * True when the browser can create a WebGL context, which both map engines need.
 *
 * The answer is cached, and the test context is released right away: iOS Safari
 * caps how many WebGL contexts a page may hold, and the old check leaked one
 * on every call (each viewer reset and each workspace mount).
 */
export function browserSupportsWebGL() {
  if (typeof document === "undefined") return true;
  if (cachedSupport !== null) return cachedSupport;
  try {
    const canvas = document.createElement("canvas");
    const context = (canvas.getContext("webgl2") ?? canvas.getContext("webgl")) as
      | WebGLRenderingContext
      | WebGL2RenderingContext
      | null;
    cachedSupport = Boolean(context);
    context?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    cachedSupport = false;
  }
  return cachedSupport;
}

/** For tests only. */
export function resetWebGLSupportCache() {
  cachedSupport = null;
}

import type { Instrumentation } from "next";

/** Next's own control flow (redirect, notFound, dynamic bailouts): thrown on purpose, not errors. */
const CONTROL_FLOW = /^(NEXT_REDIRECT|NEXT_HTTP_ERROR_FALLBACK|NEXT_NOT_FOUND|DYNAMIC_SERVER_USAGE|BAILOUT_TO_CLIENT_SIDE_RENDERING)/;

/**
 * Uncaught server errors (pages, route handlers, server actions) go to Admin → Settings → Error log.
 * Errors already caught and reported with reportError don't reach here.
 */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  // The error log uses the database driver and Node APIs.
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const digest = typeof err === "object" && err !== null && "digest" in err ? String(err.digest) : undefined;
  if (digest && CONTROL_FLOW.test(digest)) return;
  const { storeError, errorMessage } = await import("@/lib/errors");
  await storeError({
    ref: digest,
    scope: `uncaught ${context.routeType} ${context.routePath}`,
    message: errorMessage(err),
    stack: err instanceof Error ? err.stack : undefined,
    // The path without its query string, which can hold tokens.
    details: { method: request.method, path: request.path.split("?")[0] },
  });
};

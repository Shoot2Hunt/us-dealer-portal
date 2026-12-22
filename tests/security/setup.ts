/**
 * Shared test setup. Imported first by every security test so secrets exist before any module
 * reads them. These are throwaway test values, never real ones.
 */
export const TEST_SECRET = "test-session-secret-that-is-long-enough-0123456789";
process.env.SESSION_SECRET = TEST_SECRET;
process.env.CRON_SECRET = "test-cron-secret";

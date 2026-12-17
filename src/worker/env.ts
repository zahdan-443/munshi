export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  APP_NAME?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  MUNSHI_PASSCODE?: string;
  SESSION_SECRET?: string;
  DEV_FAKE_AI?: string;
}

import { configDefaults, defineConfig } from "vitest/config";

// Root runs (`npx vitest run` from the repo root) must ignore the archived legacy code in backup/.
export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, "backup/**", "**/dist/**"],
  },
});

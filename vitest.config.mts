import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL(".", import.meta.url)),
      // The real package throws outside React server code; tests run server code directly.
      "server-only": fileURLToPath(new URL("node_modules/server-only/empty.js", import.meta.url)),
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    env: {
      DATA_DIR: "e2e/fixtures",
      NEXTAUTH_URL: "https://family.example",
      NEXTAUTH_SECRET: "test-nextauth-secret",
      SIGNIN_LINK_SECRET: "test-link-secret",
      COMMIT_SHA: "0000000000000000000000000000000000000001",
      GITHUB_TOKEN: "test-token",
    },
  },
});

import { defineConfig } from "vitest/config";

export default defineConfig({
  esbuild: {
    jsx: "automatic",
  },
  test: {
    environment: "node",
    globals: true,
    testTimeout: 30000,
    env: {
      NODE_ENV: "test",
    },
  },
});

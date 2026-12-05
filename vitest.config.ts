import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  // tsconfig keeps JSX for Next ("preserve"); tests that render a component compile it here
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    globals: true,
    environment: "node",
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
      // server-only throws when imported outside a React Server Components build; tests import those modules directly
      "server-only": path.resolve(__dirname, "__tests__/stubs/server-only.ts"),
    },
  },
});

import { defineConfig } from "vitest/config";
import path from "path";

const root = import.meta.dirname;

export default defineConfig({
  // tsconfig keeps JSX for Next ("preserve"); tests that render a component compile it here
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    globals: true,
    environment: "node",
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "text", "json-summary"],
      include: ["lib/**", "app/**", "components/**", "database/**", "scripts/**"],
      exclude: ["**/*.d.ts", "**/*.json"],
    },
  },
  resolve: {
    alias: {
      "@": root,
      // server-only throws when imported outside a React Server Components build; tests import those modules directly
      "server-only": path.resolve(root, "__tests__/stubs/server-only.ts"),
    },
  },
});

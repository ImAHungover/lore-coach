import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  const migrations = await readD1Migrations("./migrations");
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            // Test-only values (not secrets).
            DEV_AUTH: "true",
            APP_ORIGIN: "http://localhost:8789",
            COACH_COOKIE_KEY: "dGVzdC1jb29raWUta2V5LXRlc3QtY29va2llLWtleS0wMQ==",
            LORE_CLIENT_SECRET: "lore-dev-coach-secret-not-for-production-0001",
            COACH_DATA_KEY: "dGVzdC1kYXRhLWtleS10ZXN0LWRhdGEta2V5LXRlc3QtMDE=",
          },
        },
      }),
    ],
    test: { setupFiles: ["./test/apply-migrations.ts"] },
  };
});

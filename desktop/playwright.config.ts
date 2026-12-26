import { defineConfig } from "@playwright/test";

export default defineConfig({ testDir: "e2e", timeout: 90_000, workers: 1, reporter: "list", maxFailures: 1, expect: { timeout: 15_000 }, use: { trace: "off", actionTimeout: 15_000 } });

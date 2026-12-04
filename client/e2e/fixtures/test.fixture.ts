import { test as base, expect } from "@playwright/test";
import { setupApiRoutes } from "./api.mock";
import { setupFirebaseRoutes } from "./firebase.mock";

/**
 * Extended test fixture that automatically sets up all API and Firebase mocks.
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    await setupFirebaseRoutes(page);
    await setupApiRoutes(page);

    await use(page);
  },
});

export { expect };

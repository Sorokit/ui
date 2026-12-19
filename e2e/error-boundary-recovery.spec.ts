import { expect, test } from "@playwright/test";

const CONNECTED_ADDRESS =
  "GBRPYHIL2CI3WHGSUJGY6O7SROQOMJG7QBCACN4QPKUOQNXJDGONXHPA";

/**
 * E2E verification for ErrorBoundary recovery (#1264):
 * throw → show fallback → click retry → renders normally.
 */
test.describe("ErrorBoundary recovery (#1264)", () => {
  test("catches an initial render error, shows the fallback, and recovers on retry", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const win = globalThis as unknown as {
        localStorage?: { setItem: (key: string, value: string) => void };
        __E2E_THROW_ON_RENDER__?: {
          remainingThrows: number;
          message: string;
        };
      };
      win.localStorage?.setItem("sorokit_onboarding_seen", "true");
      win.__E2E_THROW_ON_RENDER__ = {
        remainingThrows: 1,
        message: "Simulated initial render crash",
      };
    });

    await test.step("error is caught and fallback UI is shown", async () => {
      await page.goto("/");

      await expect(
        page.getByRole("heading", { name: "Something went wrong" }),
      ).toBeVisible();
      await expect(
        page.getByText("Simulated initial render crash"),
      ).toBeVisible();
      await expect(page.getByTestId("error-id")).toHaveText(
        /^Error #[0-9a-f]{6}$/,
      );
      await expect(
        page.getByRole("button", { name: "Try again" }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Connect Wallet" }),
      ).not.toBeVisible();
    });

    const postRetryErrors: string[] = [];

    await test.step("clicking Try again resets the boundary and renders the app", async () => {
      page.on("pageerror", (error) => postRetryErrors.push(error.message));

      await page.getByRole("button", { name: "Try again" }).click();

      await expect(
        page.getByRole("heading", { name: "Something went wrong" }),
      ).not.toBeVisible();
      await expect(
        page.getByText("Simulated initial render crash"),
      ).not.toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Connect Wallet" }),
      ).toBeVisible();
    });

    await test.step("recovered app remains fully interactive", async () => {
      await page
        .getByRole("button", { name: "Connect Wallet", exact: true })
        .click();

      await expect(
        page
          .getByTestId("screen-wrapper-wallet")
          .getByText("Connected", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText(CONNECTED_ADDRESS, { exact: true }).first(),
      ).toBeVisible();
      expect(postRetryErrors).toEqual([]);
    });
  });

  test("catches a mid-session render error and recovers when clicking Try again", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      (
        globalThis as unknown as {
          localStorage?: { setItem: (key: string, value: string) => void };
        }
      ).localStorage?.setItem("sorokit_onboarding_seen", "true");
    });

    await test.step("loads app and connects wallet", async () => {
      await page.goto("/");
      await page
        .getByRole("button", { name: "Connect Wallet", exact: true })
        .click();

      await expect(
        page.getByText(CONNECTED_ADDRESS, { exact: true }).first(),
      ).toBeVisible();
    });

    await test.step("triggers a render error mid-session and displays fallback", async () => {
      await page.evaluate((message: string) => {
        const win = globalThis as unknown as {
          CustomEvent: new (
            type: string,
            init?: { detail?: unknown },
          ) => unknown;
          dispatchEvent: (event: unknown) => boolean;
        };
        win.dispatchEvent(
          new win.CustomEvent("sorokit:e2e-trigger-error", {
            detail: { message },
          }),
        );
      }, "Mid-session render crash");

      await expect(
        page.getByRole("heading", { name: "Something went wrong" }),
      ).toBeVisible();
      await expect(page.getByText("Mid-session render crash")).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Try again" }),
      ).toBeVisible();
    });

    await test.step("recovers cleanly on retry", async () => {
      const postRetryErrors: string[] = [];
      page.on("pageerror", (error) => postRetryErrors.push(error.message));

      await page.getByRole("button", { name: "Try again" }).click();

      await expect(
        page.getByRole("heading", { name: "Something went wrong" }),
      ).not.toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Connect Wallet" }),
      ).toBeVisible();
      expect(postRetryErrors).toEqual([]);
    });
  });

  test("keeps showing fallback while error persists, then recovers once resolved", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const win = globalThis as unknown as {
        localStorage?: { setItem: (key: string, value: string) => void };
        __E2E_THROW_ON_RENDER__?: {
          remainingThrows: number;
          message: string;
        };
      };
      win.localStorage?.setItem("sorokit_onboarding_seen", "true");
      win.__E2E_THROW_ON_RENDER__ = {
        remainingThrows: 2,
        message: "Persistent render crash",
      };
    });

    await page.goto("/");

    await expect(
      page.getByRole("heading", { name: "Something went wrong" }),
    ).toBeVisible();
    await expect(page.getByText("Persistent render crash")).toBeVisible();

    // First retry still throws because remainingThrows decrements from 2 to 1.
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(
      page.getByRole("heading", { name: "Something went wrong" }),
    ).toBeVisible();
    await expect(page.getByText("Persistent render crash")).toBeVisible();

    // Second retry decrements remainingThrows to 0 and renders the app.
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(
      page.getByRole("heading", { name: "Something went wrong" }),
    ).not.toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Connect Wallet" }),
    ).toBeVisible();
  });
});

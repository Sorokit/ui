import { expect, type Locator, type Page, test } from "@playwright/test";

const CONNECTED_ADDRESS =
  "GBRPYHIL2CI3WHGSUJGY6O7SROQOMJG7QBCACN4QPKUOQNXJDGONXHPA";

/**
 * Waits for webfonts and a layout settle frame so screenshot diffs are not
 * tripped by late font swaps or initial paint jitter.
 */
async function waitForStableRender(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
}

async function connectWallet(page: Page): Promise<void> {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Connect Wallet" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Connect Wallet", exact: true })
    .click();
  await expect(
    page.getByText(CONNECTED_ADDRESS, { exact: true }).first(),
  ).toBeVisible();
  await waitForStableRender(page);
}

async function navigateToSection(
  page: Page,
  label: string,
  sectionId: string,
  expectedText: string,
): Promise<Locator> {
  const openMenuButton = page.getByRole("button", { name: "Open menu" });
  if (await openMenuButton.isVisible()) {
    await openMenuButton.click();
  }
  await page.getByRole("button", { name: label, exact: true }).click();
  const activeScreen = page.getByTestId(`screen-wrapper-${sectionId}`);
  await expect(activeScreen).toBeVisible();
  await expect(
    activeScreen.getByText(expectedText, { exact: true }).first(),
  ).toBeVisible();
  await waitForStableRender(page);
  return activeScreen;
}

test.describe("UI visual regression suite (#1266)", () => {
  test.beforeEach(async ({ page }) => {
    // Freeze Date while allowing timers/promises to progress normally so
    // relative timestamps and "Today"/"Yesterday" labels remain deterministic.
    await page.clock.setFixedTime(new Date("2026-07-26T12:00:00Z"));
  });

  test("ConnectScreen — dark and light themes", async ({ page }) => {
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Connect Wallet" }),
    ).toBeVisible();
    await waitForStableRender(page);

    await expect(page).toHaveScreenshot("connect-screen-dark.png", {
      fullPage: true,
    });

    await page.evaluate(() => {
      document.documentElement.dataset.theme = "light";
    });
    await waitForStableRender(page);

    await expect(page).toHaveScreenshot("connect-screen-light.png", {
      fullPage: true,
    });
  });

  test("WalletScreen — connected dashboard shell and wallet cards", async ({
    page,
  }) => {
    await connectWallet(page);

    const walletScreen = page.getByTestId("screen-wrapper-wallet");
    await expect(walletScreen).toBeVisible();

    await expect(page).toHaveScreenshot("dashboard-wallet-dark.png");

    await page
      .getByRole("button", { name: "Switch to light theme" })
      .click();
    await waitForStableRender(page);

    await expect(page).toHaveScreenshot("dashboard-wallet-light.png");
  });

  test("AccountScreen — account summary and balances", async ({ page }) => {
    await connectWallet(page);
    const accountScreen = await navigateToSection(
      page,
      "Account",
      "account",
      "Account",
    );

    await expect(accountScreen).toHaveScreenshot("account-screen.png");
  });

  test("TransactionsScreen — fee estimator, history, and activity timeline", async ({
    page,
  }) => {
    await connectWallet(page);
    const transactionsScreen = await navigateToSection(
      page,
      "Transactions",
      "transactions",
      "Transaction History",
    );

    const timeline = transactionsScreen.getByRole("region", {
      name: "Activity Timeline",
    });
    await expect(timeline).toBeVisible();
    await expect(timeline).toHaveScreenshot("activity-timeline.png");

    await expect(page).toHaveScreenshot("transactions-screen.png");
  });

  test("SorobanScreen — contract panel", async ({ page }) => {
    await connectWallet(page);
    const sorobanScreen = await navigateToSection(
      page,
      "Soroban",
      "soroban",
      "Soroban",
    );

    await expect(sorobanScreen).toHaveScreenshot("soroban-screen.png");
  });

  test("NetworkScreen — network selector and active network details", async ({
    page,
  }) => {
    await connectWallet(page);
    const networkScreen = await navigateToSection(
      page,
      "Network",
      "network",
      "Active Network",
    );

    await expect(networkScreen).toHaveScreenshot("network-screen.png");
  });
});

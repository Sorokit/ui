import { expect, test } from "@playwright/test";

const CONNECTED_ADDRESS =
  "GBRPYHIL2CI3WHGSUJGY6O7SROQOMJG7QBCACN4QPKUOQNXJDGONXHPA";
const SPONSOR_ADDRESS =
  "GCEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5CHCGSNFHEYVXM3XOJMDS674JZ";
const USDC_ISSUER =
  "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

interface MockBalanceSeed {
  asset: string;
  balance: string;
  assetType: "native" | "credit_alphanum4";
  assetCode?: string;
  assetIssuer?: string;
}

interface MockClaimableBalanceSeed {
  id: string;
  asset: string;
  amount: string;
  sponsor: string;
  claimants: { destination: string; predicate: Record<string, unknown> }[];
}

test("completes full balance management flow: connect -> view balance -> claim balance -> show success (#1261)", async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  const mockBalances: MockBalanceSeed[] = [
    { asset: "XLM", balance: "10000.0000000", assetType: "native" },
    {
      asset: "USDC",
      balance: "500.0000000",
      assetType: "credit_alphanum4",
      assetCode: "USDC",
      assetIssuer: USDC_ISSUER,
    },
  ];

  const mockClaimables: MockClaimableBalanceSeed[] = [
    {
      id: "00000000da0d57da7d4850e7fc10d2a9d0ebc731f7afb40574c03395b17d49149b91f5be",
      asset: "native",
      amount: "250.0000000",
      sponsor: SPONSOR_ADDRESS,
      claimants: [
        { destination: CONNECTED_ADDRESS, predicate: { unconditional: true } },
      ],
    },
    {
      id: "00000000ea1e68eb8e5961f8fd21e3bae1fcd842f8bfc51685d144a6c28e5a25ac02f6cf",
      asset: `USDC:${USDC_ISSUER}`,
      amount: "75.5000000",
      sponsor: SPONSOR_ADDRESS,
      claimants: [
        { destination: CONNECTED_ADDRESS, predicate: { unconditional: true } },
      ],
    },
  ];

  // Inject mocked client responses and suppress the onboarding modal.
  await page.addInitScript(
    ({ balances, claimables }) => {
      const target = globalThis as unknown as {
        localStorage?: { setItem: (key: string, value: string) => void };
        __MOCK_BALANCES__?: MockBalanceSeed[];
        __MOCK_CLAIMABLE_BALANCES__?: MockClaimableBalanceSeed[];
      };
      target.localStorage?.setItem("sorokit_onboarding_seen", "true");
      target.__MOCK_BALANCES__ = balances;
      target.__MOCK_CLAIMABLE_BALANCES__ = claimables;
    },
    { balances: mockBalances, claimables: mockClaimables },
  );

  await test.step("connects wallet from ConnectScreen", async () => {
    await page.goto("/");

    await expect(
      page.getByRole("heading", { name: "Connect Wallet" }),
    ).toBeVisible();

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
  });

  const accountScreen = page.getByTestId("screen-wrapper-account");

  await test.step("navigates to Account screen and views asset & claimable balances", async () => {
    await page.getByRole("button", { name: "Account", exact: true }).click();
    await expect(page).toHaveURL(/\/account$/);

    await expect(
      accountScreen.getByRole("heading", {
        level: 2,
        name: "Account",
        exact: true,
      }),
    ).toBeVisible();

    // Asset balances list
    await expect(
      accountScreen.getByRole("heading", { name: "Assets", exact: true }),
    ).toBeVisible();
    await expect(accountScreen.getByText("2 assets", { exact: true })).toBeVisible();
    await expect(accountScreen.getByText(/10[,.]?000[.,]00/)).toBeVisible();
    await expect(accountScreen.getByText("500.00", { exact: true })).toBeVisible();

    // Claimable balances card
    await expect(
      accountScreen.getByRole("heading", {
        name: "Claimable Balances",
        exact: true,
      }),
    ).toBeVisible();
    await expect(accountScreen.getByText("2 pending", { exact: true })).toBeVisible();
    await expect(accountScreen.getByText("250.00", { exact: true })).toBeVisible();
    await expect(accountScreen.getByText("75.50", { exact: true })).toBeVisible();
    await expect(
      accountScreen.getByRole("button", { name: "Claim", exact: true }),
    ).toHaveCount(2);
  });

  await test.step("claims the first claimable balance and confirms success feedback", async () => {
    await accountScreen
      .getByRole("button", { name: "Claim", exact: true })
      .first()
      .click();

    const toastViewport = page.getByTestId("toast-viewport");
    await expect(toastViewport).toBeVisible();
    const firstSuccessToast = toastViewport.getByRole("alert").filter({
      hasText: "Claimed 250.00 XLM",
    });
    await expect(firstSuccessToast).toBeVisible();
    await expect(firstSuccessToast).toContainText("Balance claimed");

    // Optimistic removal updates pending count and leaves the second row intact
    await expect(accountScreen.getByText("250.00", { exact: true })).not.toBeVisible();
    await expect(accountScreen.getByText("1 pending", { exact: true })).toBeVisible();
    await expect(accountScreen.getByText("75.50", { exact: true })).toBeVisible();
  });

  await test.step("claims the remaining balance and confirms empty claimable state", async () => {
    await accountScreen
      .getByRole("button", { name: "Claim", exact: true })
      .click();

    const toastViewport = page.getByTestId("toast-viewport");
    const secondSuccessToast = toastViewport.getByRole("alert").filter({
      hasText: "Claimed 75.50 USDC",
    });
    await expect(secondSuccessToast).toBeVisible();
    await expect(secondSuccessToast).toContainText("Balance claimed");

    await expect(accountScreen.getByText("75.50", { exact: true })).not.toBeVisible();
    await expect(
      accountScreen.getByText("No claimable balances", { exact: true }),
    ).toBeVisible();
    await expect(
      accountScreen.getByRole("button", { name: "Claim", exact: true }),
    ).toHaveCount(0);
  });

  expect(pageErrors).toEqual([]);
});

test("displays inline error for a failed claim while allowing valid balances to be claimed (#1261)", async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  const mockClaimables: MockClaimableBalanceSeed[] = [
    {
      id: "invalid",
      asset: "native",
      amount: "15.0000000",
      sponsor: SPONSOR_ADDRESS,
      claimants: [
        { destination: CONNECTED_ADDRESS, predicate: { unconditional: true } },
      ],
    },
    {
      id: "00000000fa2f79fc9f6a72a9ae32f4cbf2ade953a9cad62796e255b7d39f6b36bd13a7da",
      asset: "native",
      amount: "40.0000000",
      sponsor: SPONSOR_ADDRESS,
      claimants: [
        { destination: CONNECTED_ADDRESS, predicate: { unconditional: true } },
      ],
    },
  ];

  await page.addInitScript((claimables) => {
    const target = globalThis as unknown as {
      localStorage?: { setItem: (key: string, value: string) => void };
      __MOCK_CLAIMABLE_BALANCES__?: MockClaimableBalanceSeed[];
    };
    target.localStorage?.setItem("sorokit_onboarding_seen", "true");
    target.__MOCK_CLAIMABLE_BALANCES__ = claimables;
  }, mockClaimables);

  await test.step("connects wallet and navigates to Account screen", async () => {
    await page.goto("/");
    await page
      .getByRole("button", { name: "Connect Wallet", exact: true })
      .click();
    await page.getByRole("button", { name: "Account", exact: true }).click();
    await expect(page).toHaveURL(/\/account$/);
  });

  const accountScreen = page.getByTestId("screen-wrapper-account");

  await test.step("shows inline error when claiming an invalid balance ID", async () => {
    await expect(accountScreen.getByText("2 pending", { exact: true })).toBeVisible();
    await accountScreen
      .getByRole("button", { name: "Claim", exact: true })
      .first()
      .click();

    const errorAlert = accountScreen.getByTestId("claim-error-invalid");
    await expect(errorAlert).toBeVisible();
    await expect(errorAlert).toContainText("Invalid claimable balance ID: invalid");
    await expect(accountScreen.getByText("15.00", { exact: true })).toBeVisible();
  });

  await test.step("successfully claims the remaining valid balance", async () => {
    await accountScreen
      .getByRole("button", { name: "Claim", exact: true })
      .nth(1)
      .click();

    const successToast = page
      .getByTestId("toast-viewport")
      .getByRole("alert")
      .filter({ hasText: "Claimed 40.00 XLM" });
    await expect(successToast).toBeVisible();
    await expect(successToast).toContainText("Balance claimed");

    await expect(accountScreen.getByText("40.00", { exact: true })).not.toBeVisible();
    await expect(accountScreen.getByText("1 pending", { exact: true })).toBeVisible();
  });

  expect(pageErrors).toEqual([]);
});

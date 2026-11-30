import { expect, test } from "@playwright/test";

const API = "http://127.0.0.1:8000/api";

const tinyCsv = [
  "Dato;Type;Verdipapir;ISIN;Antall;Kurs;Beløp;Valuta;Avgifter",
  "21.10.2026;KJØPT;Equinor ASA;NO0010096985;1;300,00;300,00;NOK;0,00",
].join("\n");

test("overview and the monthly plan render without runtime errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Your portfolio, in focus/i })).toBeVisible();
  await page
    .getByRole("navigation", { name: "Primary" })
    .getByRole("link", { name: /This month/i })
    .click();
  await expect(page.getByRole("heading", { name: "One decision, made calmly." })).toBeVisible();
  await expect(page.getByText("Recommended", { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test("import preview, commit, and batch undo", async ({ page }) => {
  await page.goto("/import");
  const account = page.getByLabel("Import destination account");
  await expect(account).toBeVisible();
  await account.selectOption({ index: 1 });
  await page.locator('input[type="file"]').setInputFiles({
    name: "e2e-known.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(tinyCsv, "utf-8"),
  });
  await expect(page.getByRole("heading", { name: "e2e-known.csv" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Commit import/i })).toBeEnabled();
  await page.getByRole("button", { name: /Commit import/i }).click();
  await expect(page.getByText("Import complete.")).toBeVisible({ timeout: 20_000 });
  const row = page.locator("div", { hasText: "e2e-known.csv" }).last();
  await expect(page.getByRole("button", { name: "Undo" }).last()).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).last().click();
  await page.getByRole("button", { name: /Undo import/i }).click();
  await expect(page.getByText(/Import undone|undone/i).first()).toBeVisible();
  void row;
});

test("assistant streams a grounded answer with citations and context", async ({ page }) => {
  await page.goto("/assistant");
  const textarea = page.getByLabel("Ask the assistant");
  await textarea.fill("What are the largest risks in my portfolio?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.getByText(/Source: local Dividend Compass tools/i).last()).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText(/Health scores|Portfolio summary/i).last()).toBeVisible();
  await page.getByRole("button", { name: /Inspect context/i }).first().click();
  await expect(page.getByRole("dialog")).toContainText("Context");
  await page.getByRole("tab", { name: /Tools & guard/i }).click();
  await expect(page.getByRole("dialog")).toContainText("Numeric guard");
});

test("what-if sandbox computes and never persists", async ({ page }) => {
  await page.goto("/projections");
  await expect(page.getByText("What-if sandbox")).toBeVisible();
  const select = page.getByLabel("Security to add");
  const eqnrValue = await select.locator("option", { hasText: "EQNR.OL" }).first().getAttribute("value");
  expect(eqnrValue).toBeTruthy();
  await select.selectOption(eqnrValue as string);
  await page.getByRole("button", { name: /Run what-if/i }).click();
  await expect(page.getByText(/Not saved/i).first()).toBeVisible({ timeout: 30_000 });
});

test("onboarding finishes and reopens the app", async ({ page, request }) => {
  await request.patch(`${API}/settings`, { data: { onboarding_completed: false } });
  try {
    await page.goto("/");
    await expect(page).toHaveURL(/\/onboarding/);
    await page.getByRole("button", { name: /Continue/ }).click();
    await page.getByRole("button", { name: /Continue/ }).click();
    await page.getByRole("button", { name: /Review setup/ }).click();
    await page.getByRole("button", { name: /Finish setup/ }).click();
    await expect(page.getByText("Your workspace is ready.")).toBeVisible();
    await page.getByRole("link", { name: /Explore the workspace/i }).click();
    await expect(page).toHaveURL("http://127.0.0.1:3000/");
  } finally {
    await request.patch(`${API}/settings`, { data: { onboarding_completed: true } });
  }
});

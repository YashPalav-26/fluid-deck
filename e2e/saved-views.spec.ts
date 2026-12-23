/** Saved smart views end-to-end: save a filtered view, reload, restore it, rename and delete it. */
import { expect, test, type Page } from "@playwright/test";

function collectConsoleErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}

async function seed(page: Page) {
  await page.goto("/");
  await page.evaluate(async () => {
    const dbMod = await import("/src/persistence/db.ts");
    const repo = await import("/src/repositories/resources.ts");
    await repo.createResource(dbMod.db, {
      url: "https://react.dev/learn",
      title: "React learn",
      type: "article",
    });
    await repo.createResource(dbMod.db, {
      url: "https://css-tricks.com/grid",
      title: "CSS grid guide",
      type: "article",
    });
    await repo.createResource(dbMod.db, {
      url: "https://video.example/react-conf",
      title: "React conf talk",
      type: "video",
    });
  });
  await page.reload();
}

function savedViewRow(page: Page, name: string) {
  return page
    .locator("li")
    .filter({ has: page.getByRole("button", { name, exact: true }) })
    .first();
}

test.describe("saved smart views", () => {
  test("saves a filtered view, restores it after reload, renames and deletes it", async ({
    page,
  }) => {
    const errors = collectConsoleErrors(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await seed(page);
    await expect(page.getByTestId("grid-count")).toContainText("of 3 resources");

    await page.getByLabel("Search resources").fill("react");
    await expect(page).toHaveURL(/q=react/);
    await expect(page.getByTestId("search-status")).toContainText("2 matches");
    await expect(page.getByTestId("grid-count")).toContainText("of 2 resources");

    await page.getByRole("button", { name: "Save view" }).click();
    const saveDialog = page.getByRole("dialog", { name: "Save view" });
    await expect(saveDialog).toBeVisible();
    await saveDialog.getByLabel("View name").fill("  React queue  ");
    await saveDialog.getByRole("button", { name: "Save" }).click();
    await expect(saveDialog).toBeHidden();
    await expect(page.getByRole("button", { name: "React queue", exact: true })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("button", { name: "React queue", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "All resources" }).click();
    await expect(page).not.toHaveURL(/q=react/);
    await expect(page.getByTestId("grid-count")).toContainText("of 3 resources");

    await page.getByRole("button", { name: "React queue", exact: true }).click();
    await expect(page).toHaveURL(/q=react/);
    await expect(page).toHaveURL(/sort=relevance/);
    await expect(page.getByTestId("search-status")).toContainText("2 matches");
    await expect(page.getByTestId("grid-count")).toContainText("of 2 resources");
    await expect(page.getByRole("button", { name: "React queue", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );

    await savedViewRow(page, "React queue").hover();
    await page.getByRole("button", { name: "Rename view React queue" }).click();
    const renameDialog = page.getByRole("dialog", { name: "Rename view" });
    await renameDialog.getByLabel("View name").fill("React reading");
    await renameDialog.getByRole("button", { name: "Save" }).click();
    await expect(renameDialog).toBeHidden();
    await expect(page.getByRole("button", { name: "React reading", exact: true })).toBeVisible();

    await savedViewRow(page, "React reading").hover();
    await page.getByRole("button", { name: "Delete view React reading" }).click();
    const confirm = page.getByRole("alertdialog", { name: 'Delete view "React reading"?' });
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(confirm).toBeHidden();
    await expect(page.getByRole("button", { name: "React reading", exact: true })).toHaveCount(0);

    const remaining = await page.evaluate(async () => {
      const dbMod = await import("/src/persistence/db.ts");
      return dbMod.db.savedSearches.count();
    });
    expect(remaining).toBe(0);
    expect(errors).toEqual([]);
  });
});

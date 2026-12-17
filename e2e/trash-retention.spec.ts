/** Saving the retention window in Settings must reach the Trash view and purge only expired items. */
import { expect, test, type Page } from "@playwright/test";

const DAY_MS = 86_400_000;

async function seedTrashed(page: Page) {
  await page.goto("/");
  await page.evaluate(async (dayMs) => {
    const dbModule = await import("/src/persistence/db.ts");
    const resources = await import("/src/repositories/resources.ts");
    const seed = async (slug: string, title: string, ageDays: number) => {
      const { resource } = await resources.createResource(dbModule.db, {
        url: `https://trash.example/${slug}`,
        title,
        type: "article",
        source: "other",
      });
      await resources.softDeleteResource(dbModule.db, resource.id);
      await dbModule.db.resources.update(resource.id, {
        deletedAt: Date.now() - ageDays * dayMs,
      });
    };
    await seed("old", "Old bookmark", 40);
    await seed("mid", "Mid bookmark", 20);
    await seed("recent", "Recent bookmark", 1);
  }, DAY_MS);
  await page.reload();
}

test.describe("trash retention window", () => {
  test("saves the window in Settings, shows it in Trash and purges only expired items", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });

    await seedTrashed(page);
    await page.goto("/?view=settings");

    const input = page.getByLabel("Retention in days");
    await expect(input).toHaveValue("30");
    await input.fill("15");
    await page.getByRole("button", { name: "Save retention" }).click();
    await expect(page.getByText("Settings saved")).toBeVisible();
    await expect(page.getByText(/2 older than 15 days/)).toBeVisible();

    await page.getByRole("button", { name: "Trash 3", exact: true }).click();
    await expect(page).toHaveURL(/view=trash/);
    await expect(page.getByText(/3 items in trash/)).toBeVisible();

    const purge = page.getByRole("button", { name: "Purge expired, 2 items" });
    await expect(purge).toBeVisible();
    await expect(purge).toContainText("2");
    await purge.click();

    const dialog = page.getByRole("alertdialog", { name: "Purge 2 expired items?" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("older than 15 days");
    await dialog.getByRole("button", { name: "Purge expired" }).click();

    await expect(page.getByText("Purged 2 expired items")).toBeVisible();
    await expect(page.getByText(/1 item in trash/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Recent bookmark" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Old bookmark" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Mid bookmark" })).toHaveCount(0);

    const remaining = await page.evaluate(async () => {
      const dbModule = await import("/src/persistence/db.ts");
      const rows = await dbModule.db.resources.toArray();
      return rows.map((row) => row.title);
    });
    expect(remaining).toEqual(["Recent bookmark"]);
    expect(errors).toEqual([]);
  });
});

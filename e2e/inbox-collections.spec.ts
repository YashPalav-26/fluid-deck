/**
 * Collection assignment from the capture inbox, in a real browser and real
 * IndexedDB.
 *
 * What this proves: a capture can be filed into a quick-created collection
 * without leaving the inbox, three captures can be filed in one bulk action,
 * the membership is what the "Linked" inbox tab reads, a hand-added resource
 * lands in its collection, and the Add/Import entry points exist in the header
 * and in the empty state. Every test also asserts the page logged no console
 * errors.
 *
 * The inbox is a view over all live resources (`getDatedResources`), not a
 * separate queue, so "filed" is checked as membership — there is no accept
 * state to assert against.
 */
import { expect, test, type Page } from "@playwright/test";

function collectConsoleErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}

async function seed(page: Page, count: number, collectionName?: string) {
  await page.goto("/");
  await page.evaluate(
    async ({ count: total, collectionName: name }) => {
      const dbModule = await import("/src/persistence/db.ts");
      const resources = await import("/src/repositories/resources.ts");
      const collections = await import("/src/repositories/collections.ts");
      for (let index = 1; index <= total; index += 1) {
        await resources.createResource(dbModule.db, {
          url: `https://capture.example/${index}`,
          title: `Capture ${index}`,
          type: "article",
          source: "extension",
        });
      }
      if (name) {
        await collections.createCollection(dbModule.db, { name, parentId: null });
      }
    },
    { count, collectionName },
  );
  await page.reload();
}

function inboxRows(page: Page) {
  return page.locator("section[aria-label='Capture inbox'] ul > li");
}

test.describe("inbox collection assignment", () => {
  test("an empty inbox offers Add resource and Import bookmarks", async ({ page }) => {
    const errors = collectConsoleErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/?view=inbox");

    const empty = page.getByTestId("empty-state");
    await expect(empty).toBeVisible();
    // Scoped: the inbox header offers the same action.
    await expect(empty.getByRole("button", { name: "Add resource" })).toBeVisible();

    await empty.getByRole("button", { name: "Import bookmarks" }).click();
    await expect(page.getByRole("dialog", { name: "Import bookmarks" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Import bookmarks" })).toBeHidden();

    expect(errors).toEqual([]);
  });

  test("files a capture into a quick-created collection from its row", async ({ page }) => {
    const errors = collectConsoleErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await seed(page, 10);
    await page.goto("/?view=inbox");
    await expect(inboxRows(page)).toHaveCount(10);

    await page.getByRole("button", { name: "Collections for Capture 3" }).click();
    const picker = page.locator(".deck-pop");
    await expect(picker.getByText("No collections yet — name one below.")).toBeVisible();

    await picker.getByLabel("New collection name").fill("AI Tools");
    await picker.getByRole("button", { name: "Create" }).click();

    await expect(page.getByText('Added to "AI Tools"')).toBeVisible();

    // The sidebar count is read from the join table, so it proves persistence.
    const sidebarRow = page
      .locator("li")
      .filter({ has: page.getByRole("button", { name: "Collection AI Tools" }) })
      .first();
    await expect(sidebarRow).toContainText("1");

    // "Linked" is the inbox tab over resources with a membership.
    await page.getByRole("tab", { name: "Linked" }).click();
    await expect(inboxRows(page)).toHaveCount(1);
    await expect(inboxRows(page).first()).toContainText("Capture 3");

    // Filing does not remove the capture from the dated view; it is a view, not a queue.
    await page.getByRole("tab", { name: "Dated" }).click();
    await expect(inboxRows(page)).toHaveCount(10);

    expect(errors).toEqual([]);
  });

  test("bulk-selects three captures and files them in one action", async ({ page }) => {
    const errors = collectConsoleErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await seed(page, 10);
    await page.goto("/?view=inbox");

    for (const title of ["Capture 2", "Capture 4", "Capture 6"]) {
      await page.getByLabel(`Select ${title}`).check();
    }

    const bar = page.getByRole("group", { name: "Selected resources" });
    await expect(bar).toContainText("3 resources selected");

    await bar.getByRole("button", { name: "Move to collection" }).click();
    await page.locator(".deck-pop").getByLabel("New collection name").fill("Movie Sites");
    await page.locator(".deck-pop").getByRole("button", { name: "Create" }).click();

    await expect(page.getByText('Added 3 to "Movie Sites"')).toBeVisible();

    await page.getByRole("tab", { name: "Linked" }).click();
    await expect(inboxRows(page)).toHaveCount(3);

    expect(errors).toEqual([]);
  });

  test("adds a resource by hand into an existing collection", async ({ page }) => {
    const errors = collectConsoleErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await seed(page, 1, "AI Tools");
    await page.goto("/");

    await page.getByRole("button", { name: "Add", exact: true }).click();
    await page.getByRole("button", { name: "Add resource…" }).click();

    const dialog = page.getByRole("dialog", { name: "Add resource" });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("URL").fill("https://manual.example/page");
    await dialog.getByLabel("Title").fill("Manual page");
    await dialog.getByLabel("Collection").selectOption({ label: "AI Tools" });
    await dialog.getByLabel("Tags").fill("reading, ai");
    await dialog.getByRole("button", { name: "Add resource" }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByText("Added “Manual page” to “AI Tools”")).toBeVisible();

    await page.getByRole("button", { name: "Collection AI Tools" }).click();
    await expect(page.getByTestId("grid-count")).toContainText("of 1 resources");
    await expect(page.getByRole("link", { name: "Manual page" })).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("bulk-files a selection and adds a resource by hand on a phone viewport", async ({
    page,
  }) => {
    const errors = collectConsoleErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await seed(page, 4, "Reading");
    await page.goto("/?view=inbox");

    for (const title of ["Capture 1", "Capture 2"]) {
      await page.getByLabel(`Select ${title}`).check();
    }
    const bar = page.getByRole("group", { name: "Selected resources" });
    await expect(bar).toContainText("2 resources selected");
    await bar.getByRole("button", { name: "Move to collection" }).click();
    // `click`, not `check`: the picker closes itself once the change commits, so
    // asserting the tick would race the popover unmounting. The toast is the proof.
    await page.locator(".deck-pop").getByRole("checkbox", { name: "Reading" }).click();

    await expect(page.getByText('Added 2 to "Reading"')).toBeVisible();

    // 390px is below the 768px breakpoint, so this dialog is the bottom sheet.
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await page.getByRole("button", { name: "Add resource…" }).click();
    const dialog = page.getByRole("dialog", { name: "Add resource" });
    await dialog.getByLabel("URL").fill("https://phone.example/page");
    await dialog.getByLabel("Title").fill("Phone page");
    await dialog.getByLabel("Collection").selectOption({ label: "Reading" });
    await dialog.getByRole("button", { name: "Add resource" }).click();
    await expect(dialog).toBeHidden();

    await page.getByRole("tab", { name: "Linked" }).click();
    await expect(inboxRows(page)).toHaveCount(3);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    expect(errors).toEqual([]);
  });

  test("keeps the picker inside a phone viewport", async ({ page }) => {
    const errors = collectConsoleErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await seed(page, 3, "Reading");
    await page.goto("/?view=inbox");

    await page.getByRole("button", { name: "Collections for Capture 2" }).click();
    const picker = page.locator(".deck-pop");
    await expect(picker.getByText("Reading")).toBeVisible();

    const box = await picker.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(390);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    expect(errors).toEqual([]);
  });
});

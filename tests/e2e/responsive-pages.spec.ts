import { expect, test } from "@playwright/test";

const viewports = [
  { width: 320, height: 640 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
  { width: 2560, height: 1080 },
];
test("public and account pages reflow at narrow, landscape, tablet and wide sizes", async ({
  page,
}) => {
  await page.route("**/api/auth/status", (route) =>
    route.fulfill({ json: { ready: true } }),
  );
  for (const path of ["/", "/login", "/register", "/privacy", "/terms"]) {
    await page.goto(path);
    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      await expect(page.getByRole("main")).toBeVisible();
      const geometry = await page.evaluate(() => ({
        fits: document.documentElement.scrollWidth <= innerWidth + 1,
        controls: [
          ...document.querySelectorAll<HTMLElement>(
            'main input:not([type="checkbox"]), main button, main select',
          ),
        ]
          .filter(
            (element) =>
              element.getClientRects().length &&
              getComputedStyle(element).position !== "fixed",
          )
          .every((element) => {
            const rect = element.getBoundingClientRect();
            return (
              rect.left >= -1 && rect.right <= innerWidth + 1 && rect.width > 0
            );
          }),
      }));
      expect(
        geometry.fits,
        `${path} at ${viewport.width}x${viewport.height}`,
      ).toBe(true);
      expect(geometry.controls, `controls ${path} at ${viewport.width}px`).toBe(
        true,
      );
    }
  }
});

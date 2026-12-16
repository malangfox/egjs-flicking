import { expect, type Page, test } from "@playwright/test";
import { getFlickingState, navigateToDemo, waitForAnimationEnd, waitForFlickingReady } from "../../helpers/demo";
import { loadSpec } from "../../helpers/spec-loader";

const spec = loadSpec("advanced/animation-threshold");

/**
 * 두 번째 인스턴스를 왼쪽으로 distance만큼 끈 뒤 속도 없이 놓는다.
 * 놓는 순간의 속도가 남아 있으면 관성 때문에 목표 패널이 실행 환경마다 달라진다.
 * 그래서 목표 지점 1px 앞에서 멈췄다가 마지막 1px만 움직이고 놓는다.
 */
async function dragLeftAndReleaseWithoutVelocity(page: Page, distance: number) {
  const box = await page.locator(".flicking-viewport").nth(1).boundingBox();
  if (!box) throw new Error("Element not found: .flicking-viewport");

  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX - (distance - 1), startY, { steps: 10 });
  await page.waitForTimeout(300);
  await page.mouse.move(startX - distance, startY);
  await page.mouse.up();
}

/** 카메라 위치와 지정한 패널 위치의 차이(px) */
async function getDistanceToPanel(page: Page, instanceIndex: number, panelIndex: number) {
  return page.evaluate(
    ([idx, panelIdx]) => {
      const flicking = (window as any).__flickingInstances[idx];
      return Math.abs(flicking.camera.position - flicking.panels[panelIdx].position) as number;
    },
    [instanceIndex, panelIndex]
  );
}

for (const framework of spec.frameworks) {
  test.describe(`${spec.id} [${framework}]`, () => {
    test.beforeEach(async ({ page }) => {
      await navigateToDemo(page, framework, "advanced", "AnimationThreshold");
      await waitForFlickingReady(page);
    });

    test("2개 viewport + Prev/Next 버튼 렌더링", async ({ page }) => {
      const viewports = page.locator(".flicking-viewport");
      await expect(viewports).toHaveCount(2);

      const nextButtons = page.locator("button", { hasText: "Next" });
      const count = await nextButtons.count();
      expect(count).toBeGreaterThanOrEqual(2);
    });

    test("animationThreshold 옵션 확인", async ({ page }) => {
      const thresholds = await page.evaluate(() => {
        return (window as any).__flickingInstances.map((f: any) => f.animationThreshold);
      });
      expect(thresholds[0]).toBe(0.5);
      expect(thresholds[1]).toBe(300);
    });

    test("Next 버튼 클릭으로 다음 패널 이동", async ({ page }) => {
      const nextBtn = page.locator("button", { hasText: "Next" }).first();
      await nextBtn.click();
      await waitForAnimationEnd(page, 0);

      const state = await getFlickingState(page, 0);
      expect(state.currentIndex).toBe(1);
    });

    test("Next 클릭 시 이벤트 로그 기록", async ({ page }) => {
      const nextBtn = page.locator("button", { hasText: "Next" }).first();
      await nextBtn.click();
      await waitForAnimationEnd(page, 0);

      const eventLog = page.locator(".event-log").first();
      const text = await eventLog.textContent();
      // willChange 또는 moveEnd 이벤트가 로그에 기록됨
      expect(text?.length).toBeGreaterThan(0);
    });

    test("animationThreshold:300 - 복귀 거리가 300px 미만이면 즉시 복귀", async ({ page }) => {
      // threshold 기본값(40px)보다 짧게 끌면 현재 패널로 복귀한다.
      // 복귀 거리(30px)가 animationThreshold(300)보다 짧으므로 애니메이션 없이 복귀한다.
      await dragLeftAndReleaseWithoutVelocity(page, 30);

      // duration이 1000ms이므로 애니메이션이 실행됐다면 100ms 뒤에도 진행 중이다.
      await page.waitForTimeout(100);
      const state = await getFlickingState(page, 1);
      expect(state.animating).toBe(false);
      expect(state.currentIndex).toBe(0);
      expect(await getDistanceToPanel(page, 1, 0)).toBeLessThan(1);
    });

    test("animationThreshold:300 - 남은 거리가 300px 미만이면 다음 패널로 즉시 이동", async ({ page }) => {
      // 다음 패널까지 200px이 남도록 끈다. 남은 거리가 animationThreshold(300)보다 짧다.
      const panelSize = await page.evaluate(() => (window as any).__flickingInstances[1].panels[0].size as number);
      await dragLeftAndReleaseWithoutVelocity(page, panelSize - 200);

      await page.waitForTimeout(100);
      const state = await getFlickingState(page, 1);
      expect(state.animating).toBe(false);
      expect(state.currentIndex).toBe(1);
      expect(await getDistanceToPanel(page, 1, 1)).toBeLessThan(1);
    });
  });
}

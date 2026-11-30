import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

async function usePaperSkin(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.setItem('hamsterstash_ui_style_v1', 'paper');
  });
}

async function recordExpense(page: Page, digits: string[], note: string): Promise<void> {
  await page.getByRole('button', { name: '记账' }).click();
  await expect(page.getByPlaceholder('添加备注...')).toBeVisible();

  for (const d of digits) {
    await page.locator('.keypad-tray button', { hasText: new RegExp(`^${d.replace('.', '\\.')}$`) }).click();
  }
  await page.getByPlaceholder('添加备注...').fill(note);
  await page.locator('.keypad-tray button', { hasText: /^完成$/ }).click();
  await expect(page.getByText(note)).toBeVisible();
}

test.describe('HamsterStash Core Smoke E2E', () => {
  test('Flow 1: cold start, record expense, IndexedDB persistence on reload, edit, and delete', async ({ page }) => {
    await usePaperSkin(page);
    await page.goto('/');

    await expect(page.getByText('本月支出')).toBeVisible();

    await recordExpense(page, ['4', '2', '.', '5'], 'E2E手冲咖啡');

    await page.getByRole('button', { name: '资产' }).click();
    await expect(page.getByText('净资产总额')).toBeVisible();
    await page.getByRole('button', { name: '账本' }).click();
    await expect(page.getByText('E2E手冲咖啡')).toBeVisible();
    await expect(page.locator('.fresh-entry')).toHaveCount(0);

    await page.reload();
    await expect(page.getByText('E2E手冲咖啡')).toBeVisible();
    await expect(page.getByText('¥ 42.50')).toBeVisible();

    await page.getByText('E2E手冲咖啡').click();
    await expect(page.getByPlaceholder('添加备注...')).toBeVisible();
    await page.getByPlaceholder('添加备注...').fill('E2E手冲咖啡修改版');
    await page.locator('.keypad-tray button', { hasText: /^保存$/ }).click();
    await expect(page.getByText('E2E手冲咖啡修改版')).toBeVisible();

    await page.reload();
    await expect(page.getByText('E2E手冲咖啡修改版')).toBeVisible();

    await page.getByText('E2E手冲咖啡修改版').click();
    await page.getByRole('button', { name: '删除' }).click();
    await page.getByRole('button', { name: '确认删除' }).click();
    await expect(page.getByText('E2E手冲咖啡修改版')).toHaveCount(0);

    await page.reload();
    await expect(page.getByText('E2E手冲咖啡修改版')).toHaveCount(0);
  });

  test('Flow 2: multi-layer subpages and modal unwind strictly one layer per Escape back action', async ({ page }) => {
    await usePaperSkin(page);
    await page.goto('/');

    await page.getByRole('button', { name: '资产' }).click();
    await expect(page.getByText('净资产总额')).toBeVisible();

    await page.getByRole('button', { name: '设置' }).click();
    await expect(page.getByText('外观风格')).toBeVisible();

    await page.getByText('数据与备份').click();
    await expect(page.getByText('完整备份与恢复')).toBeVisible();

    await page.getByText('导出完整备份').click();
    await expect(page.getByRole('button', { name: '确认导出' })).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: '确认导出' })).toHaveCount(0);
    await expect(page.getByText('完整备份与恢复')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.getByText('完整备份与恢复')).toHaveCount(0);
    await expect(page.getByText('外观风格')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.getByText('外观风格')).toHaveCount(0);
    await expect(page.getByText('净资产总额')).toBeVisible();
  });

  test('Flow 3: PWA offline resilience and JSON backup export, clear, and restore round-trip', async ({ page, context }) => {
    await usePaperSkin(page);
    await page.goto('/');
    await expect(page.getByText('本月支出')).toBeVisible();

    await page.evaluate(async () => {
      if ('serviceWorker' in navigator) {
        await navigator.serviceWorker.ready;
      }
    });

    await recordExpense(page, ['6', '8'], '离线前午餐');

    await context.setOffline(true);
    await page.reload();
    await expect(page.getByText('离线前午餐')).toBeVisible();

    await recordExpense(page, ['1', '5'], '断网地铁票');
    await expect(page.getByText('断网地铁票')).toBeVisible();

    await context.setOffline(false);

    await page.getByRole('button', { name: '资产' }).click();
    await page.getByRole('button', { name: '设置' }).click();
    await page.getByText('数据与备份').click();

    await page.getByText('导出完整备份').click();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '确认导出' }).click(),
    ]);
    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();
    const exportedJson = JSON.parse(readFileSync(downloadPath!, 'utf8')) as {
      transactions: Array<{ note?: string }>;
    };
    expect(exportedJson.transactions.some((t) => t.note === '离线前午餐')).toBe(true);
    expect(exportedJson.transactions.some((t) => t.note === '断网地铁票')).toBe(true);

    await page.keyboard.press('Escape');
    await expect(page.getByText('外观风格')).toBeVisible();

    await page.getByText('清空所有数据').click();
    await page.getByRole('button', { name: '我已了解，继续清空' }).click();
    await page.getByPlaceholder('请输入 清空数据').fill('清空数据');
    await page.getByRole('button', { name: '永久清空所有数据' }).click();
    await expect(page.getByRole('button', { name: '永久清空所有数据' })).toHaveCount(0);

    await page.getByText('数据与备份').click();
    await page.locator('input[type="file"][accept=".json"]').setInputFiles(downloadPath!);
    await page.getByRole('button', { name: '确认覆盖恢复' }).click();
    await expect(page.getByRole('button', { name: '确认覆盖恢复' })).toHaveCount(0);

    await page.keyboard.press('Escape');
    await expect(page.getByText('完整备份与恢复')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByText('外观风格')).toHaveCount(0);
    await page.getByRole('button', { name: '账本' }).click();

    await expect(page.getByText('离线前午餐')).toBeVisible();
    await expect(page.getByText('断网地铁票')).toBeVisible();
  });
});

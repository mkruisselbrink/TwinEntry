// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Shared Playwright driver (`TwinEntryPageDriver`) reused across E2E verification specs
 * and deterministic Retina documentation screenshot generation (`docs/scripts/`).
 *
 * Replaces fragile hardcoded pixel clip rectangles and `sleep()` timers with Lit
 * `updateComplete` + font readiness gates and semantic `[data-doc-region="..."]`
 * bounding-box cropping.
 */

import type { Locator, Page } from '@playwright/test';

export interface RegionScreenshotOptions {
  readonly path: string;
  readonly region?: string;
  readonly padding?: number;
}

export class TwinEntryPageDriver {
  public readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  public get app(): Locator {
    return this.page.locator('te-app');
  }

  public async gotoDemo(
    baseUrl: string = '',
    view: string = 'home',
    demoDate: string = '2026-04-15',
  ): Promise<void> {
    const qs = view === 'home' ? `?demoDate=${demoDate}` : `?view=${view}&demoDate=${demoDate}`;
    await this.page.goto(`${baseUrl}/${qs}`);
    await this.waitForUiSettled();
  }

  /**
   * Waits deterministically for custom-element upgrades, Lit reactive updates across
   * nested shadow roots, web fonts, and two animation frames.
   */
  public async waitForUiSettled(): Promise<void> {
    await this.app.waitFor({ state: 'visible' });
    await this.page.evaluate(async () => {
      if (document.fonts?.ready) {
        await document.fonts.ready;
      }

      const hasBusyDescendant = (root: ParentNode): boolean => {
        if (root.querySelector('[aria-busy="true"]')) {
          return true;
        }
        for (const el of Array.from(root.querySelectorAll('*'))) {
          if (el.shadowRoot && hasBusyDescendant(el.shadowRoot)) {
            return true;
          }
        }
        return false;
      };

      const flushLitTree = async (root: ParentNode) => {
        const elements = Array.from(root.querySelectorAll('*'));
        for (const el of elements) {
          const maybeLit = el as HTMLElement & { updateComplete?: Promise<boolean> };
          if (maybeLit.updateComplete) {
            await maybeLit.updateComplete;
          }
          if (el.shadowRoot) {
            await flushLitTree(el.shadowRoot);
          }
        }
      };

      for (;;) {
        await flushLitTree(document);
        await flushLitTree(document);
        if (!hasBusyDescendant(document)) {
          break;
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 10));
      }
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
    });
  }

  public async navigate(section: string): Promise<void> {
    await this.page.getByTestId(`nav-${section}`).click();
    await this.waitForUiSettled();
  }

  /**
   * Selects an option inside a searchable `<te-account-picker>` combobox.
   */
  public async pickAccount(
    inputTestId: string,
    accountId: string,
    filterText?: string,
  ): Promise<void> {
    const input = this.page.getByTestId(inputTestId);
    await input.click();
    if (filterText) {
      await input.fill(filterText);
    }
    await this.waitForUiSettled();
    // Click the matching option inside the active popover dropdown
    await this.page.getByTestId(`picker-opt-${accountId}`).first().click();
    await this.waitForUiSettled();
  }

  public async setColorScheme(scheme: 'light' | 'dark' | 'system'): Promise<void> {
    await this.page.evaluate((pref) => {
      const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
      const content = pref === 'system' ? 'light dark' : pref;
      if (meta) meta.content = content;
      document.documentElement.style.colorScheme = content;
      if (pref === 'system') {
        localStorage.removeItem('te:color-scheme');
        localStorage.removeItem('color-scheme');
      } else {
        localStorage.setItem('te:color-scheme', pref);
        localStorage.removeItem('color-scheme');
      }
    }, scheme);
    await this.waitForUiSettled();
  }

  /**
   * Captures either the full viewport or a padded semantic `[data-doc-region="<name>"]`
   * bounding box clamped cleanly to viewport dimensions.
   */
  public async captureScreenshot(options: RegionScreenshotOptions): Promise<void> {
    await this.waitForUiSettled();
    if (!options.region) {
      await this.page.screenshot({ path: options.path });
      return;
    }

    const regionLocator = this.page.locator(`[data-doc-region="${options.region}"]`).first();
    await regionLocator.scrollIntoViewIfNeeded();
    await this.waitForUiSettled();

    const box = await regionLocator.boundingBox();
    const vp = this.page.viewportSize() ?? { width: 1440, height: 900 };
    if (!box) {
      throw new Error(`Could not resolve boundingBox for data-doc-region="${options.region}"`);
    }

    const pad = options.padding ?? 12;
    const x = Math.max(0, Math.floor(box.x - pad));
    const y = Math.max(0, Math.floor(box.y - pad));
    const right = Math.min(vp.width, Math.ceil(box.x + box.width + pad));
    const bottom = Math.min(vp.height, Math.ceil(box.y + box.height + pad));

    await this.page.screenshot({
      path: options.path,
      clip: {
        x,
        y,
        width: Math.max(200, right - x),
        height: Math.max(120, bottom - y),
      },
    });
  }
}

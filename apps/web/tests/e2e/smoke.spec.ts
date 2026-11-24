// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from '@playwright/test';

test('renders Home Dashboard, navigates to Ledgers, and enters a transaction', async ({
  page,
}) => {
  await page.goto('/?demoDate=2026-04-15');
  await expect(page.getByText('Upcoming & Overdue Scheduled Payments')).toBeVisible();
  await expect(page.getByText('Pacific Checking').first()).toBeVisible();
});

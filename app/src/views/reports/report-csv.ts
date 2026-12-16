// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Browser file download helper (backed by `stagebus/utils`) and thin re-export
 * of `@twinentry/core` report CSV builders.
 */

import { downloadTextFile as sbusDownloadTextFile } from 'stagebus/utils';

export { exportSummaryReportCsv as buildSummaryReportCsv } from '@twinentry/core';

export function downloadTextFile(
  filename: string,
  content: string,
  mime = 'text/csv;charset=utf-8',
): void {
  sbusDownloadTextFile(content, filename, mime);
}

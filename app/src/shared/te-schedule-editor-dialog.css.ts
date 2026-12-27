// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Shadow DOM stylesheet for `<te-schedule-editor-dialog>`. */

import { css } from 'lit';

export const teScheduleEditorDialogCss = css`
  .checks-row {
    display: flex;
    flex-wrap: wrap;
    gap: 14px;
    align-items: center;
    font-size: 12px;
  }

  .check-lbl {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .form-error {
    font-size: 12px;
  }
`;

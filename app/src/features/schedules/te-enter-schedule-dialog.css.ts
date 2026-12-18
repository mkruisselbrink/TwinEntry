// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Shadow DOM stylesheet for `<te-enter-schedule-dialog>`. */

import { css } from 'lit';

export const teEnterScheduleDialogCss = css`
  .preview-box {
    border: 1px solid var(--_te-border);
    border-radius: var(--_te-radius-sm);
    padding: 10px 12px;
    background: var(--_te-bg-subtle);
    display: flex;
    flex-direction: column;
    gap: 8px;
    font-size: 12px;
  }

  .preview-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }

  .preview-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
  }

  .update-box {
    border: 1px solid var(--_te-border-strong);
    border-radius: var(--_te-radius-sm);
    padding: 10px 12px;
    background: var(--_te-bg-subtle);
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 12px;
  }

  .update-check {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    cursor: pointer;
  }

  .update-check input {
    margin-top: 2px;
  }

  .update-hint {
    color: var(--_te-text-muted);
    font-size: 11px;
  }

  .form-error {
    font-size: 12px;
  }
`;

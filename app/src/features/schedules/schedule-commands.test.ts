// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { createHouseholdDemoLedger } from '@twinentry/kmy/fixtures';
import { describe, expect, it } from 'vitest';
import {
  hydrateEnterScheduleDraft,
  validateAndBuildEnterScheduleCommand,
} from './enter-schedule-commands.js';
import {
  createEmptyScheduleEditorDraft,
  hydrateScheduleEditorDraft,
  validateAndBuildUpsertScheduleCommand,
} from '../../shared/schedule-editor-commands.js';

describe('schedule-editor-commands & enter-schedule-commands', () => {
  const demo = createHouseholdDemoLedger();

  it('hydrates and validates upsert-schedule commands for existing and new schedules', () => {
    const empty = createEmptyScheduleEditorDraft(demo, '2026-04-15');
    const missingName = validateAndBuildUpsertScheduleCommand(demo, empty);
    expect(missingName).toEqual({ ok: false, error: 'Schedule name is required.' });

    const editDraft = hydrateScheduleEditorDraft(demo, 'SCH000001');
    expect(editDraft).not.toBeNull();
    const built = validateAndBuildUpsertScheduleCommand(demo, {
      ...editDraft!,
      schName: 'Updated Rent',
    });
    expect(built.ok).toBe(true);
    if (built.ok) {
      expect(built.command.type).toBe('upsert-schedule');
    }
  });

  it('builds single and batch enter-schedule commands for regular and loan schedules', () => {
    const varSch = demo.schedules.SCH000002;
    const enterDraft = hydrateEnterScheduleDraft(demo, {
      scheduleId: varSch.id,
      rawDueDate: varSch.nextDueDate,
      adjustedDueDate: varSch.nextDueDate,
    });
    expect(enterDraft).not.toBeNull();

    const updatedRows = enterDraft!.counterRows.map((r, i) =>
      i === 0 ? { ...r, amountInput: '168.50' } : r,
    );
    const batchRes = validateAndBuildEnterScheduleCommand(demo, {
      ...enterDraft!,
      postDate: '2026-04-20',
      counterRows: updatedRows,
      updateScheduleTemplate: true,
      updateScheduleDates: true,
    });
    expect(batchRes?.ok).toBe(true);
    if (batchRes?.ok) {
      expect(batchRes.command.type).toBe('batch');
    }

    const loanSch = demo.schedules.SCH000003;
    const loanDraft = hydrateEnterScheduleDraft(demo, {
      scheduleId: loanSch.id,
      rawDueDate: loanSch.nextDueDate,
      adjustedDueDate: loanSch.nextDueDate,
    });
    const loanRes = validateAndBuildEnterScheduleCommand(demo, {
      ...loanDraft!,
      extraPrincipalInput: '250.00',
    });
    expect(loanRes?.ok).toBe(true);
    if (loanRes?.ok && loanRes.command.type === 'enter-schedule-occurrence') {
      expect(loanRes.command.extraPrincipal).toEqual({ num: 250n, denom: 1n });
    }
  });
});

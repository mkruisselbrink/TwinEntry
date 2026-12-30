// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

export { teTokensCss } from './tokens.css.js';
export { teDataTableCss, teSurfaceCss } from './surfaces.css.js';
export { TeDialogBase, type RenderModalFrameOptions } from './dialog-base.js';
export { TeSearchableChecklist } from './te-searchable-checklist.js';
export {
  COLOR_SCHEME_STORAGE_KEY,
  TOPBAR_THEME_COLOR_DARK,
  TOPBAR_THEME_COLOR_LIGHT,
  applyThemePreferenceToDocument,
  readThemePreference,
  resolveEffectiveColorScheme,
  type ThemePreference,
} from './theme.js';
export {
  dispatchKeyboardShortcut,
  isEditableShortcutTarget,
  type ShortcutEventLike,
  type ShortcutRouterConfig,
} from './shortcut-router.js';
export { TeModal } from './te-modal.js';
export {
  TeComboboxBase,
  filterComboboxOptions,
  hasExactComboboxMatch,
  resolveComboboxKeyAction,
  type ComboboxKeyAction,
  type ComboboxOption,
  type ResolveComboboxKeyParams,
} from './combobox-base.js';
export {
  TeAccountPicker,
  buildAccountPickerOptions,
  filterAccountPickerOptions,
  type AccountPickerOption,
  type BuildAccountPickerOptionsParams,
} from './te-account-picker.js';
export {
  TePayeePicker,
  buildPayeePickerOptions,
  type PayeePickerOption,
} from './te-payee-picker.js';
export { TePayeeInput } from './te-payee-input.js';
export {
  TeMemoInput,
  buildMemoSuggestionOptions,
  filterMemoSuggestions,
  resolveMemoInputKeyAction,
  type MemoInputKeyAction,
  type MemoSuggestionOption,
  type ResolveMemoInputKeyParams,
} from './te-memo-input.js';
export { TeTagPicker, buildTagPickerOptions, type TagPickerOption } from './te-tag-picker.js';
export {
  TeCommodityPicker,
  buildCommodityPickerOptions,
  type CommodityPickerOption,
} from './te-commodity-picker.js';
export {
  TeInstitutionPicker,
  buildInstitutionPickerOptions,
  type InstitutionPickerOption,
} from './te-institution-picker.js';
export { TeDateInput } from './te-date-input.js';
export { TeScheduleOccurrenceActions } from './te-schedule-occurrence-actions.js';
export { TeSplitTotalBar } from './te-split-total-bar.js';
export { TeSplitsEditor, type EditableSplitRow } from './te-splits-editor.js';
export { TeTransactionFilterPanel } from './te-transaction-filter-panel.js';
export { TeToast } from './te-toast.js';
export { renderMemoWithPayeeLinks } from './render-memo-links.js';
export { TeVirtualLedger } from './te-virtual-ledger.js';
export {
  captureVirtualScrollAnchor,
  getDisplayItemAnchorKey,
  resolveAnchoredScrollTop,
  type CapturedScrollAnchor,
  type ResolvedScrollAction,
  type ScrollAnchorCandidate,
} from './virtual-ledger-scroll.js';

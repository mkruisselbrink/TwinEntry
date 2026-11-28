// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

export { gunzipBytes, gzipBytes, isGzipBytes } from './gzip.js';

export {
  childElements,
  decodeXmlEntities,
  encodeXmlAttr,
  encodeXmlText,
  firstChildElement,
  getAttr,
  parseXmlDocument,
  serializeXmlDocument,
  type XmlDocument,
} from './xml-ast.js';

export {
  ACCOUNT_TYPE_FROM_KMY,
  ACCOUNT_TYPE_TO_KMY,
  RECONCILE_FROM_KMY,
  RECONCILE_TO_KMY,
  SCHEDULE_OCCURRENCE_FROM_KMY,
  SCHEDULE_OCCURRENCE_TO_KMY,
  decodeScheduleType,
  decodeSecurityType,
  decodeSplitAction,
  decodeWeekendOption,
  encodeScheduleType,
  encodeSecurityType,
  encodeSplitAction,
  encodeWeekendOption,
} from './enums.js';

export { parseKmyXmlString, serializeLedgerToKmyXml } from './document.js';

export { hydrateSavedReportConfig, parseReportElement } from './sections/accounts-entities.js';

export { decodeKmyBytes, encodeKmyBytes } from './bytes.js';

export { diffXmlElements } from './testing/diff.js';

export {
  DEMO_REFERENCE_DATE,
  createHouseholdDemoLedger,
} from './fixtures/demo-ledger.js';

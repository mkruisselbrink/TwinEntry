# 02. Exact Rational Math & Lossless `.kmy` Codec

TwinEntry achieves bit-exact financial interoperability with desktop **KMyMoney 5.x** through two tightly coupled zero-DOM modules: `Rational` in [`@twinentry/core`](../../packages/core/README.md) and the dialect-preserving XML/gzip codec in [`@twinentry/kmy`](../../packages/kmy/README.md).

---

## 1. Exact `BigInt` Rational Representation

KMyMoney (`libalkimia` / GMP `mpq_t`) stores every monetary value, share quantity, and commodity exchange rate as a rational fraction `"N/D"` (for example `"-12345/100"` or `"13743/10000"`).

- `Rational` stores `{ readonly num: bigint; readonly denom: bigint }` normalized via `gcdBigInt` with `denom > 0n`.
- `formatPreservingRational` in `@twinentry/kmy` compares any parsed entity's current `Rational` against its original XML attribute string (`eqRational`). When numerically unchanged, even unreduced legacy fractions (`"-1250/100"`) emit character-for-character identically; modified values emit canonical reduced `"N/D"`.
- Every balanced `Transaction` satisfies $\sum \text{split.value} = 0$ in `transaction.commodity`, while each `split.shares` tracks the exact quantity in the target account's currency or security.

---

## 2. Lossless KMyMoney 5.x Round-Trip Pipeline

```mermaid
graph LR
  IN[".kmy (gzip) or .xml"] --> GZ["isGzipBytes + DecompressionStream"]
  GZ --> AST["parseXmlDocument (Zero-DOM AST)"]
  AST --> STATE["LedgerState + kmyMeta Passthrough"]
  STATE --> EDIT["LedgerCommand Reducers"]
  EDIT --> OUT_AST["serializeLedgerToKmyXml"]
  OUT_AST --> OUT_GZ["CompressionStream (.kmy)"]
```

### Passthrough Guarantees

1. **Dialect Preservation (`kmy-5.1-upper` vs. `kmy-5.2-lower`):** Tag casing, XML declaration, `<!DOCTYPE>`, and top-level section ordering are recorded on import and reproduced on export.
2. **Untouched Sections:** Top-level XML blocks outside TwinEntry's editing scope (`<COSTCENTERS>`, `<ONLINEJOBS>`, `<EQUITIES>`) are stored verbatim in `fileMeta.passthroughBlocks` and re-emitted in their original position, while `<BUDGETS>` and `<REPORTS>` are full lossless read/write codecs.
3. **Entity Metadata (`kmyMeta`):** Attribute ordering (`rawAttrs`), `<KEYVALUEPAIRS>`, `<REPORT>` filter attributes, and extra child elements survive `import → edit → export` without loss.
4. **Zero-Noise Identity:** Existing KMyMoney IDs (`A000001`, `T000000000000000001`) derive deterministic `kmy:<id>` internal identities without injecting extra `<PAIR>` tags into untouched entities; client-created offline UUIDs (`te-uuid`) are persisted only when needed.

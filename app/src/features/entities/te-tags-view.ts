// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Master-detail Tags directory view (`<te-tags-view>`) with color badges, independent
 * scroll panes, and `<te-entity-transactions-table>`.
 */

import { getLedgerIndex, type LedgerState } from '@twinentry/core';
import { teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emitLedgerCommand, requestActionConfirmation } from '../../state/command-event.js';
import { teEntitiesSharedCss } from './entities-shared.css.js';
import './te-entity-transactions-table.js';

/**
 * Tags management workspace view (`<te-tags-view>`) with color pickers and tagged transaction history.
 *
 * @fires open-account-ledger - Bubbled from `<te-entity-transactions-table>` when opening a transaction's account ledger.
 */
@customElement('te-tags-view')
export class TeTagsView extends LitElement {
  static styles = [teTokensCss, teEntitiesSharedCss];

  @property({ attribute: false })
  public ledgerState!: LedgerState;

  @state()
  private newName = '';

  @state()
  private newTagColor = '#2563eb';

  @state()
  private selectedTagId = '';

  @state()
  private tagFilterQuery = '';

  private selectTag(tagId: string): void {
    this.selectedTagId = tagId;
    const txScroll = this.renderRoot.querySelector<HTMLElement>('#detail-tx-scroll');
    if (txScroll) txScroll.scrollTop = 0;
  }

  protected render() {
    if (!this.ledgerState) return nothing;

    const allTags = Object.values(this.ledgerState.tags).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    const filterNeedle = this.tagFilterQuery.trim().toLowerCase();
    const tags = filterNeedle
      ? allTags.filter((t) => t.name.toLowerCase().includes(filterNeedle))
      : allTags;
    const activeId =
      this.selectedTagId && this.ledgerState.tags[this.selectedTagId]
        ? this.selectedTagId
        : (tags[0]?.id ?? allTags[0]?.id ?? '');
    const activeTag = this.ledgerState.tags[activeId];
    const { sortedTransactions } = getLedgerIndex(this.ledgerState);
    const matchingTxs = sortedTransactions
      .filter((tx) => tx.splits.some((s) => s.tagIds.includes(activeId)))
      .reverse();

    return html`
      <div class="wrap wrap-fill">
        <div class="head-row">
          <h1 class="head-title">Tags</h1>
        </div>

        <div class="split-master">
          <div class="card split-pane-card">
            ${
              allTags.length > 6
                ? html`<div class="form-bar" style="padding-bottom:8px">
                    <input
                      type="search"
                      class="te-input"
                      style="width:100%"
                      aria-label="Filter tags"
                      placeholder="Search tags…"
                      .value=${this.tagFilterQuery}
                      @input=${(e: Event) => {
                        this.tagFilterQuery = (e.currentTarget as HTMLInputElement).value;
                      }}
                    />
                  </div>`
                : nothing
            }

            <form
              class="form-bar"
              @submit=${(e: Event) => {
                e.preventDefault();
                if (!this.newName.trim()) return;
                const out = emitLedgerCommand(this, {
                  type: 'upsert-tag',
                  tag: { name: this.newName.trim(), color: this.newTagColor },
                });
                if (out.ok) {
                  this.newName = '';
                  if (out.result.createdIds.tagId) {
                    this.selectTag(out.result.createdIds.tagId);
                  }
                }
              }}
            >
              <input
                type="color"
                aria-label="Tag color"
                .value=${this.newTagColor}
                @input=${(e: Event) => {
                  this.newTagColor = (e.currentTarget as HTMLInputElement).value;
                }}
              />
              <input
                type="text"
                class="te-input"
                style="flex:1"
                aria-label="New tag name"
                placeholder="New tag name…"
                .value=${this.newName}
                @input=${(e: Event) => {
                  this.newName = (e.currentTarget as HTMLInputElement).value;
                }}
              />
              <button type="submit" class="te-btn te-btn-primary">Add Tag</button>
            </form>

            <div class="pane-scroll" role="region" aria-label="Tags list">
              <table>
                <tbody>
                  ${tags.map(
                    (t) => html`
                      <tr
                        tabindex="0"
                        class="selectable-row ${t.id === activeId ? 'selected' : ''}"
                        @click=${() => this.selectTag(t.id)}
                        @keydown=${(e: KeyboardEvent) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            this.selectTag(t.id);
                          }
                        }}
                      >
                        <td>
                          <span class="swatch" style="background:${t.color ?? '#64748b'}"></span>
                          <strong>${t.name}</strong>
                        </td>
                        <td class="te-num">
                          <button
                            type="button"
                            class="te-btn te-btn-danger te-btn-sm"
                            @click=${(e: Event) => {
                              e.stopPropagation();
                              requestActionConfirmation(this, {
                                title: 'Delete Tag',
                                message: `Delete tag "${t.name}" and remove it from tagged transactions?`,
                                confirmLabel: 'Delete Tag',
                                onConfirm: () => {
                                  emitLedgerCommand(this, {
                                    type: 'delete-tag',
                                    tagId: t.id,
                                  });
                                },
                              });
                            }}
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    `,
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div class="card split-pane-card">
            ${
              activeTag
                ? html`
                    <div class="form-bar">
                      <strong>
                        Transactions tagged "${activeTag.name}" (${matchingTxs.length})
                      </strong>
                    </div>
                  `
                : nothing
            }
            <div
              id="detail-tx-scroll"
              class="pane-scroll"
              role="region"
              aria-label="Tagged transactions"
            >
              <te-entity-transactions-table
                .ledgerState=${this.ledgerState}
                .transactions=${matchingTxs}
                .filter=${{ tagId: activeTag?.id }}
              ></te-entity-transactions-table>
            </div>
          </div>
        </div>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-tags-view': TeTagsView;
  }
}

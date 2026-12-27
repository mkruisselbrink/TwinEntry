// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Master-detail Tags directory view (`<te-tags-view>`) with color badges,
 * closed-tag lifecycle toggles, optional reassign-on-delete modal, independent
 * scroll panes, and `<te-entity-transactions-table>`.
 */

import { getLedgerIndex, type LedgerState } from '@twinentry/core';
import '@twinentry/ui/define/te-modal';
import '@twinentry/ui/define/te-tag-picker';
import { buildTagPickerOptions, teTokensCss } from '@twinentry/ui';
import { LitElement, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { teModalFormCss } from '../../shared/styles/modal-form.css.js';
import { emitLedgerCommand } from '../../state/command-event.js';
import { teEntitiesSharedCss } from './entities-shared.css.js';
import './te-entity-transactions-table.js';

/**
 * Tags management workspace view (`<te-tags-view>`) with color pickers, closed-tag lifecycle,
 * optional reassignment on delete, and tagged transaction history.
 *
 * @fires open-account-ledger - Bubbled from `<te-entity-transactions-table>` when opening a transaction's account ledger.
 */
@customElement('te-tags-view')
export class TeTagsView extends LitElement {
  static styles = [teTokensCss, teModalFormCss, teEntitiesSharedCss];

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

  @state()
  private showClosedTags = false;

  @state()
  private deleteTargetTagId: string | null = null;

  @state()
  private reassignToTagId = '';

  private selectTag(tagId: string): void {
    this.selectedTagId = tagId;
    const txScroll = this.renderRoot.querySelector<HTMLElement>('#detail-tx-scroll');
    if (txScroll) txScroll.scrollTop = 0;
  }

  private openDeleteModal(tagId: string): void {
    this.deleteTargetTagId = tagId;
    this.reassignToTagId = '';
  }

  private closeDeleteModal(): void {
    this.deleteTargetTagId = null;
    this.reassignToTagId = '';
  }

  private confirmDeleteTag(): void {
    if (!this.deleteTargetTagId) return;
    const out = emitLedgerCommand(this, {
      type: 'delete-tag',
      tagId: this.deleteTargetTagId,
      reassignToTagId: this.reassignToTagId || undefined,
    });
    if (out.ok) {
      if (this.selectedTagId === this.deleteTargetTagId) {
        this.selectedTagId = this.reassignToTagId || '';
      }
      this.closeDeleteModal();
    }
  }

  protected render() {
    if (!this.ledgerState) return nothing;

    const allTags = Object.values(this.ledgerState.tags).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    const visibleTags = this.showClosedTags ? allTags : allTags.filter((t) => !t.closed);
    const filterNeedle = this.tagFilterQuery.trim().toLowerCase();
    const tags = filterNeedle
      ? visibleTags.filter((t) => t.name.toLowerCase().includes(filterNeedle))
      : visibleTags;
    const activeId =
      this.selectedTagId && tags.some((t) => t.id === this.selectedTagId)
        ? this.selectedTagId
        : (tags[0]?.id ?? '');
    const activeTag = activeId ? this.ledgerState.tags[activeId] : undefined;
    const { sortedTransactions } = getLedgerIndex(this.ledgerState);
    const matchingTxs = activeTag
      ? sortedTransactions
          .filter((tx) => tx.splits.some((s) => s.tagIds.includes(activeTag.id)))
          .reverse()
      : [];

    const deleteTarget = this.deleteTargetTagId
      ? this.ledgerState.tags[this.deleteTargetTagId]
      : undefined;
    const reassignOptions = deleteTarget
      ? buildTagPickerOptions(this.ledgerState, {
          includeClosed: false,
          allowEmpty: true,
          emptyLabel: '(Do not reassign — remove tag)',
        }).filter((opt) => opt.id !== deleteTarget.id)
      : [];

    return html`
      <div class="wrap wrap-fill">
        <div class="head-row">
          <h1 class="head-title">Tags</h1>
          <div class="head-actions">
            <label class="show-closed-label">
              <input
                type="checkbox"
                data-testid="tags-show-closed-checkbox"
                .checked=${this.showClosedTags}
                @change=${(e: Event) => {
                  this.showClosedTags = (e.currentTarget as HTMLInputElement).checked;
                }}
              />
              Show closed
            </label>
          </div>
        </div>

        <div class="split-master">
          <div class="card split-pane-card">
            ${
              visibleTags.length > 6
                ? html`<div class="form-bar form-bar-compact">
                    <input
                      type="search"
                      class="te-input input-full"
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
                class="te-input input-flex"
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
                  ${
                    tags.length === 0
                      ? html`<tr>
                          <td class="muted-cell">No tags to show.</td>
                        </tr>`
                      : tags.map(
                          (t) => html`
                            <tr
                              tabindex="0"
                              class="selectable-row ${t.id === activeId ? 'selected' : ''}"
                              data-testid="tag-row-${t.id}"
                              @click=${() => this.selectTag(t.id)}
                              @keydown=${(e: KeyboardEvent) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  this.selectTag(t.id);
                                }
                              }}
                            >
                              <td>
                                <span
                                  class="swatch"
                                  style="background:${t.color ?? '#64748b'}"
                                ></span>
                                <strong>${t.name}</strong>
                                ${
                                  t.closed
                                    ? html`<span
                                        class="te-badge match-badge"
                                        data-testid="tag-closed-badge-${t.id}"
                                        >Closed</span
                                      >`
                                    : nothing
                                }
                              </td>
                              <td class="te-num">
                                <button
                                  type="button"
                                  class="te-btn te-btn-danger te-btn-sm"
                                  data-testid="delete-tag-btn-${t.id}"
                                  @click=${(e: Event) => {
                                    e.stopPropagation();
                                    this.openDeleteModal(t.id);
                                  }}
                                >
                                  Delete
                                </button>
                              </td>
                            </tr>
                          `,
                        )
                  }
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
                      ${activeTag.closed ? html`<span class="te-badge">Closed</span>` : nothing}
                      <div class="toolbar-spacer" style="flex:1"></div>
                      <label class="show-closed-label">
                        <input
                          type="checkbox"
                          data-testid="tag-closed-checkbox"
                          .checked=${Boolean(activeTag.closed)}
                          @change=${(e: Event) => {
                            const closed = (e.currentTarget as HTMLInputElement).checked;
                            emitLedgerCommand(this, {
                              type: 'upsert-tag',
                              tag: { ...activeTag, closed },
                            });
                          }}
                        />
                        Closed
                      </label>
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
              ${
                activeTag
                  ? html`
                      <te-entity-transactions-table
                        .ledgerState=${this.ledgerState}
                        .transactions=${matchingTxs}
                        .filter=${{ tagId: activeTag.id }}
                      ></te-entity-transactions-table>
                    `
                  : html`<div class="muted-cell empty-pane">
                      Select a tag to view transactions.
                    </div>`
              }
            </div>
          </div>
        </div>
      </div>

      <te-modal
        .open=${Boolean(deleteTarget)}
        modalTitle="Delete Tag"
        maxWidth="460px"
        dialogTestId="delete-tag-modal"
        @close-modal=${() => this.closeDeleteModal()}
      >
        ${
          deleteTarget
            ? html`
                <div class="dlg-form">
                  <div>Delete tag <strong>${deleteTarget.name}</strong>?</div>
                  ${
                    reassignOptions.length > 1
                      ? html`
                          <div class="field">
                            <span class="field-label">Reassign tagged transactions to</span>
                            <te-tag-picker
                              ariaLabel="Reassign tagged transactions to"
                              placeholder="Search replacement tag (optional)…"
                              .multiple=${false}
                              .options=${reassignOptions}
                              .selectedIds=${this.reassignToTagId ? [this.reassignToTagId] : []}
                              @tag-pick=${(e: CustomEvent<{ tagId: string }>) => {
                                e.stopPropagation();
                                this.reassignToTagId = e.detail.tagId;
                              }}
                            ></te-tag-picker>
                          </div>
                        `
                      : nothing
                  }
                  <div class="modal-footer">
                    <button
                      type="button"
                      class="te-btn"
                      data-testid="delete-tag-cancel-btn"
                      @click=${() => this.closeDeleteModal()}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      class="te-btn te-btn-danger"
                      data-testid="delete-tag-confirm-btn"
                      @click=${() => this.confirmDeleteTag()}
                    >
                      Delete Tag
                    </button>
                  </div>
                </div>
              `
            : nothing
        }
      </te-modal>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'te-tags-view': TeTagsView;
  }
}

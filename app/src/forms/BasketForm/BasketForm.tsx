'use client';

// New basket and Edit basket on the form standard (src/logic/createBucket):
// a side peek on tablet and web, the BASELINE full-screen form on a phone.
// "New basket" (24px, no icon) with "Money · October 2026" under it; field
// cards in order: Name; Type; Kind (Expenses only); Starts | Cadence (a
// Custom cadence takes an RRULE)
// (a basket has no category: each of its items has its own); Default paid from (not for income); Target amount | Target date
// (savings only); More options: Description, Currency, Automation default.
// Impact, then "Create basket" and the text button "Create and add items".
// No corner checkmark.

import { useEffect, useRef } from 'react';
import { useLogic, BASKET_TYPES, BASKET_TYPE_LABEL, CADENCE_OPTIONS, NOT_DECIDED } from '@/src/logic/createBucket/useLogic';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { ConfirmDialog } from '@/src/widgets/ConfirmDialog/ConfirmDialog';
import { FieldCard, FieldRow, FormFrame, ImpactCard, MoreOptions, SegmentedField, SelectField, formFrameStyles as ff } from '@/src/widgets/FormFrame/FormFrame';
import styles from './BasketForm.module.css';

/** A field to open at (brief 19 Dec 2026, basket edit, Task 2.4): name, type, kind, funding or notes. */
export type BasketFormFocus = 'name' | 'type' | 'kind' | 'funding' | 'notes';

export function BasketForm({ basketId = null, focus }: { basketId?: string | null; focus?: string }) {
  const v = useLogic(basketId);
  const root = useRef<HTMLDivElement>(null);
  // Once loaded, scroll to the field an About row asked for and put the cursor in it.
  useEffect(() => {
    if (v.loading || !focus) return;
    const field = root.current?.querySelector<HTMLElement>(`[data-field="${focus}"]`);
    if (!field) return;
    field.scrollIntoView({ block: 'center' });
    field.querySelector<HTMLElement>('input, textarea, select, button')?.focus();
  }, [v.loading, focus]);

  return (
    <FormFrame
      title={v.editing ? 'Edit basket' : 'New basket'}
      context={v.context}
      onClose={v.goBack}
      phoneHeader="bar"
      impact={
        <ImpactCard>
          <p>{v.impact}</p>
        </ImpactCard>
      }
      primary={v.loading ? null : { label: v.editing ? 'Save basket' : 'Create basket', disabled: !v.canSave, busy: v.saving }}
      onSubmit={() => v.save()}
      error={v.saveError}
      after={
        !v.editing && !v.loading ? (
          <button type="button" className={styles.secondary} disabled={!v.canSave || v.saving} onClick={() => void v.save(true)}>
            Create and add items
          </button>
        ) : null
      }
    >
      <div ref={root} className={styles.fields}>
      <ScreenState loading={v.loading} />
      {v.applyAsk && (
        <ConfirmDialog
          title="Link the items already in it?"
          message={`${v.applyAsk.count} ${v.applyAsk.count === 1 ? 'item in this basket is' : 'items in this basket are'} not linked to an income yet. Items already linked keep their income.`}
          confirmLabel={`Link ${v.applyAsk.count === 1 ? 'it' : 'them'} too`}
          cancelLabel="Only new items"
          tone="neutral"
          onConfirm={() => void v.answerApply(true)}
          onCancel={() => void v.answerApply(false)}
        />
      )}
      {!v.loading && (
        <>
          {v.managed && <p className={ff.hint}>Dreda keeps this basket up to date from your debts.</p>}
          <div data-field="name">
          <FieldCard label="Name">
            <input className={ff.input} value={v.name} onChange={(e) => v.setName(e.target.value)} placeholder="e.g. Emergency fund" autoFocus={!v.editing && !focus} />
          </FieldCard>
          </div>

          <div data-field="type">
          <SegmentedField
            label="Type"
            value={v.type}
            onChange={v.setType}
            options={BASKET_TYPES.map((t) => ({ value: t, label: BASKET_TYPE_LABEL[t] }))}
            hint={v.typeLocked ? 'The type can change only while the basket has no items.' : undefined}
          />
          </div>

          {v.showKind && (
            <div data-field="kind">
            <SegmentedField
              label="Kind"
              value={v.kind}
              onChange={v.setKind}
              options={[
                { value: 'Fixed', label: 'Fixed' },
                { value: 'Variable', label: 'Variable' },
              ]}
              hint={v.kind === 'Fixed' ? 'Set bills: rent, school fees, subscriptions.' : 'A limit used through the month: food, transport.'}
            />
            </div>
          )}

          {/* New items paid from: the income line new items start linked to (brief "income links"). */}
          {v.showPaidFrom && (
            <div data-field="funding">
            <SelectField
              label="New items paid from"
              value={v.fundingLineId}
              onChange={v.setFundingLineId}
              groups={[...v.fundingGroups, { label: ' ', options: [{ value: '', label: NOT_DECIDED }] }]}
              placeholder={NOT_DECIDED}
            />
            </div>
          )}

          <FieldRow>
            <SelectField label="Starts" value={v.startMonth} onChange={v.setStartMonth} options={v.monthOptions} />
            <SelectField label="Cadence" value={v.cadence} onChange={(next) => v.setCadence(next as typeof v.cadence)} options={CADENCE_OPTIONS} />
          </FieldRow>
          {v.cadence === 'Custom' && (
            <FieldCard label="Repeat rule">
              <input className={ff.input} value={v.cadenceRule} onChange={(e) => v.setCadenceRule(e.target.value)} placeholder="FREQ=WEEKLY;BYDAY=MO,FR" />
              <span className={ff.hint}>{v.ruleValid ? 'Items repeat on this schedule unless they set their own.' : 'Use an RRULE, for example FREQ=MONTHLY;BYMONTHDAY=15.'}</span>
            </FieldCard>
          )}

          {v.showPaidFrom && <SelectField label="Default paid from" value={v.paidFrom} onChange={v.setPaidFrom} groups={v.paidFromGroups} placeholder="Choose" />}

          {v.type === 'Savings' && (
            <FieldRow>
              <FieldCard label={`Target amount (${v.currency})`}>
                <input className={ff.input} inputMode="decimal" value={v.targetAmount} onChange={(e) => v.setTargetAmount(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="0" />
              </FieldCard>
              <FieldCard label="Target date">
                <input type="date" className={ff.input} value={v.deadline} onChange={(e) => v.setDeadline(e.target.value)} />
              </FieldCard>
            </FieldRow>
          )}

          <MoreOptions defaultOpen={focus === 'notes'}>
            <div data-field="notes">
            <FieldCard label="Description">
              <textarea className={ff.input} rows={3} value={v.description} onChange={(e) => v.setDescription(e.target.value)} placeholder="What this basket is for" />
            </FieldCard>
            </div>
            <SelectField label="Currency" value={v.currency} onChange={v.setCurrency} options={v.currencyOptions.map((c) => ({ value: c.code, label: c.name }))} />
            <SelectField
              label="Automation default for its items"
              value={v.automation}
              onChange={(next) => v.setAutomation(next as 'off' | 'remind' | 'prepare')}
              options={[
                { value: 'off', label: 'Off' },
                { value: 'remind', label: 'Remind me' },
                { value: 'prepare', label: 'Prepare for confirmation' },
              ]}
            />
          </MoreOptions>
        </>
      )}
      </div>
    </FormFrame>
  );
}

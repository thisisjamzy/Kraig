'use client';

// The web homes for the debt forms (brief "Debts rebuild", Phase 8):
// New debt and Plan a debt in the centred step dialog (W4), the quick
// actions (Record a repayment, Payment plan, ...) in the 460px side sheet
// (W5). The form itself is the phone form (src/phone/screens/Debts/FormParts
// FormFrame), which hands its parts to the host given here. Esc, the close
// button and the scrim close it, asking "Discard?" first when filled in.

import { useId, type ReactNode } from 'react';
import { FormHostContext, type HostedForm } from '@/src/shared/debt/formHost';
import { SideSheet, StepDialog } from '@/src/widgets/Debts/Overlays';
import widget from '@/src/widgets/Debts/Debts.module.css';
import styles from './DebtsWeb.module.css';

function Body({ id, form }: { id: string; form: HostedForm }) {
  return (
    <form
      id={id}
      className={styles.hostedForm}
      autoComplete="off"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        form.primary.onClick();
      }}
    >
      {form.body}
      {form.error && (
        <p className={styles.hostedError} role="alert">
          {form.error}
        </p>
      )}
    </form>
  );
}

function Submit({ id, form }: { id: string; form: HostedForm }) {
  return (
    <button type="submit" form={id} className={widget.buttonPrimary} disabled={form.primary.busy}>
      {form.primary.busy ? (form.primary.busyLabel ?? 'Saving…') : form.primary.label}
    </button>
  );
}

function DialogFrame({ form }: { form: HostedForm }) {
  const id = useId();
  const names = (form.steps?.names ?? (form.steps ? [form.steps.name] : [])).map((n) => n.replace(/ \(optional\)$/, ''));
  return (
    <>
      <StepDialog
        title={form.title}
        steps={names}
        step={(form.steps?.at ?? 1) - 1}
        onClose={form.close}
        footer={
          <>
            {form.onBack && (
              <button type="button" className={widget.buttonTonal} onClick={form.onBack}>
                Back
              </button>
            )}
            <Submit id={id} form={form} />
          </>
        }
      >
        <Body id={id} form={form} />
      </StepDialog>
      {form.confirm}
    </>
  );
}

function SheetFrame({ form }: { form: HostedForm }) {
  const id = useId();
  return (
    <>
      <SideSheet title={form.title} onClose={form.close} footer={<Submit id={id} form={form} />}>
        <Body id={id} form={form} />
      </SideSheet>
      {form.confirm}
    </>
  );
}

const asDialog = (form: HostedForm) => <DialogFrame form={form} />;
const asSheet = (form: HostedForm) => <SheetFrame form={form} />;

/** New debt, Plan a debt: the centred step dialog (W4). */
export function InDialog({ children }: { children: ReactNode }) {
  return <FormHostContext.Provider value={asDialog}>{children}</FormHostContext.Provider>;
}

/** Record a repayment and the other quick actions: the side sheet (W5). */
export function InSheet({ children }: { children: ReactNode }) {
  return <FormHostContext.Provider value={asSheet}>{children}</FormHostContext.Provider>;
}

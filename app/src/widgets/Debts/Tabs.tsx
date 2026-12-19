// Tabs for Debts (docs/screens/debts/README.md):
//   - ListTabs: phone compact tabs (the selected one a tinted pill, no
//     counts) or the web grey pill with the selected tab in white.
//   - PageTabs: the web detail page's text tabs, a 2px primary underline
//     under the selected one and a hairline under the row.

import { useGlide } from '@/src/shared/hooks/useGlide';
import styles from './Debts.module.css';

export interface TabOption<T extends string> {
  value: T;
  label: string;
}

export function ListTabs<T extends string>({
  options,
  value,
  onChange,
  variant,
  label,
}: {
  options: TabOption<T>[];
  value: T;
  onChange: (value: T) => void;
  variant: 'phone' | 'web';
  label: string;
}) {
  const glide = useGlide<HTMLDivElement>(value);
  return (
    <div ref={glide} className={styles.listTabs} data-variant={variant} role="tablist" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={o.value === value}
          className={styles.listTab}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function PageTabs<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: TabOption<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  const glide = useGlide<HTMLDivElement>(value);
  return (
    <div ref={glide} className={styles.pageTabs} role="tablist" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={o.value === value} className={styles.pageTab} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

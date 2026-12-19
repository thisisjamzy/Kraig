'use client';

import type { CSSProperties } from 'react';
import cf from './CardForm.module.css';

/**
 * The chosen segment's pill, drawn once and slid between segments with a
 * spring (the CSS stand-in for Framer Motion's layoutId, 19 Dec 2026).
 * Put it first inside a `cf.segmented` that has `data-thumb`; the segments
 * must be equal width (they are: flex 1). Hidden when nothing is chosen.
 */
export function SegmentThumb({ index, count }: { index: number; count: number }) {
  return (
    <span
      className={cf.segmentThumb}
      data-hidden={index < 0 || undefined}
      style={{ '--i': Math.max(index, 0), '--n': Math.max(count, 1) } as CSSProperties}
      aria-hidden
    />
  );
}

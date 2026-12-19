'use client';

// A sliding tab highlight for tabs of different widths (19 Dec 2026), the
// CSS stand-in for Framer Motion's layoutId. Attach the ref to the tablist;
// the hook measures the selected tab ([aria-selected='true'] or
// [aria-checked='true']) and writes --glide-x and --glide-w on the list.
// The list's own ::before or ::after draws the highlight from those and
// transitions them. data-glide is set once measured, so the first paint
// shows the highlight in place and only later changes slide.

import { useLayoutEffect, useRef } from 'react';

const SELECTED = ":scope > [aria-selected='true'], :scope > [aria-checked='true']";

export function useGlide<T extends HTMLElement>(selectedKey: unknown) {
  const ref = useRef<T>(null);

  useLayoutEffect(() => {
    const list = ref.current;
    if (!list) return;
    const measure = () => {
      const tab = list.querySelector<HTMLElement>(SELECTED);
      if (!tab) {
        list.removeAttribute('data-glide');
        return;
      }
      list.style.setProperty('--glide-x', `${tab.offsetLeft}px`);
      list.style.setProperty('--glide-w', `${tab.offsetWidth}px`);
      if (!list.hasAttribute('data-glide')) {
        // Shown in place first; transitions start from the next change.
        list.setAttribute('data-glide', 'placing');
        requestAnimationFrame(() => list.setAttribute('data-glide', ''));
      }
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(list);
    return () => resize.disconnect();
  }, [selectedKey]);

  return ref;
}

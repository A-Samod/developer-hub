'use client';

import Link from 'next/link';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import IconButton from '@/components/ui/IconButton';

export type OverflowItem = {
  label: string;
  onClick?: () => void;
  href?: string;
  danger?: boolean;
};

type Props = {
  items: OverflowItem[];
  label?: string;
};

export default function RowOverflowMenu({ items, label = 'More actions' }: Props) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  // The menu is rendered in a portal with fixed position so a parent with
  // overflow:hidden (list panels, cards) can't clip it. Opens upward when
  // there isn't room below, and stays inside the window.
  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const place = () => {
      const anchor = rootRef.current?.getBoundingClientRect();
      const menu = menuRef.current;
      if (!anchor || !menu) return;
      const w = menu.offsetWidth;
      const h = menu.offsetHeight;
      const gap = 4;
      const below = anchor.bottom + gap + h <= window.innerHeight - 8;
      const top = below ? anchor.bottom + gap : Math.max(8, anchor.top - gap - h);
      const left = Math.min(Math.max(8, anchor.right - w), window.innerWidth - w - 8);
      setPos({ top, left });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      const t = e.target as Node;
      if (!rootRef.current?.contains(t) && !menuRef.current?.contains(t)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="relative" ref={rootRef}>
      <IconButton
        label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
          <circle cx="5" cy="12" r="1.75" />
          <circle cx="12" cy="12" r="1.75" />
          <circle cx="19" cy="12" r="1.75" />
        </svg>
      </IconButton>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            style={{
              top: pos?.top ?? 0,
              left: pos?.left ?? 0,
              visibility: pos ? 'visible' : 'hidden',
            }}
            className="fixed z-[60] min-w-[10rem] rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] py-1 shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            {items.map((item) => {
              const className = `block w-full px-3 py-2 text-left text-sm transition hover:bg-[var(--color-hover)] ${
                item.danger ? 'font-medium text-[var(--color-danger)]' : 'text-[var(--color-ink)]'
              }`;
              if (item.href) {
                return (
                  <Link key={item.label} href={item.href} role="menuitem" className={className} onClick={() => setOpen(false)}>
                    {item.label}
                  </Link>
                );
              }
              return (
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  className={className}
                  onClick={() => {
                    setOpen(false);
                    item.onClick?.();
                  }}
                >
                  {item.label}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
}

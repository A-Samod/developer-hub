'use client';

import { useEffect, useRef } from 'react';
import { toast } from 'sonner';

export type ConfirmOptions = {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Red confirm button — use for delete / remove / sign out. */
  danger?: boolean;
};

type CardProps = ConfirmOptions & { onConfirm: () => void; onCancel: () => void };

function ConfirmCard({
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  onConfirm,
  onCancel,
}: CardProps) {
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // Focus the confirm button so Enter confirms and Esc cancels.
    const previous = document.activeElement as HTMLElement | null;
    confirmRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      if (previous && document.contains(previous)) previous.focus({ preventScroll: true });
    };
  }, [onCancel]);

  return (
    <div role="alertdialog" aria-label={title} className="flex w-full items-start gap-3">
      <span
        aria-hidden
        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
          danger
            ? 'bg-[var(--color-danger-soft)] text-[var(--color-danger)]'
            : 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]'
        }`}
      >
        !
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-[var(--color-ink)]">{title}</p>
        {message && <p className="mt-0.5 text-[13px] leading-snug text-[var(--color-muted)]">{message}</p>}
        <div className="mt-3 flex justify-end gap-2">
          <button type="button" className="btn-secondary btn-sm" onClick={onCancel}>
            {cancelLabel}
          </button>
          <button
            ref={confirmRef}
            type="button"
            className={`${danger ? 'btn-danger' : 'btn-primary'} btn-sm`}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Ask for confirmation in a toast instead of the browser's confirm().
 * Resolves true on confirm, false on cancel / Esc / dismiss.
 */
export function confirmToast(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: boolean, id: string | number) => {
      if (settled) return;
      settled = true;
      resolve(value);
      toast.dismiss(id);
    };

    toast.custom(
      (id) => (
        <ConfirmCard {...options} onConfirm={() => finish(true, id)} onCancel={() => finish(false, id)} />
      ),
      {
        duration: Infinity,
        className: 'w-full! rounded-xl! p-4!',
        onDismiss: (t) => finish(false, t.id),
      }
    );
  });
}

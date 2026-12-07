'use client';
import { useEffect, useRef, type ReactNode } from 'react';

export interface ModalProps {
  open: boolean;
  title: string;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
  /** `lg`: a wider dialog (galleries, pickers). */
  size?: 'md' | 'lg';
}

/** Accessible modal on the native <dialog> element (focus trap and Esc handled by the browser). */
export function Modal({
  open,
  title,
  closeLabel,
  onClose,
  children,
  size = 'md',
}: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="modal-title"
      className={
        size === 'lg'
          ? 'm-auto w-[min(56rem,calc(100%-2rem))] rounded-xl p-0 backdrop:bg-black/40'
          : 'm-auto w-[min(32rem,calc(100%-2rem))] rounded-xl p-0 backdrop:bg-black/40'
      }
    >
      <div className="flex items-center justify-between border-b border-gray-200 p-4">
        <h2 id="modal-title" className="text-base font-bold">
          {title}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={closeLabel}
          className="rounded p-1 text-gray-500 hover:bg-gray-100"
        >
          ×
        </button>
      </div>
      <div className="max-h-[75dvh] overflow-y-auto p-4">{children}</div>
    </dialog>
  );
}

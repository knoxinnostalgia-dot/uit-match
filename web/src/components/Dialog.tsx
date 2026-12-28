import { useLayoutEffect, useRef, type ReactNode } from 'react';

export default function Dialog({ children, label, onClose, busy = false, center = false }:
  { children: ReactNode; label: string; onClose: () => void; busy?: boolean; center?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = ref.current!;
    const previous = document.documentElement.style.overflow;
    const opener = document.activeElement;
    element.showModal();
    document.documentElement.style.overflow = 'hidden';
    return () => {
      element.close();
      document.documentElement.style.overflow = previous;
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    };
  }, []);
  return <dialog ref={ref} className={center ? 'glass-dialog centered' : 'glass-dialog'} aria-label={label}
    onCancel={e => { e.preventDefault(); if (!busy) onClose(); }}
    onClick={e => { if (!busy && e.target === e.currentTarget) onClose(); }}>
    <div className={center ? 'modal' : 'sheet'}>
      <button className="dialog-close" aria-label="Close dialog" onClick={onClose} disabled={busy} type="button">×</button>
      {children}
    </div>
  </dialog>;
}

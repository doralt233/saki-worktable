import React, { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { pushBackHandler } from '@/utils/backNavigation';

interface GlassDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  footer?: React.ReactNode;
  preventEscapeClose?: boolean;
  children: React.ReactNode;
}

/**
 * Accessible native modal dialog adhering to modern <dialog> top-layer patterns:
 * - Uses showModal() for focus containment, Esc/back-gesture dismissal, and inert background
 * - Uses closedby="any" with pointerdown/pointerup fallback for backdrop light-dismiss
 */
export const GlassDialog: React.FC<GlassDialogProps> = ({
  open,
  onClose,
  title,
  subtitle,
  maxWidthClass = 'w-[min(96vw,560px)]',
  footer,
  preventEscapeClose = false,
  children,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canPage, setCanPage] = useState(false);

  useEffect(() => {
    const box = scrollRef.current;
    if (!open || !box) return;
    const measure = () => setCanPage(box.clientHeight > 0 && box.scrollHeight > box.clientHeight + 1);
    const frame = requestAnimationFrame(measure);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(box);
    if (box.firstElementChild) observer?.observe(box.firstElementChild);
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [open]);

  const page = (direction: number) => {
    const box = scrollRef.current;
    if (box) box.scrollTop += direction * Math.max(1, box.clientHeight - 40);
  };

  // Some WebViews deliver the swipe but never pan the overflow element.
  // Recover on release only when native scrolling did not move the form.
  const swipe = useRef<{ x: number; y: number; top: number } | null>(null);
  const startSwipe = (event: React.TouchEvent<HTMLDivElement>) => {
    swipe.current = null;
    const box = event.currentTarget;
    if (event.touches.length !== 1 || !box.clientHeight || box.scrollHeight <= box.clientHeight) return;
    let target = event.target instanceof HTMLElement ? event.target : null;
    while (target && target !== box) {
      if (target.matches('textarea, select, input[type="range"], [contenteditable="true"]')) return;
      if (target.scrollHeight > target.clientHeight && /auto|scroll/.test(getComputedStyle(target).overflowY)) return;
      target = target.parentElement;
    }
    const touch = event.touches[0];
    swipe.current = { x: touch.clientX, y: touch.clientY, top: box.scrollTop };
  };

  const finishSwipe = (event: React.TouchEvent<HTMLDivElement>) => {
    const start = swipe.current;
    swipe.current = null;
    if (!start || event.touches.length || !event.changedTouches.length) return;
    const touch = event.changedTouches[0];
    const distance = start.y - touch.clientY;
    if (Math.abs(distance) < 24 || Math.abs(distance) <= Math.abs(start.x - touch.clientX)) return;
    const box = event.currentTarget;
    requestAnimationFrame(() => {
      if (box.isConnected && Math.abs(box.scrollTop - start.top) < 1 && !window.getSelection()?.toString()) {
        box.scrollTop += distance;
      }
    });
  };

  const titleId = useId();
  const backHandlerId = useId();

  useEffect(() => {
    if (!open) return;
    return pushBackHandler(`dialog-${backHandlerId}`, () => {
      const dialog = dialogRef.current;
      if (dialog && dialog.open) {
        dialog.close();
      } else {
        onClose();
      }
    });
  }, [open, backHandlerId, onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      if (open) onClose();
    };
    const handleCancel = (e: Event) => {
      if (preventEscapeClose) {
        e.preventDefault();
      }
    };

    dialog.addEventListener('close', handleClose);
    dialog.addEventListener('cancel', handleCancel);

    // Fallback light-dismiss when HTMLDialogElement.prototype.closedBy is unsupported
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      );
    };

    const handlePointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const handlePointerUp = (e: PointerEvent) => {
      if (
        !('closedBy' in HTMLDialogElement.prototype) &&
        pressedOutside &&
        isOutside(e) &&
        dialog.open
      ) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', handlePointerDown);
    dialog.addEventListener('pointerup', handlePointerUp);

    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('cancel', handleCancel);
      dialog.removeEventListener('pointerdown', handlePointerDown);
      dialog.removeEventListener('pointerup', handlePointerUp);
    };
  }, [open, onClose, preventEscapeClose]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
      className={`glass-dialog ${maxWidthClass} rounded-[28px] animate-pop-in`}
    >
      <div className={`glass-panel rounded-[28px] text-slate-900 dark:text-slate-100 ${footer ? 'glass-dialog-with-footer flex flex-col overflow-hidden' : ''}`}>
        <div className="shrink-0 flex items-start justify-between gap-3 px-4 sm:px-6 pt-4 sm:pt-5 pb-3 sm:pb-4 border-b border-slate-900/5 dark:border-white/10">
          <div className="min-w-0 flex-1">
            <h1
              id={titleId}
              className="text-lg font-semibold tracking-tight leading-snug"
            >
              {title}
            </h1>
            {subtitle && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-words">
                {subtitle}
              </p>
            )}
          </div>
          {canPage && (
            <div className="dialog-paging" aria-label="表单翻页">
              <button type="button" aria-label="向上翻页" onClick={() => page(-1)}><ChevronUp /></button>
              <button type="button" aria-label="向下翻页" onClick={() => page(1)}><ChevronDown /></button>
            </div>
          )}
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="关闭弹窗"
            className="shrink-0 min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/10 dark:hover:bg-white/15 text-slate-600 dark:text-slate-300 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          className="dialog-scroll-region"
          ref={scrollRef}
          onTouchStart={startSwipe}
          onTouchEnd={finishSwipe}
          onTouchCancel={() => { swipe.current = null; }}
        >
          <div className="dialog-scroll-content">
            <div
              className={`px-3.5 sm:px-6 py-3.5 sm:py-5 ${
                footer ? 'min-h-0 overflow-y-auto overscroll-contain touch-scroll' : 'pb-[calc(1.25rem+env(safe-area-inset-bottom))]'
              }`}
            >
              {children}
            </div>

            {footer && (
              <div className="shrink-0 border-t border-slate-900/5 dark:border-white/10 px-4 sm:px-6 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] bg-white/40 dark:bg-slate-900/35">
                {footer}
              </div>
            )}
          </div>
        </div>
      </div>
    </dialog>
  );
};

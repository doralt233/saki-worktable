import React from 'react';
import { AlertTriangle, HelpCircle, ShieldAlert } from 'lucide-react';
import { GlassDialog } from '@/components/GlassDialog';

export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  details?: string[];
  confirmText?: string;
  cancelText?: string;
  tone?: 'danger' | 'warning' | 'primary';
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  onClose,
  onConfirm,
  title,
  description,
  details,
  confirmText = '确认执行',
  cancelText = '取消',
  tone = 'warning',
}) => {
  const toneConfig =
    tone === 'danger'
      ? {
          icon: ShieldAlert,
          badgeBg: 'bg-rose-500/15 text-rose-600 dark:text-rose-300',
          boxBg:
            'bg-rose-500/8 border-rose-500/25 text-rose-800 dark:text-rose-200',
          confirmBtn:
            'bg-rose-500 hover:bg-rose-600 text-white shadow-md shadow-rose-500/25',
        }
      : tone === 'primary'
        ? {
            icon: HelpCircle,
            badgeBg: 'bg-blue-500/15 text-blue-600 dark:text-blue-300',
            boxBg:
              'bg-blue-500/8 border-blue-500/25 text-blue-800 dark:text-blue-200',
            confirmBtn:
              'bg-blue-500 hover:bg-blue-600 text-white shadow-md shadow-blue-500/25',
          }
        : {
            icon: AlertTriangle,
            badgeBg: 'bg-amber-500/15 text-amber-600 dark:text-amber-300',
            boxBg:
              'bg-amber-500/8 border-amber-500/25 text-amber-800 dark:text-amber-200',
            confirmBtn:
              'bg-amber-500 hover:bg-amber-600 text-white shadow-md shadow-amber-500/25',
          };

  const Icon = toneConfig.icon;

  return (
    <GlassDialog
      open={open}
      onClose={onClose}
      title={title}
      maxWidthClass="w-[min(94vw,440px)]"
    >
      <div className="space-y-4">
        <div
          className={`p-3.5 rounded-2xl border flex items-start gap-3 ${toneConfig.boxBg}`}
        >
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${toneConfig.badgeBg}`}
          >
            <Icon className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1 space-y-1.5 text-[0.8125rem] leading-relaxed">
            <p className="font-medium text-slate-900 dark:text-slate-100">
              {description}
            </p>
            {details && details.length > 0 && (
              <ul className="space-y-0.5 text-xs opacity-90 list-disc list-inside">
                {details.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-2xl text-[0.8125rem] font-medium glass-pill text-slate-700 dark:text-slate-200"
          >
            {cancelText}
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm();
              onClose();
            }}
            className={`px-4 py-2 rounded-2xl text-[0.8125rem] font-semibold transition-colors ${toneConfig.confirmBtn}`}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </GlassDialog>
  );
};

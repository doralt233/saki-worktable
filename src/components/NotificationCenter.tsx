import React from 'react';
import { BellRing, Check, Clock, RotateCcw, Sparkles, X } from 'lucide-react';
import { useApp } from '@/context/AppContext';

export const NotificationCenter: React.FC = () => {
  const {
    inAppAlerts,
    dismissAlert,
    snoozeAlertTask,
    toggleTaskComplete,
    toast,
    dismissToast,
    undoLastCompletion,
  } = useApp();

  return (
    <>
      {/* Top Floating Apple Alert Stack */}
      {inAppAlerts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed top-3 inset-x-3 md:inset-x-auto md:right-4 z-50 flex flex-col gap-2.5 md:w-[min(92vw,370px)] pointer-events-none pt-safe"
        >
          {inAppAlerts.slice(0, 3).map((alert) => (
            <div
              key={alert.id}
              className="glass-panel rounded-2xl p-3.5 shadow-xl pointer-events-auto animate-pop-in border-l-4 border-l-blue-500"
            >
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <BellRing className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[0.9375rem] font-semibold text-slate-900 dark:text-slate-100 break-words leading-snug">
                    {alert.title}
                  </div>
                  <div className="text-[0.8125rem] text-slate-700 dark:text-slate-300 mt-0.5 leading-relaxed break-words">
                    {alert.body}
                  </div>
                  {alert.taskId && (
                    <div className="flex flex-wrap items-center gap-2 mt-2.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          toggleTaskComplete(alert.taskId!, {
                            x: (rect.left + rect.width / 2) / window.innerWidth,
                            y: (rect.top + rect.height / 2) / window.innerHeight,
                          });
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-medium bg-emerald-500 text-white hover:bg-emerald-600 transition-colors"
                      >
                        <Check className="w-3.5 h-3.5" />
                        标为完成
                      </button>
                      <button
                        type="button"
                        onClick={() => snoozeAlertTask(alert, 15)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-medium bg-slate-900/5 dark:bg-white/10 hover:bg-slate-900/10 dark:hover:bg-white/15 transition-colors"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        15分钟后
                      </button>
                      <button
                        type="button"
                        onClick={() => snoozeAlertTask(alert, 60)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-medium bg-slate-900/5 dark:bg-white/10 hover:bg-slate-900/10 dark:hover:bg-white/15 transition-colors"
                      >
                        1小时后
                      </button>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => dismissAlert(alert.id)}
                  aria-label="关闭提醒"
                  className="p-1 rounded-full hover:bg-slate-900/5 dark:hover:bg-white/10 text-slate-400"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Bottom Floating Encouragement & Undo Toast */}
      {toast && (
        <div
          role="status"
          className="fixed inset-x-3 md:inset-x-auto md:left-1/2 md:-translate-x-1/2 bottom-[88px] md:bottom-6 z-50 flex justify-center pointer-events-none"
        >
          <div
            className={`w-full max-w-[420px] pointer-events-auto animate-pop-in glass-panel rounded-2xl md:rounded-full px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-2.5 sm:gap-3 shadow-2xl ${
              toast.isAchievement
                ? 'ring-2 ring-amber-400/60 bg-gradient-to-r from-amber-50/90 to-white/85 dark:from-amber-950/80 dark:to-slate-900/85'
                : ''
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div
                className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                  toast.isAchievement
                    ? 'bg-amber-500 text-white'
                    : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                }`}
              >
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold break-words line-clamp-2 leading-snug">
                  {toast.message}
                </div>
                {toast.subtext && (
                  <div className="text-xs text-slate-600 dark:text-slate-400 break-words">
                    {toast.subtext}
                  </div>
                )}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {toast.undoTaskId && (
                <button
                  type="button"
                  onClick={() => undoLastCompletion(toast.undoTaskId!)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-slate-900/8 dark:bg-white/12 hover:bg-slate-900/15 transition-colors"
                >
                  <RotateCcw className="w-3 h-3" />
                  撤销
                </button>
              )}
              <button
                type="button"
                onClick={dismissToast}
                aria-label="关闭提示"
                className="p-1 rounded-full text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

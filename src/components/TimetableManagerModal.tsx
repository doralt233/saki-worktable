import React, { useState } from 'react';
import {
  Check,
  Copy,
  Eraser,
  FolderKanban,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { GlassDialog } from '@/components/GlassDialog';
import { useApp } from '@/context/AppContext';

interface TimetableManagerModalProps {
  open: boolean;
  onClose: () => void;
}

export const TimetableManagerModal: React.FC<TimetableManagerModalProps> = ({
  open,
  onClose,
}) => {
  const {
    timetables,
    activeTimetable,
    switchTimetable,
    createTimetable,
    renameTimetable,
    deleteTimetable,
    clearCurrentTimetable,
  } = useApp();

  const [newName, setNewName] = useState('');
  const [copyCurrent, setCopyCurrent] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const targetName =
      newName.trim() || `课表 ${timetables.length + 1}`;
    createTimetable(targetName, copyCurrent);
    setNewName('');
    setCopyCurrent(false);
  };

  const startRename = (id: string, currentName: string) => {
    setEditingId(id);
    setEditingName(currentName);
  };

  const commitRename = (id: string) => {
    if (editingName.trim()) {
      renameTimetable(id, editingName);
    }
    setEditingId(null);
    setEditingName('');
  };

  return (
    <GlassDialog
      open={open}
      onClose={() => {
        setEditingId(null);
        setConfirmClear(false);
        setConfirmDeleteId(null);
        onClose();
      }}
      title="多课表管理与切换"
      subtitle="不同课表拥有独立的课程、作息时间、调休与考试记录，可随时切换共存"
      maxWidthClass="w-[min(95vw,660px)]"
    >
      <div className="space-y-5">
        {/* Create new timetable form */}
        <form
          onSubmit={handleCreate}
          className="p-4 rounded-2xl bg-blue-500/8 dark:bg-sky-500/10 border border-blue-500/20 space-y-3"
        >
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
            <FolderKanban className="w-4 h-4 text-blue-500" />
            新建课表
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="例如：大二下学期 / 考研表"
              className="glass-input flex-1 min-w-0 rounded-2xl px-3.5 py-2 text-sm"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-2xl text-sm font-semibold bg-blue-500 hover:bg-blue-600 text-white shadow-sm whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              创建并切换
            </button>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={copyCurrent}
              onChange={(e) => setCopyCurrent(e.target.checked)}
            />
            <Copy className="w-3.5 h-3.5 opacity-75" />
            复制当前课表「{activeTimetable.name}」的课程与作息作为模板
          </label>
        </form>

        {/* Timetable list */}
        <div className="space-y-2.5">
          {timetables.map((tt) => {
            const isActive = tt.id === activeTimetable.id;
            const isEditing = editingId === tt.id;
            const isConfirmingDelete = confirmDeleteId === tt.id;

            return (
              <div
                key={tt.id}
                className={`rounded-2xl p-3.5 border transition-all ${
                  isActive
                    ? 'border-blue-500/50 bg-blue-500/10 dark:bg-sky-500/12 shadow-sm'
                    : 'border-slate-900/10 dark:border-white/10 bg-white/60 dark:bg-white/5'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="min-w-0 flex-1">
                    {isEditing ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              commitRename(tt.id);
                            } else if (e.key === 'Escape') {
                              setEditingId(null);
                            }
                          }}
                          autoFocus
                          className="glass-input rounded-xl px-3 py-1.5 text-sm flex-1"
                        />
                        <button
                          type="button"
                          onClick={() => commitRename(tt.id)}
                          className="p-2 rounded-xl bg-emerald-500 text-white"
                          aria-label="保存课表名称"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                          {tt.name}
                        </span>
                        {isActive && (
                          <span className="text-xs px-2 py-0.5 rounded-full bg-blue-500 text-white font-semibold">
                            当前使用
                          </span>
                        )}
                      </div>
                    )}

                    <div className="text-xs text-slate-600 dark:text-slate-300 mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                      <span>{tt.courses.length} 门课程</span>
                      <span>{tt.schedules.length} 条排课</span>
                      <span>{tt.exams.length} 场考试</span>
                      <span>开学：{tt.semester.startDate}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {!isActive && (
                      <button
                        type="button"
                        onClick={() => switchTimetable(tt.id)}
                        className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-blue-500 text-white hover:bg-blue-600"
                      >
                        切换使用
                      </button>
                    )}

                    {!isEditing && (
                      <button
                        type="button"
                        onClick={() => startRename(tt.id, tt.name)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium glass-pill text-slate-700 dark:text-slate-200"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        重命名
                      </button>
                    )}

                    {isActive &&
                      (confirmClear ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              clearCurrentTimetable();
                              setConfirmClear(false);
                            }}
                            className="px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-amber-500 text-white"
                          >
                            确认清空
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmClear(false)}
                            className="px-2 py-1.5 rounded-xl text-xs glass-pill"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmClear(true)}
                          disabled={tt.courses.length === 0 && tt.schedules.length === 0}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium bg-amber-500/12 text-amber-700 dark:text-amber-300 disabled:opacity-40"
                        >
                          <Eraser className="w-3.5 h-3.5" />
                          清空课程
                        </button>
                      ))}

                    {timetables.length > 1 &&
                      (isConfirmingDelete ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              deleteTimetable(tt.id);
                              setConfirmDeleteId(null);
                            }}
                            className="px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-rose-500 text-white"
                          >
                            确认删除
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1.5 rounded-xl text-xs glass-pill"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(tt.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium bg-rose-500/12 text-rose-700 dark:text-rose-300"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          删除
                        </button>
                      ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </GlassDialog>
  );
};

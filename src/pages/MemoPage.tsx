import React, { useMemo, useState } from 'react';
import {
  LayoutGrid,
  ListOrdered,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import type { QuadrantId, TaskItem } from '@/types/models';
import { QUADRANT_META, sortTasksByPriority } from '@/utils/taskPriority';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { NoticeImportModal } from '@/components/NoticeImportModal';
import { TaskSortSelect } from '@/components/TaskSortSelect';
import { TaskCard } from '@/components/TaskCard';
import { TaskModal } from '@/components/TaskModal';

const QUADRANTS_ORDER: QuadrantId[] = [
  'do_first',
  'schedule',
  'delegate',
  'eliminate',
];

export const MemoPage: React.FC = () => {
  const { state, updateSettings, updateTask, clearCompletedTasks } = useApp();
  const [viewMode, setViewMode] = useState<'list' | 'quadrant'>('list');
  const [statusFilter, setStatusFilter] = useState<'pending' | 'completed' | 'all'>('pending');
  const [courseFilter, setCourseFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [noticeImportOpen, setNoticeImportOpen] = useState(false);
  const [clearCompletedConfirmOpen, setClearCompletedConfirmOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);

  const completedCount = useMemo(
    () => state.tasks.filter((t) => t.completed).length,
    [state.tasks]
  );

  const courseMap = useMemo(
    () => new Map(state.courses.map((c) => [c.id, c])),
    [state.courses]
  );

  const evaluated = useMemo(() => {
    const sorted = sortTasksByPriority(state.tasks, new Date(), state.settings.memoSort);
    return sorted.filter((item) => {
      if (statusFilter === 'pending' && item.task.completed) return false;
      if (statusFilter === 'completed' && !item.task.completed) return false;
      if (courseFilter !== 'all' && item.task.courseId !== courseFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hitTitle = item.task.title.toLowerCase().includes(q);
        const hitDesc = (item.task.description || '').toLowerCase().includes(q);
        const hitLocation = (item.task.location || '').toLowerCase().includes(q);
        if (!hitTitle && !hitDesc && !hitLocation) return false;
      }
      return true;
    });
  }, [state.tasks, state.settings.memoSort, statusFilter, courseFilter, searchQuery]);

  const moveTaskToQuadrant = (task: TaskItem, target: QuadrantId) => {
    const patch: Partial<TaskItem> = {};
    if (target === 'do_first') {
      patch.importance = 3;
      patch.manualUrgency = 3;
    } else if (target === 'schedule') {
      patch.importance = 3;
      patch.manualUrgency = 1;
    } else if (target === 'delegate') {
      patch.importance = 1;
      patch.manualUrgency = 3;
    } else {
      patch.importance = 1;
      patch.manualUrgency = 1;
    }
    updateTask(task.id, patch);
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="glass-panel rounded-[26px] p-4 flex flex-col md:flex-row md:flex-wrap md:items-center md:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 rounded-2xl bg-slate-900/5 dark:bg-white/10">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[0.8125rem] font-semibold transition-all ${
                viewMode === 'list'
                  ? 'bg-white dark:bg-slate-800 shadow-sm text-blue-600 dark:text-blue-400'
                  : 'text-slate-700 dark:text-slate-300'
              }`}
            >
              <ListOrdered className="w-3.5 h-3.5" />
              备忘列表
            </button>
            <button
              type="button"
              onClick={() => setViewMode('quadrant')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[0.8125rem] font-semibold transition-all ${
                viewMode === 'quadrant'
                  ? 'bg-white dark:bg-slate-800 shadow-sm text-blue-600 dark:text-blue-400'
                  : 'text-slate-700 dark:text-slate-300'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              四象限矩阵
            </button>
          </div>
          <TaskSortSelect value={state.settings.memoSort} onChange={(memoSort) => updateSettings({ memoSort })} />

          <div className="inline-flex p-1 rounded-2xl bg-slate-900/5 dark:bg-white/10 text-[0.8125rem]">
            {([
              { id: 'pending', label: '待完成' },
              { id: 'completed', label: '已完成' },
              { id: 'all', label: '全部' },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-2.5 py-1 rounded-xl font-medium ${
                  statusFilter === tab.id
                    ? 'bg-white dark:bg-slate-800 shadow-sm text-blue-600 dark:text-blue-400'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[140px] sm:flex-none">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索任务..."
              className="glass-input w-full sm:w-44 rounded-2xl pl-8 pr-3 py-1.5 text-[0.8125rem]"
            />
          </div>

          <select
            value={courseFilter}
            onChange={(e) => setCourseFilter(e.target.value)}
            className="glass-input rounded-2xl px-3 py-1.5 text-[0.8125rem] min-w-0 max-w-full sm:max-w-[155px]"
          >
            <option value="all">全部课程</option>
            {state.courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          {completedCount > 0 && (
            <button
              type="button"
              onClick={() => setClearCompletedConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-[0.8125rem] font-semibold bg-rose-500/12 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20"
            >
              <Trash2 className="w-4 h-4" />
              清空已完成 ({completedCount})
            </button>
          )}

          <button
            type="button"
            onClick={() => setNoticeImportOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-[0.8125rem] font-semibold bg-blue-500/12 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20"
          >
            <Sparkles className="w-4 h-4" />
            智能总结
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingTask(null);
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl text-[0.8125rem] font-semibold bg-blue-500 text-white shadow-md shadow-blue-500/25 hover:bg-blue-600"
          >
            <Plus className="w-4 h-4" />
            新建备忘
          </button>
        </div>
      </div>

      {/* Content */}
      {viewMode === 'list' ? (
        <div className="glass-panel rounded-[28px] p-4 sm:p-5 space-y-2.5">
          {evaluated.length === 0 ? (
            <div className="py-14 text-center text-sm text-slate-500">
              当前筛选条件下没有任务，点击右上角「新建备忘」开始规划吧
            </div>
          ) : (
            evaluated.map((item) => (
              <TaskCard
                key={item.task.id}
                evaluated={item} sortMode={state.settings.memoSort}
                course={
                  item.task.courseId
                    ? courseMap.get(item.task.courseId)
                    : undefined
                }
                onEdit={(task) => {
                  setEditingTask(task);
                  setModalOpen(true);
                }}
              />
            ))
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {QUADRANTS_ORDER.map((qid) => {
            const meta = QUADRANT_META[qid];
            const items = evaluated.filter((e) => e.quadrant === qid);
            return (
              <section
                key={qid}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const droppedId = e.dataTransfer.getData('text/plain');
                  const found = state.tasks.find((t) => t.id === droppedId);
                  if (found) moveTaskToQuadrant(found, qid);
                }}
                className="glass-panel rounded-[26px] p-4 flex flex-col min-h-[260px]"
              >
                <div className="flex items-center justify-between mb-3 pb-2.5 border-b border-slate-900/5 dark:border-white/10">
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: meta.accentColor }}
                      />
                      <h3 className="text-[0.9375rem] font-bold">{meta.title}</h3>
                      <span className="text-xs px-2 py-0.5 rounded-full glass-pill text-slate-700 dark:text-slate-300 font-semibold">
                        {items.length}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                      {meta.subtitle}
                    </p>
                  </div>
                </div>

                <div className="space-y-2.5 flex-1">
                  {items.length === 0 ? (
                    <div className="h-full min-h-[120px] flex items-center justify-center text-xs text-slate-400 border border-dashed border-slate-400/25 rounded-2xl">
                      暂无该象限任务（可拖拽卡片到此处）
                    </div>
                  ) : (
                    items.map((item) => (
                      <div
                        key={item.task.id}
                        draggable
                        onDragStart={(e) =>
                          e.dataTransfer.setData('text/plain', item.task.id)
                        }
                        className="cursor-grab active:cursor-grabbing"
                      >
                        <TaskCard
                          evaluated={item} sortMode={state.settings.memoSort}
                          course={
                            item.task.courseId
                              ? courseMap.get(item.task.courseId)
                              : undefined
                          }
                          onEdit={(task) => {
                            setEditingTask(task);
                            setModalOpen(true);
                          }}
                        />
                      </div>
                    ))
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <TaskModal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingTask(null);
        }}
        editingTask={editingTask}
      />
      <NoticeImportModal
        open={noticeImportOpen}
        onClose={() => setNoticeImportOpen(false)}
      />
      <ConfirmDialog
        open={clearCompletedConfirmOpen}
        onClose={() => setClearCompletedConfirmOpen(false)}
        onConfirm={() => {
          clearCompletedTasks();
          setClearCompletedConfirmOpen(false);
        }}
        tone="danger"
        title="清空已完成备忘"
        description={`确定要永久清空全部 ${completedCount} 条已完成的备忘吗？此操作不可撤销。`}
        confirmText="确认清空"
        cancelText="取消"
      />
    </div>
  );
};

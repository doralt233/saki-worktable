import type { TaskSort } from '@/types/models';
import { TASK_SORT_OPTIONS } from '@/utils/taskPriority';

interface Props {
  value?: TaskSort;
  onChange: (value: TaskSort) => void;
}

export function TaskSortSelect({ value = 'smart', onChange }: Props) {
  return (
    <select
      aria-label="备忘排序"
      className="max-w-full rounded-xl bg-slate-900/5 dark:bg-slate-800 px-2 py-2 text-[0.8125rem] font-semibold"
      value={value}
      onChange={(event) => onChange(event.target.value as TaskSort)}
    >
      {Object.entries(TASK_SORT_OPTIONS).map(([key, label]) => (
        <option key={key} value={key}>{label}</option>
      ))}
    </select>
  );
}

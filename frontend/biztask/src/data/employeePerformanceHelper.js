import { isTaskOverdue } from './taskManagementData';

export const PERFORMANCE_PERIODS = [
  { id: 'week', label: 'Week', graphTitle: 'Daily Task Performance' },
  { id: 'month', label: 'Month', graphTitle: 'Weekly Task Performance' },
  { id: 'year', label: 'Year', graphTitle: 'Monthly Task Performance' },
];

const dayKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const formatRange = (start, end) => `${new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(start)} – ${new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' }).format(end)}`;

export function getTasksForEmployee(employee, tasks) {
  if (!employee || !Array.isArray(tasks)) return [];
  const belongsToEmployee = (task) =>
    (employee.id && task.assignedEmployeeId === employee.id) ||
    (employee.userId && task.employeeId === employee.userId) ||
    (!task.assignedEmployeeId && !task.employeeId && task.assignedEmployee === employee.fullName);
  if (employee.role === 'Super Admin' || employee.role === 'Admin') {
    return tasks.filter((task) => belongsToEmployee(task) || task.teamLeadUserId === employee.userId || task.teamLeadId === employee.id || task.department === employee.department);
  }
  if (employee.role === 'Team Lead') return tasks.filter((task) => task.teamLeadUserId === employee.userId || task.teamLeadId === employee.id || belongsToEmployee(task));
  return tasks.filter(belongsToEmployee);
}

export function computeEmployeePerformance(employee, tasks, period = null) {
  const employeeTasks = getTasksForEmployee(employee, tasks);
  const today = new Date();
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  let start = null;
  let graphTitle = '';
  let series = [];
  let dateRangeLabel = 'All Recorded Tasks';
  if (period === 'week') {
    start = new Date(end); start.setDate(start.getDate() - 6);
    graphTitle = 'Daily Task Performance';
    dateRangeLabel = formatRange(start, end);
    series = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(start); date.setDate(date.getDate() + index);
      const key = dayKey(date);
      const dayTasks = employeeTasks.filter((task) => (task.dueDate || task.startDate || '').slice(0, 10) === key);
      return { label: new Intl.DateTimeFormat('en', { weekday: 'short' }).format(date), assigned: dayTasks.length, completed: dayTasks.filter((task) => task.status === 'Completed').length };
    });
  } else if (period === 'month') {
    start = new Date(end.getFullYear(), end.getMonth(), 1);
    graphTitle = 'Weekly Task Performance';
    dateRangeLabel = formatRange(start, end);
    const lastDay = end.getDate();
    series = [];
    for (let first = 1; first <= lastDay; first += 7) {
      const last = Math.min(lastDay, first + 6);
      const from = dayKey(new Date(end.getFullYear(), end.getMonth(), first));
      const to = dayKey(new Date(end.getFullYear(), end.getMonth(), last));
      const rows = employeeTasks.filter((task) => { const date = (task.dueDate || task.startDate || '').slice(0, 10); return date >= from && date <= to; });
      series.push({ label: `Days ${first}–${last}`, assigned: rows.length, completed: rows.filter((task) => task.status === 'Completed').length });
    }
  } else if (period === 'year') {
    start = new Date(end.getFullYear(), 0, 1);
    graphTitle = 'Monthly Task Performance';
    dateRangeLabel = formatRange(start, end);
    series = Array.from({ length: 12 }, (_, index) => {
      const monthStart = new Date(end.getFullYear(), index, 1);
      const from = dayKey(monthStart);
      const to = dayKey(new Date(end.getFullYear(), index + 1, 0));
      const rows = employeeTasks.filter((task) => { const date = (task.dueDate || task.startDate || '').slice(0, 10); return date >= from && date <= to; });
      return { label: new Intl.DateTimeFormat('en', { month: 'short' }).format(monthStart), assigned: rows.length, completed: rows.filter((task) => task.status === 'Completed').length };
    });
  }
  const filteredTasks = start ? employeeTasks.filter((task) => { const date = (task.dueDate || task.startDate || '').slice(0, 10); return date >= dayKey(start) && date <= dayKey(end); }) : employeeTasks;
  const totalAssigned = filteredTasks.length;
  const completed = filteredTasks.filter((task) => task.status === 'Completed').length;
  const pending = totalAssigned - completed;
  const overdue = filteredTasks.filter((task) => isTaskOverdue(task)).length;
  return { metrics: { totalAssigned, completed, pending, overdue, completionRate: totalAssigned ? Math.round(completed / totalAssigned * 100) : 0 }, dateRangeLabel, graphTitle, series };
}
import { useMemo, useState } from 'react';
import KpiCard from '../components/dashboard/KpiCard';
import ProgressBar from '../components/dashboard/ProgressBar';
import StatusBadge from '../components/dashboard/StatusBadge';
import EmployeeAvatar from '../components/employees/EmployeeAvatar';
import EmployeeProfileDrawer from '../components/employees/EmployeeProfileDrawer';
import {
  IconAttendance,
  IconCheckCircle,
  IconClose,
  IconGrowthAnalytics,
  IconReviews,
  IconTasks,
  IconUpload,
} from '../components/icons/NavIcons';
import { computeDailyAttendanceSummary, resolveAttendanceRecord } from '../data/attendanceData';
import { getEmployeeMonthAttendance } from '../data/employeeManagementData';
import {
  computeEmployeePerformance,
  getTasksForEmployee,
} from '../data/employeePerformanceHelper';
import {
  getAuthorizedTeamReviews,
} from '../data/reviewsReportsData';
import { isTaskOverdue } from '../data/taskManagementData';
import { resolveTeamLeadScope } from '../data/teamManagementData';
import { exportTeamAnalyticsReport } from '../services/performanceService';
import { getTodayDateStr } from '../utils/dateTime';

const PERIOD_OPTIONS = [
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'year', label: 'Year' },
];

const GRAPH_VIEWS = [
  { id: 'task-trends', label: 'Task Trends' },
  { id: 'workload', label: 'Workload & Completion' },
  { id: 'attendance-reports', label: 'Attendance & Daily Reports' },
];

function buildTeamTaskTrendSeries(tasks, periodId, today = getTodayDateStr()) {
  const assignedDate = (task) => String(task.createdAt || task.startDate || '').slice(0, 10);
  const completedDate = (task) => String(task.updatedAt || task.dueDate || '').slice(0, 10);
  const countRange = (start, end) => ({
    assigned: tasks.filter((task) => assignedDate(task) >= start && assignedDate(task) <= end).length,
    completed: tasks.filter((task) => task.status === 'Completed' && completedDate(task) >= start && completedDate(task) <= end).length,
  });
  const [year, month, day] = today.split('-').map(Number);
  if (periodId === 'week') {
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(Date.UTC(year, month - 1, day - 6 + index));
      const key = date.toISOString().slice(0, 10);
      return { label: new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'UTC' }).format(date), ...countRange(key, key) };
    });
  }
  if (periodId === 'year') {
    return Array.from({ length: 12 }, (_, index) => {
      const date = new Date(Date.UTC(year, month - 12 + index, 1));
      const start = date.toISOString().slice(0, 10);
      const end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
      return { label: new Intl.DateTimeFormat('en', { month: 'short', timeZone: 'UTC' }).format(date), ...countRange(start, end) };
    });
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const weeks = [];
  for (let startDay = 1; startDay <= lastDay; startDay += 7) {
    const endDay = Math.min(lastDay, startDay + 6);
    const start = `${year}-${String(month).padStart(2, '0')}-${String(startDay).padStart(2, '0')}`;
    const end = `${year}-${String(month).padStart(2, '0')}-${String(endDay).padStart(2, '0')}`;
    weeks.push({ label: `Days ${startDay}-${endDay}`, ...countRange(start, end) });
  }
  return weeks;
}

function getTrendHeading(period) {
  const today = new Date(`${getTodayDateStr()}T00:00:00`);
  if (period === 'week') {
    const start = new Date(today); start.setDate(start.getDate() - 6);
    return `Weekly Daily Task Trends (${new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(start)} – ${new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(today)})`;
  }
  if (period === 'year') return `Yearly Monthly Task Trends (${today.getFullYear()})`;
  return `Monthly Weekly Task Trends (${new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(today)})`;
}
/**
 * Portal 03 — Team Lead Team Analytics Module (Task 3.11).
 * Derives all metrics from shared tasks, employee records, attendance, daily reports,
 * and authorized client growth data. Graphs expand on demand when a period is selected.
 */
export default function TeamAnalyticsPage({
  user,
  teams = [],
  employees = [],
  tasks = [],
  clients = [],
  attendanceRecords = {},
  submittedReportsByKey = {},
  clientMetrics = [],
  authToken = '',
  onOpenTeamTask,
  onAssignTaskToEmployee,
  onLogActivity,
}) {
  const [selectedPeriod, setSelectedPeriod] = useState(null); // null by default (graphs hidden initially)
  const [activeGraphView, setActiveGraphView] = useState('task-trends');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState(null);
  const [exportNotice, setExportNotice] = useState(null);
  const [exportingFormat, setExportingFormat] = useState('');

  const scope = useMemo(() => {
    const projectMap = new Map();
    tasks.forEach((task) => {
      if (task.projectId && task.projectName && !projectMap.has(task.projectId)) {
        projectMap.set(task.projectId, {
          id: task.projectId,
          name: task.projectName,
          clientId: task.clientId || null,
        });
      }
    });
    return resolveTeamLeadScope({
      user,
      teams,
      employees,
      tasks,
      clients,
      projects: [...projectMap.values()],
    });
  }, [user, teams, employees, tasks, clients]);

  // Team task summary
  const taskMetrics = useMemo(() => {
    const total = scope.scopedTasks.length;
    const completed = scope.scopedTasks.filter((t) => t.status === 'Completed').length;
    const pending = scope.scopedTasks.filter((t) => t.status !== 'Completed').length;
    const overdue = scope.scopedTasks.filter((t) => isTaskOverdue(t)).length;
    const completionRate = total > 0 ? Math.round((completed / total) * 100) : null;
    return { total, completed, pending, overdue, completionRate };
  }, [scope.scopedTasks]);

  // Team attendance & daily report rates
  const attendanceMetrics = useMemo(
    () =>
      computeDailyAttendanceSummary(
        scope.teamEmployees,
        attendanceRecords,
        getTodayDateStr(),
      ),
    [scope.teamEmployees, attendanceRecords],
  );

  const teamDailyReports = useMemo(() => {
    const memberIds = new Set(scope.teamEmployees.map((employee) => employee.id));
    const today = getTodayDateStr();
    return Object.values(submittedReportsByKey).filter((report) => memberIds.has(report.employeeId) && report.reportDate === today);
  }, [scope.teamEmployees, submittedReportsByKey]);

  const reportRate = useMemo(() => {
    const total = computeDailyAttendanceSummary(scope.teamEmployees, attendanceRecords, getTodayDateStr()).workingCount;
    const submitted = teamDailyReports.filter((r) => r.reportStatus === 'Submitted').length;
    return {
      total,
      submitted,
      pct: total > 0 ? Math.round((submitted / total) * 100) : null,
    };
  }, [teamDailyReports, scope.teamEmployees, attendanceRecords]);

  const pendingReviewsCount = useMemo(
    () =>
      getAuthorizedTeamReviews(tasks, {
        leadName: scope.leadName,
        authorizedTeamIds: scope.authorizedTeamIds,
        teamEmployeeNames: scope.teamEmployeeNames,
        employees,
      }).filter(
        (r) =>
          r.reviewStatus === 'Submitted' ||
          r.reviewStatus === 'Pending Internal Review',
      ).length,
    [tasks, scope, employees],
  );

  // Per-employee performance rows (factual, zero arbitrary scores)
  const employeeRows = useMemo(() => {
    return scope.teamEmployees.map((emp) => {
      const empTasks = getTasksForEmployee(emp, scope.scopedTasks);
      const perf = computeEmployeePerformance(
        emp,
        scope.scopedTasks,
        selectedPeriod || 'month',
      );
      const currentDate = new Date(`${getTodayDateStr()}T00:00:00`);
      const monthAtt = getEmployeeMonthAttendance(emp, currentDate.getFullYear(), currentDate.getMonth());
      const todayAtt = resolveAttendanceRecord(
        emp,
        getTodayDateStr(),
        attendanceRecords,
      );
      const totalLogged =
        (monthAtt.present || 0) +
        (monthAtt.wfh || 0) +
        (monthAtt.halfDay || 0) +
        (monthAtt.leave || 0) +
        (monthAtt.absent || 0);
      const attPct =
        totalLogged > 0
          ? Math.round(
              (((monthAtt.present || 0) +
                (monthAtt.wfh || 0) +
                (monthAtt.halfDay || 0) * 0.5) /
                totalLogged) *
                100,
            )
          : null;
      const reportRec = teamDailyReports.find((r) => r.employeeId === emp.id);

      return {
        employee: emp,
        assigned: empTasks.length,
        completed: perf.completed,
        pending: perf.pending,
        overdue: perf.overdue,
        completionRate: empTasks.length > 0 ? perf.completionRate : null,
        todayAttendance: todayAtt.status,
        attendancePct: attPct,
        reportStatus: reportRec?.reportStatus || 'Pending',
      };
    });
  }, [scope.teamEmployees, scope.scopedTasks, selectedPeriod, attendanceRecords, teamDailyReports]);

  const trendSeries = useMemo(
    () =>
      selectedPeriod
        ? buildTeamTaskTrendSeries(scope.scopedTasks, selectedPeriod)
        : [],
    [scope.scopedTasks, selectedPeriod],
  );

  const authorizedClientGrowth = useMemo(() => {
    return clientMetrics.filter((m) =>
      scope.authorizedClientIds.has(m.clientId),
    );
  }, [clientMetrics, scope.authorizedClientIds]);

  const selectedEmployee = useMemo(
    () => scope.teamEmployees.find((e) => e.id === selectedEmployeeId) || null,
    [scope.teamEmployees, selectedEmployeeId],
  );

  const handleTogglePeriod = (periodId) => {
    setSelectedPeriod((prev) => (prev === periodId ? null : periodId));
  };

  const handlePrepareExport = async (format) => {
    if (!authToken) {
      setExportNotice('Sign in to download the team analytics report.');
      return;
    }
    setExportingFormat(format);
    setExportNotice(null);
    try {
      await exportTeamAnalyticsReport(authToken, format === 'Excel' ? 'xlsx' : 'pdf');
      onLogActivity?.({
        module: 'Growth Analytics', moduleRouteId: 'growth-analytics', activityType: 'Export',
        actionDescription: `Downloaded ${format} team analytics export (${scope.primaryTeam?.name || 'Team'}).`,
        relatedEntityId: scope.primaryTeam?.id, outcome: 'Success',
      });
      setExportNotice(`${format} team analytics report downloaded.`);
    } catch (error) {
      setExportNotice(error.message || 'Unable to download the team analytics report.');
    } finally {
      setExportingFormat('');
    }
  };

  return (
    <div className="flex flex-col gap-[16px] min-w-0">
      {/* Header + Report Export Controls */}
      <section
        aria-label="Team Analytics header"
        className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[22px] sm:text-[24px] font-semibold leading-tight tracking-[-0.015em] text-[#292929]">
              Team Analytics
            </h2>
            {scope.primaryTeam && (
              <span className="inline-flex items-center rounded-full bg-[#F5D66F]/85 px-2.5 py-0.5 text-[11px] font-semibold text-[#292929]">
                {scope.primaryTeam.name}
              </span>
            )}
          </div>
          <p className="mt-1 text-[12px] text-[#666662]">
            Factual task completion, attendance, daily report compliance, and authorized client growth.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handlePrepareExport('Excel')}
            disabled={Boolean(exportingFormat)}
            className="inline-flex h-[36px] items-center gap-1.5 rounded-[8px] border border-[#E4E1E0] bg-white px-3.5 text-[12px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
          >
            <IconUpload className="w-[14px] h-[14px]" />
            <span>{exportingFormat === 'Excel' ? 'Exporting…' : 'Export Excel'}</span>
          </button>
          <button
            type="button"
            onClick={() => handlePrepareExport('PDF')}
            disabled={Boolean(exportingFormat)}
            className="inline-flex h-[36px] items-center gap-1.5 rounded-[8px] bg-[#292929] px-3.5 text-[12px] font-medium text-white hover:bg-[#3A3A3A] cursor-pointer"
          >
            <IconUpload className="w-[14px] h-[14px] text-[#F5D66F]" />
            <span>{exportingFormat === 'PDF' ? 'Exporting…' : 'Export PDF'}</span>
          </button>
        </div>
      </section>

      {exportNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-[14px] border border-[#C3DEC9] bg-[#D7E8DC]/55 px-4 py-2.5 text-[12px] text-[#1F4A2E]"
        >
          <span>{exportNotice}</span>
          <button
            type="button"
            onClick={() => setExportNotice(null)}
            aria-label="Dismiss notification"
            className="hover:opacity-75 cursor-pointer"
          >
            <IconClose className="w-[15px] h-[15px]" />
          </button>
        </div>
      )}

      {/* Primary KPI Summary Cards (Always Visible) */}
      <section
        aria-label="Team Analytics summary KPIs"
        className="grid grid-cols-1 min-[360px]:grid-cols-2 xl:grid-cols-4 gap-[16px]"
      >
        <KpiCard
          title="Task Completion Rate"
          value={taskMetrics.completionRate === null ? 'N/A' : `${taskMetrics.completionRate}%`}
          subtitle={`${taskMetrics.completed} of ${taskMetrics.total} assigned · ${taskMetrics.pending} pending`}
          tone="green"
          icon={<IconCheckCircle className="w-[18px] h-[18px]" />}
        />
        <KpiCard
          title="Overdue Tasks"
          value={taskMetrics.overdue}
          subtitle={`${taskMetrics.total} total assigned tasks`}
          tone={taskMetrics.overdue > 0 ? 'orange' : 'blue'}
          icon={<IconTasks className="w-[18px] h-[18px]" />}
        />
        <KpiCard
          title="Team Attendance Rate"
          value={`${attendanceMetrics.attendanceRate}%`}
          subtitle={`${attendanceMetrics.present + attendanceMetrics.wfh + attendanceMetrics.halfDay} of ${attendanceMetrics.totalEmployees} active today`}
          tone="yellow"
          icon={<IconAttendance className="w-[18px] h-[18px]" />}
        />
        <KpiCard
          title="Daily Report Rate"
          value={reportRate.pct === null ? 'N/A' : `${reportRate.pct}%`}
          subtitle={`${reportRate.submitted}/${reportRate.total} submitted · ${pendingReviewsCount} pending reviews`}
          tone="lavender"
          icon={<IconReviews className="w-[18px] h-[18px]" />}
        />
      </section>

      {/* Period Selector & On-Demand Performance Graph */}
      <section className="rounded-[16px] border border-[#E4E1E0] bg-white p-4 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <h3 className="text-[15px] font-semibold text-[#292929]">
              Detailed Team Performance Graphs
            </h3>
            <p className="text-[12px] text-[#666662]">
              {selectedPeriod
                ? `Showing ${selectedPeriod} breakdown. Click the active period again to collapse.`
                : 'Select Week, Month, or Year to expand detailed performance comparisons.'}
            </p>
          </div>

          <div
            role="group"
            aria-label="Team analytics period selector"
            className="inline-flex items-center gap-1.5 self-start sm:self-auto"
          >
            {PERIOD_OPTIONS.map((p) => {
              const active = selectedPeriod === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleTogglePeriod(p.id)}
                  className={[
                    'h-[32px] rounded-[8px] border px-3.5 text-[12px] font-medium transition-colors cursor-pointer',
                    active
                      ? 'border-[#292929] bg-[#292929] text-[#F5D66F]'
                      : 'border-[#E4E1E0] bg-[#F8F8F6] text-[#292929] hover:border-[#292929]',
                  ].join(' ')}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>

        {selectedPeriod && (
          <div className="space-y-4 border-t border-[#E4E1E0] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {GRAPH_VIEWS.map((gv) => {
                  const active = activeGraphView === gv.id;
                  return (
                    <button
                      key={gv.id}
                      type="button"
                      onClick={() => setActiveGraphView(gv.id)}
                      className={[
                        'h-[30px] rounded-[8px] px-3 text-[11px] font-medium cursor-pointer',
                        active
                          ? 'bg-[#F5D66F] text-[#292929]'
                          : 'border border-[#E4E1E0] bg-[#F8F8F6] text-[#52524E]',
                      ].join(' ')}
                    >
                      {gv.label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setSelectedPeriod(null)}
                aria-label="Collapse analytics graph"
                className="inline-flex h-[28px] items-center gap-1 rounded-[8px] border border-[#E4E1E0] px-2.5 text-[11px] font-medium text-[#52524E] hover:text-[#292929] cursor-pointer"
              >
                <IconClose className="w-[12px] h-[12px]" />
                <span>Hide Graph</span>
              </button>
            </div>

            {activeGraphView === 'task-trends' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                  <span className="font-semibold text-[#292929]">
                    {getTrendHeading(selectedPeriod)}
                  </span>
                  <div className="flex items-center gap-3 text-[11px] text-[#52524E]">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#CBD9E6]" />
                      Assigned
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#292929]" />
                      Completed
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2.5">
                  {trendSeries.map((pt) => {
                    const maxVal = Math.max(
                      1,
                      ...trendSeries.map((s) => Math.max(s.assigned, s.completed)),
                    );
                    const assignedH = Math.round((pt.assigned / maxVal) * 84);
                    const completedH = Math.round((pt.completed / maxVal) * 84);
                    return (
                      <div
                        key={pt.label}
                        className="rounded-[12px] border border-[#E4E1E0] bg-[#F8F8F6]/70 p-2.5 flex flex-col items-center justify-end"
                      >
                        <div className="flex h-[92px] items-end gap-1.5">
                          <div
                            style={{ height: `${Math.max(4, assignedH)}px` }}
                            title={`Assigned: ${pt.assigned}`}
                            className="w-4 rounded-t-[4px] bg-[#CBD9E6]"
                          />
                          <div
                            style={{ height: `${Math.max(4, completedH)}px` }}
                            title={`Completed: ${pt.completed}`}
                            className="w-4 rounded-t-[4px] bg-[#292929]"
                          />
                        </div>
                        <span className="mt-2 text-[11px] font-semibold text-[#292929]">
                          {pt.label}
                        </span>
                        <span className="text-[10px] text-[#666662]">
                          {pt.completed}/{pt.assigned}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {activeGraphView === 'workload' && (
              <div className="space-y-2.5">
                {employeeRows.map((row) => (
                  <div
                    key={row.employee.id}
                    className="rounded-[12px] border border-[#E4E1E0] bg-[#F8F8F6]/60 p-3 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                      <span className="font-semibold text-[#292929]">{row.employee.fullName}</span>
                      <span className="text-[11px] text-[#52524E]">
                        {row.completed} completed · {row.pending} pending · {row.overdue} overdue
                      </span>
                    </div>
                    <ProgressBar
                      value={row.completionRate ?? 0}
                      label={`${row.employee.fullName} completion`}
                    />
                  </div>
                ))}
              </div>
            )}

            {activeGraphView === 'attendance-reports' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {employeeRows.map((row) => (
                  <div
                    key={row.employee.id}
                    className="rounded-[12px] border border-[#E4E1E0] bg-[#F8F8F6]/60 p-3 flex items-center justify-between gap-3 text-[12px]"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[#292929]">
                        {row.employee.fullName}
                      </p>
                      <p className="text-[11px] text-[#666662]">
                        Monthly Attendance:{' '}
                        <strong className="text-[#292929]">
                          {row.attendancePct === null ? 'N/A' : `${row.attendancePct}%`}
                        </strong>
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <StatusBadge label={row.todayAttendance} />
                      <StatusBadge
                        label={`Report: ${row.reportStatus}`}
                        variant={row.reportStatus === 'Submitted' ? 'Approved' : 'Pending Internal Review'}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Employee Performance Table */}
      <section className="rounded-[16px] border border-[#E4E1E0] bg-white overflow-hidden">
        <div className="border-b border-[#E4E1E0] px-4 py-3 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-[15px] font-semibold text-[#292929]">
              Employee Performance Breakdown
            </h3>
            <p className="text-[11px] text-[#666662]">
              Click any team member to inspect their detailed profile, attendance calendar, and task history.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left">
            <thead>
              <tr className="border-b border-[#E4E1E0] bg-[#F8F8F6]/70">
                <th className="py-3 px-4 text-[11px] font-medium text-[#6E6E6B]">Employee</th>
                <th className="py-3 px-3 text-[11px] font-medium text-[#6E6E6B]">Assigned</th>
                <th className="py-3 px-3 text-[11px] font-medium text-[#6E6E6B]">Completed</th>
                <th className="py-3 px-3 text-[11px] font-medium text-[#6E6E6B]">Pending</th>
                <th className="py-3 px-3 text-[11px] font-medium text-[#6E6E6B]">Overdue</th>
                <th className="py-3 px-3 text-[11px] font-medium text-[#6E6E6B]">Completion %</th>
                <th className="py-3 px-4 text-[11px] font-medium text-[#6E6E6B]">Attendance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E1E0]/75 text-[12px]">
              {employeeRows.map((row) => (
                <tr key={row.employee.id} className="hover:bg-[#F8F8F6]/75 transition-colors">
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => setSelectedEmployeeId(row.employee.id)}
                      className="flex items-center gap-2.5 text-left hover:underline cursor-pointer"
                    >
                      <EmployeeAvatar
                        name={row.employee.fullName}
                        initials={row.employee.initials}
                        avatarUrl={row.employee.avatarUrl}
                        size="sm"
                      />
                      <div>
                        <p className="font-semibold text-[#292929]">{row.employee.fullName}</p>
                        <p className="text-[11px] text-[#666662]">{row.employee.designation}</p>
                      </div>
                    </button>
                  </td>
                  <td className="py-3 px-3 font-semibold text-[#292929]">{row.assigned}</td>
                  <td className="py-3 px-3 font-semibold text-[#1F4A2E]">{row.completed}</td>
                  <td className="py-3 px-3 text-[#292929]">{row.pending}</td>
                  <td className="py-3 px-3">
                    <span className={row.overdue > 0 ? 'font-semibold text-[#8E2A2A]' : 'text-[#52524E]'}>
                      {row.overdue}
                    </span>
                  </td>
                  <td className="py-3 px-3 font-semibold text-[#292929]">
                    {row.completionRate === null ? 'Unavailable' : `${row.completionRate}%`}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <div className="flex items-center gap-2">
                      <StatusBadge label={row.todayAttendance} />
                      <span className="text-[11px] text-[#666662]">
                        {row.attendancePct === null ? 'N/A' : `${row.attendancePct}% mo`}
                      </span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Authorized Client Growth Metrics */}
      {authorizedClientGrowth.length > 0 && (
        <section className="rounded-[16px] border border-[#E4E1E0] bg-white p-4 space-y-3">
          <div className="flex items-center gap-2">
            <IconGrowthAnalytics className="w-[16px] h-[16px] text-[#292929]" />
            <h3 className="text-[15px] font-semibold text-[#292929]">
              Authorized Client Growth Summary
            </h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {authorizedClientGrowth.map((item) => (
              <div
                key={item.id}
                className="rounded-[12px] border border-[#E4E1E0] bg-[#F8F8F6] p-3.5 space-y-2 text-[12px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#292929]">{item.clientName || item.clientId}</span>
                  <StatusBadge label={item.metricName} variant="Approved" />
                </div>
                <p className="text-[#52524E]">
                  Baseline: <strong className="text-[#292929]">{item.baselineValue} {item.unit}</strong> →{' '}
                  Current: <strong className="text-[#1F4A2E]">{item.currentValue} {item.unit}</strong>
                </p>
                {item.dataSource && (
                  <p className="text-[11px] text-[#666662]">Source: {item.dataSource}</p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Reused Employee Profile Drawer */}
      <EmployeeProfileDrawer
        employee={selectedEmployee}
        mode="team_lead"
        allEmployees={scope.teamEmployees}
        sharedTasks={scope.scopedTasks}
        attendanceRecords={attendanceRecords}
        onClose={() => setSelectedEmployeeId(null)}
        onOpenTeamTask={onOpenTeamTask}
        onAssignTaskToEmployee={onAssignTaskToEmployee}
      />
    </div>
  );
}

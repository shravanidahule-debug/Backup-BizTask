import { useMemo, useState } from 'react';
import AttendanceDistributionCard from '../components/dashboard/AttendanceDistributionCard';
import DashboardPanel from '../components/dashboard/DashboardPanel';
import KpiCard from '../components/dashboard/KpiCard';
import ProgressBar from '../components/dashboard/ProgressBar';
import StatusBadge from '../components/dashboard/StatusBadge';
import TopPerformersPodiumPanel from '../components/dashboard/TopPerformersPodiumPanel';
import {
  IconArrowRight,
  IconClients,
  IconEmployees,
  IconFolder,
  IconMeetings,
  IconPlus,
  IconReviews,
  IconTasks,
} from '../components/icons/NavIcons';
import { isPendingWorkRequest } from '../utils/workRequestUtils';
import {
  ATTENDANCE_REFERENCE_TODAY,
  computeDailyAttendanceSummary,
} from '../data/attendanceData';
import {
  formatMeetingDateShort,
  formatTime12h,
  getDashboardUpcomingMeetings,
  MEETING_TYPE_META,
} from '../data/meetingsData';
import {
  calculateAttendanceSummary,
  DATE_RANGE_OPTIONS,
  TODAY_ATTENDANCE_RECORDS,
} from '../data/superAdminDashboardData';

const REVIEW_STAGES = new Set([
  'Submitted',
  'Internal Review',
  'Changes Requested',
  'Client Review',
]);

function formatShortDate(dateStr) {
  if (!dateStr) return '—';
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

function getDaysDiff(fromDateStr, toDateStr) {
  const [fy, fm, fd] = fromDateStr.split('-').map(Number);
  const [ty, tm, td] = toDateStr.split('-').map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return 999;
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((toUtc - fromUtc) / 86400000);
}

function getTimeGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function getFormattedTodayDate() {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());
}

export default function SuperAdminDashboard({
  user,
  authToken = '',
  serverToday = null,
  meetings = [],
  employees = [],
  teams = [],
  tasks = [],
  clients = [],
  onboardingRequests = [],
  workRequests = [],
  activityLogs = [],
  attendanceRecords = {},
  searchQuery,
  onClearSearch,
  onNavigate,
}) {
  const [dateRange, setDateRange] = useState('30d');
  const effectiveToday = serverToday || ATTENDANCE_REFERENCE_TODAY;

  const firstName = user?.name?.split(' ')[0] || 'Admin';
  const greeting = getTimeGreeting();
  const formattedDate = getFormattedTodayDate();

  const syncedAttendance = useMemo(() => {
    const derived = computeDailyAttendanceSummary(
      employees,
      attendanceRecords,
      effectiveToday,
    );
    return {
      records: derived.dashboardDistribution,
      summary: {
        totalEmployees: derived.totalEmployees,
        workingCount: derived.workingCount,
        attendancePercentage: derived.attendancePercentage,
      },
    };
  }, [employees, attendanceRecords, effectiveToday]);

  // Unified live projects derived from shared tasks and clients
  const liveProjects = useMemo(() => {
    const clientNameMap = new Map(clients.map((c) => [c.id, c.companyName]));
    const projectMap = new Map();
    tasks.forEach((t) => {
      if (!t.projectId || !t.projectName) return;
      if (!projectMap.has(t.projectId)) {
        projectMap.set(t.projectId, {
          id: t.projectId,
          name: t.projectName,
          client: t.clientId ? clientNameMap.get(t.clientId) || t.clientName || 'Client Initiative' : 'BizLeap Internal',
          team: t.department || 'General',
          total: 0,
          completed: 0,
          deadline: t.dueDate || '',
        });
      }
      const entry = projectMap.get(t.projectId);
      entry.total += 1;
      if (t.status === 'Completed') entry.completed += 1;
      if (t.dueDate && (!entry.deadline || t.dueDate > entry.deadline)) {
        entry.deadline = t.dueDate;
      }
    });

    return [...projectMap.values()]
      .filter((p) => p.completed < p.total || p.total === 0)
      .map((p) => {
        const progress = p.total > 0 ? Math.round((p.completed / p.total) * 100) : 0;
        const daysLeft = p.deadline ? getDaysDiff(effectiveToday, p.deadline) : 999;
        return {
          id: p.id,
          name: p.name,
          client: p.client,
          team: p.team,
          progress,
          deadline: p.deadline,
          deadlineLabel: p.deadline ? formatShortDate(p.deadline) : '—',
          daysLeft,
          approachingDeadline: daysLeft >= 0 && daysLeft <= 7,
        };
      });
  }, [clients, tasks, effectiveToday]);

  // Filter shared tasks by selected dashboard window (`7d` = due within 7 days, `30d` = all recent, `90d` = all)
  const rangedTasks = useMemo(() => {
    if (dateRange === '7d') {
      return tasks.filter((t) => Math.abs(getDaysDiff(effectiveToday, t.dueDate)) <= 7);
    }
    return tasks;
  }, [tasks, dateRange, effectiveToday]);

  // Shared KPI values computed directly from single-source-of-truth records
  const kpiMetrics = useMemo(() => {
    const activeTeamsCount = teams.filter((t) => t.status === 'Active').length;
    const activeEmpCount = employees.filter((e) => e.status === 'Active').length;
    const nearDeadlineProjects = liveProjects.filter((p) => p.approachingDeadline).length;

    const pendingTasksList = rangedTasks.filter((t) => t.status !== 'Completed');
    const highPriorityCount = pendingTasksList.filter((t) => t.priority === 'High').length;
    const reviewCount = pendingTasksList.filter((t) => REVIEW_STAGES.has(t.status)).length;

    const activeClientsCount = clients.filter((c) => c.status === 'Active').length;
    const pendingOnboardingCount = onboardingRequests.filter(
      (r) => r.approvalStatus === 'Pending',
    ).length;
    const pendingWorkRequestsCount = workRequests.filter((r) => isPendingWorkRequest(r)).length;

    return {
      totalEmployees: {
        value: employees.length,
        note: `${syncedAttendance.summary.workingCount} working today · ${activeEmpCount} active · ${activeTeamsCount} teams`,
      },
      activeProjects: {
        value: liveProjects.length,
        note:
          nearDeadlineProjects > 0
            ? `${nearDeadlineProjects} deadlines within 7 days`
            : 'All active initiatives on schedule',
      },
      pendingTasks: {
        value: pendingTasksList.length,
        note: `${highPriorityCount} high priority · ${reviewCount} in review`,
      },
      totalClients: {
        value: clients.length,
        note: `${activeClientsCount} active · ${pendingOnboardingCount} awaiting approval`,
      },
      pendingWorkRequests: {
        value: pendingWorkRequestsCount,
        note:
          pendingWorkRequestsCount > 0
            ? 'Client requests awaiting approval'
            : 'All client work requests reviewed',
      },
    };
  }, [
    employees,
    teams,
    liveProjects,
    rangedTasks,
    clients,
    onboardingRequests,
    workRequests,
    syncedAttendance.summary.workingCount,
  ]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredProjects = useMemo(() => {
    if (!normalizedQuery) return liveProjects.slice(0, 4);
    return liveProjects.filter(
      (p) =>
        p.name.toLowerCase().includes(normalizedQuery) ||
        p.team.toLowerCase().includes(normalizedQuery) ||
        p.client.toLowerCase().includes(normalizedQuery),
    );
  }, [liveProjects, normalizedQuery]);

  const filteredTasks = useMemo(() => {
    const base = [...rangedTasks]
      .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''))
      .slice(0, 6);

    if (!normalizedQuery) return base;
    return rangedTasks.filter(
      (t) =>
        t.title.toLowerCase().includes(normalizedQuery) ||
        t.department.toLowerCase().includes(normalizedQuery) ||
        t.status.toLowerCase().includes(normalizedQuery) ||
        (t.clientName || '').toLowerCase().includes(normalizedQuery),
    );
  }, [rangedTasks, normalizedQuery]);

  const recentActivityFeed = useMemo(() => {
    return activityLogs.slice(0, 5);
  }, [activityLogs]);

  const upcomingMeetings = useMemo(
    () => getDashboardUpcomingMeetings(meetings),
    [meetings],
  );

  const filteredMeetings = useMemo(() => {
    if (!normalizedQuery) return upcomingMeetings;
    return upcomingMeetings.filter(
      (m) =>
        m.title.toLowerCase().includes(normalizedQuery) ||
        m.type.toLowerCase().includes(normalizedQuery) ||
        (m.teamName || '').toLowerCase().includes(normalizedQuery) ||
        (m.clientName || '').toLowerCase().includes(normalizedQuery),
    );
  }, [upcomingMeetings, normalizedQuery]);

  return (
    <div className="flex flex-col gap-[16px]">
      {/* 1. Dashboard Greeting & Actions */}
      <section
        aria-label="Dashboard greeting and primary actions"
        className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0">
          <h2 className="text-[22px] sm:text-[24px] font-semibold leading-tight tracking-[-0.015em] text-[#292929]">
            {greeting}, {firstName}
          </h2>
          <p className="mt-1 text-[12px] font-normal text-[#666662]">
            {formattedDate} · BizLeap Operations Overview
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="relative">
            <label htmlFor="dashboard-date-range" className="sr-only">
              Dashboard date range
            </label>
            <select
              id="dashboard-date-range"
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value)}
              className="h-[38px] rounded-[24px] border border-[#E4E1E0] bg-white px-4 pr-8 text-[12px] font-medium text-[#292929] focus:border-[#292929] focus:outline-none cursor-pointer"
            >
              {DATE_RANGE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('tasks', { openCreate: true })}
            className="inline-flex h-[38px] items-center gap-2 rounded-[8px] bg-[#292929] px-4 text-[12px] font-medium text-white hover:bg-[#3A3A3A] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#292929] cursor-pointer"
          >
            <IconPlus className="w-[15px] h-[15px] text-[#F5D66F]" />
            <span>Create Task</span>
          </button>
        </div>
      </section>

      {normalizedQuery !== '' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#E4E1E0] bg-white px-4 py-2.5">
          <p className="text-[12px] text-[#52524E]">
            Filtering dashboard cards by{' '}
            <span className="font-semibold text-[#292929]">
              &ldquo;{searchQuery.trim()}&rdquo;
            </span>
          </p>
          <button
            type="button"
            onClick={onClearSearch}
            className="text-[12px] font-medium text-[#292929] underline underline-offset-2 cursor-pointer"
          >
            Reset filter
          </button>
        </div>
      )}

      {/* 2. KPI Overview Cards */}
      <section
        aria-label="Key performance indicators"
        className="grid grid-cols-1 min-[360px]:grid-cols-2 xl:grid-cols-5 gap-[16px]"
      >
        <KpiCard
          title="Total Employees"
          value={kpiMetrics.totalEmployees.value}
          subtitle={kpiMetrics.totalEmployees.note}
          tone="blue"
          icon={<IconEmployees className="w-[18px] h-[18px]" />}
          onClick={() => onNavigate('employees')}
        />
        <KpiCard
          title="Active Projects"
          value={kpiMetrics.activeProjects.value}
          subtitle={kpiMetrics.activeProjects.note}
          tone="lavender"
          icon={<IconFolder className="w-[18px] h-[18px]" />}
          onClick={() => onNavigate('teams')}
        />
        <KpiCard
          title="Pending Tasks"
          value={kpiMetrics.pendingTasks.value}
          subtitle={kpiMetrics.pendingTasks.note}
          tone="yellow"
          icon={<IconTasks className="w-[18px] h-[18px]" />}
          onClick={() => onNavigate('tasks')}
        />
        <KpiCard
          title="Total Clients"
          value={kpiMetrics.totalClients.value}
          subtitle={kpiMetrics.totalClients.note}
          tone="beige"
          icon={<IconClients className="w-[18px] h-[18px]" />}
          onClick={() => onNavigate('clients')}
        />
        <KpiCard
          title="Pending Work Requests"
          value={kpiMetrics.pendingWorkRequests.value}
          subtitle={kpiMetrics.pendingWorkRequests.note}
          tone="yellow"
          icon={<IconReviews className="w-[18px] h-[18px]" />}
          onClick={() => onNavigate('clients')}
        />
      </section>

      {/* 3 & 4. Top Performers Leaderboard + Today's Attendance */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-[16px]">
        <div className="lg:col-span-7 xl:col-span-8 min-w-0">
          <TopPerformersPodiumPanel authToken={authToken} />
        </div>

        <div className="lg:col-span-5 xl:col-span-4 min-w-0">
          <AttendanceDistributionCard
            records={syncedAttendance.records}
            summary={syncedAttendance.summary}
            onNavigateAttendance={() => onNavigate('attendance')}
          />
        </div>
      </div>

      {/* 5 & 6. Project Overview + Upcoming Meetings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-[16px]">
        <div className="lg:col-span-7 xl:col-span-8 min-w-0">
          <DashboardPanel
            title="Project Overview"
            subtitle="Active client and internal initiatives"
            action={
              <button
                type="button"
                onClick={() => onNavigate('teams')}
                className="inline-flex h-[32px] items-center gap-1.5 rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] font-medium text-[#292929] hover:border-[#292929] transition-colors duration-150 cursor-pointer"
              >
                <span>Teams</span>
                <IconArrowRight className="w-[13px] h-[13px]" />
              </button>
            }
          >
            {filteredProjects.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-[12px]">
                {filteredProjects.map((project) => (
                  <article
                    key={project.id}
                    className={[
                      'flex flex-col justify-between rounded-[14px] border p-4 transition-colors duration-150',
                      project.approachingDeadline
                        ? 'border-[#E7C658] bg-[#F5D66F]/15'
                        : 'border-[#E4E1E0] bg-[#F8F8F6]/70',
                    ].join(' ')}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="truncate text-[14px] font-semibold text-[#292929]">
                            {project.name}
                          </h3>
                          <p className="mt-0.5 text-[12px] text-[#666662]">
                            {project.client} · {project.team}
                          </p>
                        </div>
                        <StatusBadge
                          label={
                            project.approachingDeadline
                              ? `Due in ${project.daysLeft}d`
                              : 'On Track'
                          }
                          variant={project.approachingDeadline ? 'Due Soon' : 'On Track'}
                        />
                      </div>
                    </div>

                    <div className="mt-3.5">
                      <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium">
                        <span className="text-[#666662]">
                          Deadline: <strong className="text-[#292929]">{project.deadlineLabel}</strong>
                        </span>
                        <span className="text-[#292929] font-semibold">
                          {project.progress}%
                        </span>
                      </div>
                      <ProgressBar
                        value={project.progress}
                        tone={project.approachingDeadline ? 'warning' : 'default'}
                        label={`${project.name} progress`}
                      />
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <p className="py-6 text-center text-[12px] text-[#666662]">
                No projects match your current filter.
              </p>
            )}
          </DashboardPanel>
        </div>

        <div className="lg:col-span-5 xl:col-span-4 min-w-0">
          <DashboardPanel
            title="Upcoming Meetings"
            subtitle="Scheduled team & client sessions"
            action={
              <button
                type="button"
                onClick={() => onNavigate('meetings')}
                className="inline-flex h-[32px] items-center gap-1.5 rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] font-medium text-[#292929] hover:border-[#292929] transition-colors duration-150 cursor-pointer"
              >
                <span>Meetings</span>
                <IconArrowRight className="w-[13px] h-[13px]" />
              </button>
            }
          >
            {filteredMeetings.length > 0 ? (
              <ul className="space-y-2.5">
                {filteredMeetings.map((meeting) => {
                  const typeMeta = MEETING_TYPE_META[meeting.type] || MEETING_TYPE_META.Internal;
                  return (
                    <li key={meeting.id}>
                      <button
                        type="button"
                        onClick={() => onNavigate('meetings', { openMeetingId: meeting.id })}
                        className="flex w-full items-start justify-between gap-3 rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6]/70 p-3 text-left hover:border-[#292929] hover:bg-[#F8F8F6] transition-colors duration-150 cursor-pointer"
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-white border border-[#E4E1E0] text-[#292929]">
                            <IconMeetings className="w-[15px] h-[15px]" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-semibold text-[#292929]">
                              {meeting.title}
                            </p>
                            <p className="mt-0.5 text-[11px] font-medium text-[#666662]">
                              {formatMeetingDateShort(meeting.date)} · {formatTime12h(meeting.startTime)}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${typeMeta.pillClass}`}
                        >
                          <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${typeMeta.dotClass}`} />
                          {meeting.type}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="py-6 text-center text-[12px] text-[#666662]">
                No upcoming meetings match your current filter.
              </p>
            )}
          </DashboardPanel>
        </div>
      </div>

      {/* 7 & 8. Recent Tasks + Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-[16px]">
        <div className="lg:col-span-7 xl:col-span-8 min-w-0">
          <DashboardPanel
            title="Recent Tasks"
            subtitle="Latest assignments across departments"
            action={
              <button
                type="button"
                onClick={() => onNavigate('tasks')}
                className="inline-flex h-[32px] items-center gap-1.5 rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] font-medium text-[#292929] hover:border-[#292929] transition-colors duration-150 cursor-pointer"
              >
                <span>View All</span>
                <IconArrowRight className="w-[13px] h-[13px]" />
              </button>
            }
          >
            {filteredTasks.length > 0 ? (
              <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
                <table className="w-full min-w-[580px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-[#E4E1E0]">
                      <th className="py-2.5 pr-3 text-[11px] font-medium text-[#6E6E6B]">
                        Task
                      </th>
                      <th className="py-2.5 px-3 text-[11px] font-medium text-[#6E6E6B]">
                        Assigned Team
                      </th>
                      <th className="py-2.5 px-3 text-[11px] font-medium text-[#6E6E6B]">
                        Priority
                      </th>
                      <th className="py-2.5 px-3 text-[11px] font-medium text-[#6E6E6B]">
                        Deadline
                      </th>
                      <th className="py-2.5 pl-3 text-right text-[11px] font-medium text-[#6E6E6B]">
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E1E0]/75">
                    {filteredTasks.map((task) => (
                      <tr
                        key={task.id}
                        onClick={() => onNavigate('tasks', { openTaskId: task.id })}
                        className="h-[50px] hover:bg-[#F8F8F6] transition-colors duration-150 cursor-pointer"
                      >
                        <td className="py-2 pr-3 text-[12px] font-medium text-[#292929] max-w-[230px]">
                          <span className="line-clamp-1">{task.title}</span>
                        </td>
                        <td className="py-2 px-3 text-[12px] text-[#52524E] whitespace-nowrap">
                          {task.department}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <StatusBadge label={task.priority} />
                        </td>
                        <td className="py-2 px-3 text-[12px] text-[#52524E] whitespace-nowrap">
                          {formatShortDate(task.dueDate)}
                        </td>
                        <td className="py-2 pl-3 text-right whitespace-nowrap">
                          <StatusBadge label={task.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="py-6 text-center text-[12px] text-[#666662]">
                No recent tasks match your current filter.
              </p>
            )}
          </DashboardPanel>
        </div>

        <div className="lg:col-span-5 xl:col-span-4 min-w-0">
          <DashboardPanel
            title="Recent Activity"
            subtitle="Task updates, submissions & approvals"
            action={
              <button
                type="button"
                onClick={() => onNavigate('activity-logs')}
                className="inline-flex h-[32px] items-center gap-1.5 rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] font-medium text-[#292929] hover:border-[#292929] transition-colors duration-150 cursor-pointer"
              >
                <span>Logs</span>
                <IconArrowRight className="w-[13px] h-[13px]" />
              </button>
            }
          >
            <ol className="space-y-3">
              {recentActivityFeed.map((entry, idx) => (
                <li key={entry.id} className="relative flex items-start gap-3">
                  {idx !== recentActivityFeed.length - 1 && (
                    <span
                      aria-hidden="true"
                      className="absolute left-[7px] top-5 bottom-[-12px] w-[1px] bg-[#E4E1E0]"
                    />
                  )}
                  <span
                    aria-hidden="true"
                    className={[
                      'mt-1 h-[15px] w-[15px] shrink-0 rounded-full border-2 border-white ring-1 ring-[#E4E1E0]',
                      idx === 0 ? 'bg-[#F5D66F]' : 'bg-[#292929]',
                    ].join(' ')}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] leading-snug text-[#292929]">
                      <span className="font-semibold">{entry.userName}</span>{' '}
                      <span className="text-[#52524E]">{entry.actionDescription}</span>
                    </p>
                    <div className="mt-1 flex items-center gap-2">
                      <span className="rounded-full bg-[#F8F8F6] border border-[#E4E1E0] px-2 py-0.5 text-[10px] font-medium text-[#52524E]">
                        {entry.module}
                      </span>
                      <span className="text-[10px] font-normal text-[#8A8A85]">
                        {entry.timeLabel}
                      </span>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </DashboardPanel>
        </div>
      </div>
    </div>
  );
}

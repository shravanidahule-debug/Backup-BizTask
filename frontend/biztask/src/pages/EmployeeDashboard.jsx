import { useEffect, useMemo, useState } from 'react';
import {
  filterWorkRequestsForEmployee,
  isPendingWorkRequest,
} from '../utils/workRequestUtils';
import EmployeeCheckInModal from '../components/attendance/EmployeeCheckInModal';
import DashboardPanel from '../components/dashboard/DashboardPanel';
import TopPerformersPodiumPanel from '../components/dashboard/TopPerformersPodiumPanel';
import KpiCard from '../components/dashboard/KpiCard';
import ProgressBar from '../components/dashboard/ProgressBar';
import StatusBadge from '../components/dashboard/StatusBadge';
import {
  IconArrowRight,
  IconAttendance,
  IconCheckCircle,
  IconMeetings,
  IconReviews,
  IconTasks,
} from '../components/icons/NavIcons';
import {
  checkInAttendance,
  checkOutAttendance,
} from '../services/attendanceService';
import { fetchLeaderboard } from '../services/performanceService';
import {
  formatTime12hSimple,
  resolveAttendanceRecord,
} from '../data/attendanceData';
import { getTodayDateStr } from '../utils/dateTime';
import {
  formatMeetingDateShort,
  formatTime12h,
  getDashboardUpcomingMeetings,
  MEETING_TYPE_META,
} from '../data/meetingsData';
import {
  getDefaultTaskProgress,
  getPersonalTasksForUser,
  isTaskOverdue,
  MOCK_REFERENCE_TODAY,
} from '../data/taskManagementData';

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

/**
 * Portal 04 — Employee Dashboard (Phase 4.1).
 * Strictly scoped to the authenticated employee's personal tasks, revision requests,
 * today's attendance, daily report status, deadlines, and meetings.
 */
export default function EmployeeDashboard({
  user,
  authToken = '',
  serverToday = null,
  employees = [],
  tasks = [],
  workRequests = [],
  meetings = [],
  attendanceRecords = {},
  onAttendanceRecordsChange,
  searchQuery = '',
  onClearSearch,
  onNavigate,
}) {
  const effectiveToday = serverToday || getTodayDateStr();
  const isWeeklyOff = new Date(`${effectiveToday}T00:00:00Z`).getUTCDay() === 0;
  const employeeId = user?.linkedEmployeeId || '';
  const employeeName = user?.name || 'Employee';
  const firstName = employeeName.split(' ')[0] || 'Employee';
  const [isCheckInOpen, setIsCheckInOpen] = useState(false);
  const [attendanceNotice, setAttendanceNotice] = useState('');
  const [leaderboardPeriod, setLeaderboardPeriod] = useState('monthly');
  const [leaderboardData, setLeaderboardData] = useState([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);

  const [leaderboardError, setLeaderboardError] = useState('');

  useEffect(() => {
    if (!authToken) return;
    let cancelled = false;
    setLeaderboardLoading(true);
    setLeaderboardError('');
    fetchLeaderboard(authToken, leaderboardPeriod)
      .then((res) => {
        if (!cancelled) setLeaderboardData(res.leaderboard || []);
      })
      .catch((err) => {
        if (!cancelled) {
          console.error('Failed to load leaderboard:', err.message);
          setLeaderboardError(err.message || 'Failed to load performance leaderboard.');
        }
      })
      .finally(() => {
        if (!cancelled) setLeaderboardLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authToken, leaderboardPeriod]);

  const employeeRecord = useMemo(
    () =>
      employees.find((e) => e.id === employeeId) || {
        id: employeeId,
        fullName: employeeName,
        department: user?.department || 'Creative & Content',
        teamId: user?.teamId || 'team-1',
        teamName: user?.teamName || 'Brand Studio',
      },
    [employees, employeeId, employeeName, user],
  );

  const personalTasks = useMemo(
    () => getPersonalTasksForUser(tasks, employeeName),
    [tasks, employeeName],
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const kpis = useMemo(() => {
    const assigned = personalTasks.length;
    const inProgress = personalTasks.filter((t) => t.status === 'In Progress').length;
    const pending = personalTasks.filter((t) => t.status === 'Pending').length;
    const completed = personalTasks.filter((t) => t.status === 'Completed').length;
    const overdue = personalTasks.filter((t) => isTaskOverdue(t)).length;
    const scopedRequests = filterWorkRequestsForEmployee({ workRequests, user, tasks });
    const pendingWorkRequests = scopedRequests.filter((r) => isPendingWorkRequest(r)).length;
    return { assigned, inProgress, pending, completed, overdue, pendingWorkRequests };
  }, [personalTasks, workRequests, user, tasks]);

  const todayAttendance = useMemo(
    () =>
      resolveAttendanceRecord(
        employeeRecord,
        effectiveToday,
        attendanceRecords,
      ),
    [employeeRecord, effectiveToday, attendanceRecords],
  );

  const revisionRequests = useMemo(() => {
    const items = personalTasks.filter((t) => t.status === 'Changes Requested');
    if (!normalizedQuery) return items;
    return items.filter((t) => t.title.toLowerCase().includes(normalizedQuery));
  }, [personalTasks, normalizedQuery]);

  const upcomingDeadlines = useMemo(() => {
    const active = personalTasks
      .filter((t) => t.status !== 'Completed')
      .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
    const filtered = normalizedQuery
      ? active.filter(
          (t) =>
            t.title.toLowerCase().includes(normalizedQuery) ||
            t.id.toLowerCase().includes(normalizedQuery),
        )
      : active;
    return filtered.slice(0, 5);
  }, [personalTasks, normalizedQuery]);

  const recentAssignedTasks = useMemo(() => {
    const sorted = [...personalTasks].sort((a, b) =>
      (b.createdAt || '').localeCompare(a.createdAt || ''),
    );
    const filtered = normalizedQuery
      ? sorted.filter(
          (t) =>
            t.title.toLowerCase().includes(normalizedQuery) ||
            (t.projectName || '').toLowerCase().includes(normalizedQuery),
        )
      : sorted;
    return filtered.slice(0, 5);
  }, [personalTasks, normalizedQuery]);

  const employeeMeetings = useMemo(() => {
    const scoped = meetings.filter(
      (m) =>
        m.status !== 'Cancelled' &&
        ((m.participantIds || []).includes(employeeId) ||
          (employeeRecord.teamId && m.teamId === employeeRecord.teamId)),
    );
    const upcoming = getDashboardUpcomingMeetings(scoped, 4);
    if (!normalizedQuery) return upcoming;
    return upcoming.filter((m) => m.title.toLowerCase().includes(normalizedQuery));
  }, [meetings, employeeId, employeeRecord.teamId, normalizedQuery]);

  const isCheckedIn = Boolean(todayAttendance.checkIn);
  const isCheckedOut = Boolean(todayAttendance.checkOut);
  const isReportSubmitted = todayAttendance.reportStatus === 'Submitted';

  const handleDashboardCheckInSubmit = async ({
    workMode,
    lat,
    lng,
    accuracyMeters,
    selfieDataUrl,
  }) => {
    if (authToken) {
      const res = await checkInAttendance(authToken, {
        workMode,
        lat,
        lng,
        accuracy: accuracyMeters,
        selfieDataUrl,
      });
      const rec = res.record;
      onAttendanceRecordsChange?.((prev) => ({
        ...prev,
        [`${rec.employeeId}_${rec.date}`]: {
          ...rec,
          key: `${rec.employeeId}_${rec.date}`,
          photoStatus: rec.photoVerified ? 'available' : 'none',
          reportStatus: rec.reportStatus || 'Pending',
        },
      }));
      setIsCheckInOpen(false);
      setAttendanceNotice(res.message || 'Checked in successfully.');
      // Refresh leaderboard points after attendance check-in
      fetchLeaderboard(authToken, leaderboardPeriod)
        .then((lb) => setLeaderboardData(lb.leaderboard || []))
        .catch((err) => console.error('Leaderboard refresh failed:', err.message));
      return;
    }
    setIsCheckInOpen(false);
    onNavigate('attendance');
  };

  const handleDashboardCheckOutClick = async () => {
    if (!isCheckedIn || isCheckedOut) return;
    if (!isReportSubmitted) {
      onNavigate('daily-reports', { checkoutPrompt: true });
      return;
    }
    if (authToken) {
      try {
        const res = await checkOutAttendance(authToken);
        const rec = res.record;
        onAttendanceRecordsChange?.((prev) => ({
          ...prev,
          [`${rec.employeeId}_${rec.date}`]: {
            ...(prev[`${rec.employeeId}_${rec.date}`] || {}),
            ...rec,
            key: `${rec.employeeId}_${rec.date}`,
          },
        }));
        setAttendanceNotice(res.message || 'Checked out successfully.');
      } catch (err) {
        if (err.code === 'DAILY_REPORT_REQUIRED') {
          onNavigate('daily-reports', { checkoutPrompt: true });
          return;
        }
        setAttendanceNotice(err.message || 'Check-out failed.');
      }
    } else {
      onNavigate('attendance');
    }
  };

  return (
    <div className="flex flex-col gap-[16px] min-w-0">
      {/* 1. Personalized Greeting & Attendance Shortcut */}
      <section
        aria-label="Employee dashboard greeting"
        className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[22px] sm:text-[24px] font-semibold leading-tight tracking-[-0.015em] text-[#292929]">
              {getTimeGreeting()}, {firstName}
            </h2>
            <span className="inline-flex items-center rounded-full bg-[#F5D66F]/85 px-2.5 py-0.5 text-[11px] font-semibold text-[#292929]">
              {employeeRecord.teamName}
            </span>
          </div>
          <p className="mt-1 text-[12px] text-[#666662]">
            {getFormattedTodayDate()} · {user?.designation || 'Team Member'} ·{' '}
            {employeeRecord.department}
          </p>
        </div>

        {!isCheckedIn ? (
          <button
            type="button"
            onClick={() => !isWeeklyOff && setIsCheckInOpen(true)}
            disabled={isWeeklyOff}
            className="inline-flex h-[38px] shrink-0 items-center justify-center gap-2 rounded-[8px] bg-[#292929] px-4 text-[12px] font-medium text-white hover:bg-[#3A3A3A] transition-colors cursor-pointer self-start sm:self-auto"
          >
            <IconAttendance className="w-[15px] h-[15px] text-[#F5D66F]" />
            <span>{isWeeklyOff ? 'Sunday Weekly Off' : 'Check In'}</span>
          </button>
        ) : !isCheckedOut ? (
          <button
            type="button"
            onClick={handleDashboardCheckOutClick}
            disabled={isWeeklyOff}
            className="inline-flex h-[38px] shrink-0 items-center justify-center gap-2 rounded-[8px] bg-[#292929] px-4 text-[12px] font-medium text-white hover:bg-[#3A3A3A] transition-colors cursor-pointer self-start sm:self-auto"
          >
            <IconAttendance className="w-[15px] h-[15px] text-[#F5D66F]" />
            <span>{isWeeklyOff ? 'Sunday Weekly Off' : 'Check Out'}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onNavigate('attendance')}
            className="inline-flex h-[38px] shrink-0 items-center justify-center gap-2 rounded-[8px] border border-[#E4E1E0] bg-white px-4 text-[12px] font-medium text-[#292929] hover:border-[#292929] transition-colors cursor-pointer self-start sm:self-auto"
          >
            <IconCheckCircle className="w-[15px] h-[15px] text-[#1F4A2E]" />
            <span>Checked Out ({formatTime12hSimple(todayAttendance.checkOut)})</span>
          </button>
        )}
      </section>

      {attendanceNotice && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#D7CCB1] bg-[#E7DDC5]/65 px-4 py-2.5 text-[12px] text-[#292929]"
        >
          <span>{attendanceNotice}</span>
          <button
            type="button"
            onClick={() => setAttendanceNotice('')}
            className="text-[11px] font-semibold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {normalizedQuery && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#E4E1E0] bg-white px-4 py-2.5">
          <p className="text-[12px] text-[#52524E]">
            Filtering dashboard by{' '}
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

      {/* 2. Task Summary KPI Cards */}
      <section
        aria-label="Employee task summary cards"
        className="grid grid-cols-1 min-[360px]:grid-cols-2 xl:grid-cols-5 gap-[16px]"
      >
        <KpiCard
          title="Assigned Tasks"
          value={kpis.assigned}
          subtitle={kpis.overdue > 0 ? `${kpis.overdue} overdue` : 'All tasks on schedule'}
          tone="blue"
          icon={<IconTasks className="w-[18px] h-[18px]" />}
          onClick={() => onNavigate('my-tasks')}
        />
        <KpiCard
          title="In Progress"
          value={kpis.inProgress}
          subtitle="Currently active work"
          tone="yellow"
          icon={<IconAttendance className="w-[18px] h-[18px]" />}
          onClick={() => onNavigate('my-tasks')}
        />
        <KpiCard
          title="Pending"
          value={kpis.pending}
          subtitle="Not yet started"
          tone="lavender"
          icon={<IconReviews className="w-[18px] h-[18px]" />}
          onClick={() => onNavigate('my-tasks')}
        />
        <KpiCard
          title="Completed"
          value={kpis.completed}
          subtitle="Approved deliverables"
          tone="green"
          icon={<IconCheckCircle className="w-[18px] h-[18px]" />}
          onClick={() => onNavigate('task-submissions')}
        />
        <KpiCard
          title="Pending Work Requests"
          value={kpis.pendingWorkRequests}
          subtitle="Relevant to your assigned work"
          tone="beige"
          icon={<IconTasks className="w-[18px] h-[18px]" />}
          onClick={() => onNavigate('my-tasks')}
        />
      </section>

      {/* 3. Today's Attendance & Daily Work Report + Pending Revision Requests */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-[16px]">
        <div className="lg:col-span-5 min-w-0">
          <DashboardPanel
            title="Today's Attendance & Report"
            subtitle="Shift check-in and daily work report readiness"
            action={
              <button
                type="button"
                onClick={() => onNavigate('attendance')}
                className="inline-flex h-[32px] items-center gap-1.5 rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
              >
                <span>Attendance</span>
                <IconArrowRight className="w-[13px] h-[13px]" />
              </button>
            }
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 rounded-[12px] border border-[#E4E1E0] bg-[#F8F8F6] px-3.5 py-2.5 text-[12px]">
                <div>
                  <p className="text-[11px] text-[#6E6E6B]">Today&apos;s Status</p>
                  <p className="font-semibold text-[#292929]">
                    {todayAttendance.checkIn
                      ? `Checked in at ${formatTime12hSimple(todayAttendance.checkIn)}`
                      : 'Not checked in yet'}
                  </p>
                </div>
                <StatusBadge label={todayAttendance.status} />
              </div>

              <div className="flex items-center justify-between gap-2 rounded-[12px] border border-[#E4E1E0] bg-white px-3.5 py-2.5 text-[12px]">
                <div>
                  <p className="text-[11px] text-[#6E6E6B]">Daily Work Report</p>
                  <p className="font-medium text-[#292929]">
                    {todayAttendance.reportStatus === 'Submitted'
                      ? 'Submitted · Checkout unlocked'
                      : 'Required before shift checkout'}
                  </p>
                </div>
                <StatusBadge
                  label={todayAttendance.reportStatus}
                  variant={
                    todayAttendance.reportStatus === 'Submitted'
                      ? 'Approved'
                      : 'Pending Internal Review'
                  }
                />
              </div>

              <button
                type="button"
                onClick={() => onNavigate('daily-reports')}
                className="flex w-full h-[34px] items-center justify-center gap-1.5 rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] text-[12px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
              >
                <span>Open Daily Work Report</span>
                <IconArrowRight className="w-[13px] h-[13px]" />
              </button>
            </div>
          </DashboardPanel>
        </div>

        <div className="lg:col-span-7 min-w-0">
          <DashboardPanel
            title="Pending Revision Requests"
            subtitle="Tasks returned by reviewer requiring resubmission"
            action={
              <button
                type="button"
                onClick={() => onNavigate('task-submissions')}
                className="inline-flex h-[32px] items-center gap-1.5 rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
              >
                <span>Submissions</span>
                <IconArrowRight className="w-[13px] h-[13px]" />
              </button>
            }
          >
            {revisionRequests.length === 0 ? (
              <p className="py-8 text-center text-[12px] text-[#666662]">
                No pending revision requests right now.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {revisionRequests.map((task) => {
                  const latestNote =
                    task.reviewHistory?.[task.reviewHistory.length - 1]?.note ||
                    'Review feedback recorded on submission.';
                  return (
                    <li
                      key={task.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-[12px] border border-[#E9C1C1] bg-[#FBE4E4]/35 p-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-[#6E6E6B]">{task.id}</span>
                          <StatusBadge label={task.status} />
                          <span className="text-[11px] text-[#666662]">
                            Due {formatShortDate(task.dueDate)}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-[13px] font-semibold text-[#292929]">
                          {task.title}
                        </p>
                        <p className="mt-0.5 line-clamp-1 text-[11px] text-[#7A3519]">
                          Feedback: {latestNote}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => onNavigate('task-submissions')}
                        className="inline-flex h-[32px] shrink-0 items-center gap-1.5 rounded-[8px] bg-[#292929] px-3.5 text-[11px] font-medium text-white hover:bg-[#3A3A3A] cursor-pointer self-start sm:self-center"
                      >
                        <span>Resubmit</span>
                        <IconArrowRight className="w-[12px] h-[12px] text-[#F5D66F]" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </DashboardPanel>
        </div>
      </div>

      {/* 4. Upcoming Deadlines + Recent Assigned Tasks + Upcoming Meetings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-[16px]">
        <div className="lg:col-span-7 min-w-0">
          <DashboardPanel
            title="Upcoming Deadlines & Recent Tasks"
            subtitle={`Reference date: ${formatShortDate(MOCK_REFERENCE_TODAY)}`}
            action={
              <button
                type="button"
                onClick={() => onNavigate('my-tasks')}
                className="inline-flex h-[32px] items-center gap-1.5 rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
              >
                <span>My Tasks</span>
                <IconArrowRight className="w-[13px] h-[13px]" />
              </button>
            }
          >
            {upcomingDeadlines.length === 0 ? (
              <p className="py-6 text-center text-[12px] text-[#666662]">
                No upcoming active tasks.
              </p>
            ) : (
              <div className="space-y-2.5">
                {upcomingDeadlines.map((task) => {
                  const pct = getDefaultTaskProgress(task);
                  const overdue = isTaskOverdue(task);
                  return (
                    <div
                      key={task.id}
                      className="rounded-[12px] border border-[#E4E1E0] bg-[#F8F8F6]/60 p-3 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] font-semibold text-[#6E6E6B]">{task.id}</span>
                            <StatusBadge label={task.priority} />
                            <StatusBadge label={task.status} />
                          </div>
                          <p className="mt-1 truncate text-[13px] font-semibold text-[#292929]">
                            {task.title}
                          </p>
                        </div>
                        <span
                          className={`text-[11px] font-medium whitespace-nowrap ${
                            overdue ? 'text-[#8E2A2A]' : 'text-[#52524E]'
                          }`}
                        >
                          Due {formatShortDate(task.dueDate)}
                        </span>
                      </div>
                      <ProgressBar value={pct} label={`${task.title} progress`} />
                    </div>
                  );
                })}
              </div>
            )}

            {recentAssignedTasks.length > 0 && (
              <div className="mt-4 border-t border-[#E4E1E0] pt-3">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#6E6E6B]">
                  Recent Assigned Tasks
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {recentAssignedTasks.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onNavigate('my-tasks')}
                      className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#E4E1E0] bg-white px-2.5 py-1 text-[11px] text-[#292929] hover:border-[#292929] cursor-pointer"
                    >
                      <span className="font-semibold">{t.id}</span>
                      <span className="max-w-[160px] truncate text-[#52524E]">{t.title}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </DashboardPanel>
        </div>

        <div className="lg:col-span-5 min-w-0">
          <DashboardPanel
            title="Upcoming Meetings"
            subtitle="Team & client sessions on your schedule"
            action={
              <button
                type="button"
                onClick={() => onNavigate('meetings')}
                className="inline-flex h-[32px] items-center gap-1.5 rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
              >
                <span>Meetings</span>
                <IconArrowRight className="w-[13px] h-[13px]" />
              </button>
            }
          >
            {employeeMeetings.length === 0 ? (
              <p className="py-6 text-center text-[12px] text-[#666662]">
                No upcoming meetings scheduled.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {employeeMeetings.map((meeting) => {
                  const typeMeta =
                    MEETING_TYPE_META[meeting.type] || MEETING_TYPE_META.Internal;
                  return (
                    <li key={meeting.id}>
                      <button
                        type="button"
                        onClick={() => onNavigate('meetings')}
                        className="flex w-full items-start justify-between gap-2.5 rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6]/70 p-3 text-left hover:border-[#292929] transition-colors cursor-pointer"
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
                              {formatMeetingDateShort(meeting.date)} ·{' '}
                              {formatTime12h(meeting.startTime)}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${typeMeta.pillClass}`}
                        >
                          <span
                            aria-hidden="true"
                            className={`h-1.5 w-1.5 rounded-full ${typeMeta.dotClass}`}
                          />
                          {meeting.type}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </DashboardPanel>
        </div>
      </div>

      {/* Top Performers Podium & Ranked List */}
      <TopPerformersPodiumPanel
        authToken={authToken}
        externalData={leaderboardData}
        externalLoading={leaderboardLoading}
        externalError={leaderboardError}
        externalPeriod={leaderboardPeriod}
        onExternalPeriodChange={setLeaderboardPeriod}
      />

      <EmployeeCheckInModal
        isOpen={isCheckInOpen}
        authToken={authToken}
        employee={employeeRecord}
        dateLabel={formatShortDate(effectiveToday)}
        onClose={() => setIsCheckInOpen(false)}
        onSubmitCheckIn={handleDashboardCheckInSubmit}
      />
    </div>
  );
}

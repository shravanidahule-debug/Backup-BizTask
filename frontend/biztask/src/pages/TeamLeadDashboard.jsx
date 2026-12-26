import { useEffect, useMemo, useState } from 'react';
import {
  filterWorkRequestsForTeamLead,
  isPendingWorkRequest,
} from '../utils/workRequestUtils';
import EmployeeCheckInModal from '../components/attendance/EmployeeCheckInModal';
import AttendanceDistributionCard from '../components/dashboard/AttendanceDistributionCard';
import DashboardPanel from '../components/dashboard/DashboardPanel';
import KpiCard from '../components/dashboard/KpiCard';
import ProgressBar from '../components/dashboard/ProgressBar';
import StatusBadge from '../components/dashboard/StatusBadge';
import TopPerformersPodiumPanel from '../components/dashboard/TopPerformersPodiumPanel';
import {
  IconArrowRight,
  IconCheckCircle,
  IconAttendance,
  IconEmployees,
  IconMeetings,
  IconReviews,
  IconTasks,
} from '../components/icons/NavIcons';
import { checkInAttendance, checkOutAttendance, fetchMyAttendance } from '../services/attendanceService';
import {
  computeDailyAttendanceSummary,
  formatTime12hSimple,
} from '../data/attendanceData';
import {
  formatMeetingDateShort,
  formatTime12h,
  getDashboardUpcomingMeetings,
  MEETING_TYPE_META,
} from '../data/meetingsData';
import {
  buildTaskReviewRecords,
} from '../data/reviewsReportsData';
import { getTodayDateStr } from '../utils/dateTime';

const PERIOD_OPTIONS = [
  { id: '7d', label: 'This Week' },
  { id: '30d', label: 'This Month' },
  { id: 'all', label: 'All Active' },
];

const IN_REVIEW_STATUSES = new Set([
  'Submitted',
  'Internal Review',
  'Changes Requested',
  'Client Review',
]);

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

function getDaysDiff(fromDateStr, toDateStr) {
  if (!fromDateStr || !toDateStr) return 999;
  const [fy, fm, fd] = fromDateStr.split('-').map(Number);
  const [ty, tm, td] = toDateStr.split('-').map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return 999;
  return Math.round(
    (Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000,
  );
}

/**
 * Portal 03 — Team Lead Dashboard (Task 3.1).
 * Derives every KPI, task breakdown, review queue, attendance count, daily report status,
 * deadline, and meeting strictly from the Team Lead's authorized shared mock records.
 */
export default function TeamLeadDashboard({
  user,
  teams = [],
  employees = [],
  tasks = [],
  clients = [],
  workRequests = [],
  meetings = [],
  attendanceRecords = {},
  submittedReportsByKey = {},
  authToken = '',
  serverToday = null,
  onAttendanceRecordsChange,
  searchQuery = '',
  onClearSearch,
  onNavigate,
}) {
  const [taskPeriod, setTaskPeriod] = useState('30d');
  const [isCheckInOpen, setIsCheckInOpen] = useState(false);
  const [attendanceNotice, setAttendanceNotice] = useState('');
  const [ownAttendance, setOwnAttendance] = useState(null);
  const [attendanceDate, setAttendanceDate] = useState(serverToday);
  const [attendanceLoaded, setAttendanceLoaded] = useState(false);
  const [attendanceLoadFailed, setAttendanceLoadFailed] = useState(false);

  const leadEmployeeId = user?.linkedEmployeeId || '';
  const userTeamId = user?.teamId;
  const leadName = user?.name || 'Team Lead';
  const effectiveToday = serverToday || getTodayDateStr();
  const firstName = leadName.split(' ')[0] || 'Team Lead';
  const linkedLeadEmployee = useMemo(() => employees.find((employee) => employee.id === leadEmployeeId) || {
    id: leadEmployeeId,
    fullName: leadName,
    department: user?.department || '',
    teamId: user?.teamId,
    teamName: user?.teamName,
  }, [employees, leadEmployeeId, leadName, user]);
  const attendanceSubjectId = `TEAMLEAD-${String(user?.id || '').replaceAll('-', '').slice(0, 12).toUpperCase()}`;
  const isWeeklyOff = new Date(`${effectiveToday}T00:00:00Z`).getUTCDay() === 0;
  const leadEmployee = useMemo(() => ({ ...linkedLeadEmployee, id: attendanceSubjectId || linkedLeadEmployee.id }), [linkedLeadEmployee, attendanceSubjectId]);
  const todayAttendance = ownAttendance || {
    employeeId: attendanceSubjectId,
    date: attendanceDate || effectiveToday,
    status: 'Not Checked In',
    checkIn: '',
    checkOut: '',
    reportStatus: 'Pending',
  };

  useEffect(() => {
    if (!authToken) {
      setAttendanceLoadFailed(true);
      return undefined;
    }
    let cancelled = false;
    const refreshOwnAttendance = () => {
      setAttendanceLoaded(false);
      setAttendanceLoadFailed(false);
      fetchMyAttendance(authToken).then((res) => {
        if (cancelled) return;
        const record = res.todayRecord?.date === res.serverDate ? res.todayRecord : null;
        setAttendanceDate(res.serverDate || null);
        setOwnAttendance(record);
        setAttendanceLoaded(true);
        if (record) {
          onAttendanceRecordsChange?.((prev) => ({ ...prev, [`${record.employeeId}_${record.date}`]: { ...record, key: `${record.employeeId}_${record.date}` } }));
        }
      }).catch((error) => {
        if (!cancelled) {
          setAttendanceNotice(error.message || 'Unable to load today’s attendance.');
          setAttendanceLoadFailed(true);
        }
      });
    };
    refreshOwnAttendance();
    window.addEventListener('focus', refreshOwnAttendance);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', refreshOwnAttendance);
    };
  }, [authToken, onAttendanceRecordsChange]);
  const isCheckedIn = Boolean(todayAttendance.checkIn);
  const isCheckedOut = Boolean(todayAttendance.checkOut);
  const isReportSubmitted = todayAttendance.reportStatus === 'Submitted';

  const handleCheckIn = async (payload) => {
    if (!authToken) {
      throw new Error('Sign in to record attendance.');
    }
    try {
      const res = await checkInAttendance(authToken, {
        workMode: payload.workMode,
        lat: payload.lat,
        lng: payload.lng,
        accuracy: payload.accuracyMeters,
        selfieDataUrl: payload.selfieDataUrl,
      });
      const rec = res.record;
      onAttendanceRecordsChange?.((prev) => ({
        ...prev,
        [`${rec.employeeId}_${rec.date}`]: { ...rec, key: `${rec.employeeId}_${rec.date}`, photoStatus: rec.photoVerified ? 'available' : 'none', reportStatus: rec.reportStatus || 'Pending' },
      }));
      setOwnAttendance(rec);
      setAttendanceDate(rec.date);
      setIsCheckInOpen(false);
      setAttendanceNotice(res.message || 'Checked in successfully.');
    } catch (error) {
      setAttendanceNotice(error.message || 'Check-in failed.');
      throw error;
    }
  };

  const handleCheckOut = async () => {
    if (!isCheckedIn || isCheckedOut) return;
    if (!isReportSubmitted) {
      onNavigate('daily-reports', { checkoutPrompt: true });
      return;
    }
    try {
      const res = await checkOutAttendance(authToken);
      const rec = res.record;
      onAttendanceRecordsChange?.((prev) => ({
        ...prev,
        [`${rec.employeeId}_${rec.date}`]: { ...(prev[`${rec.employeeId}_${rec.date}`] || {}), ...rec, key: `${rec.employeeId}_${rec.date}` },
      }));
      setOwnAttendance(rec);
      setAttendanceDate(rec.date);
      setAttendanceNotice(res.message || 'Checked out successfully.');
    } catch (error) {
      if (error.code === 'DAILY_REPORT_REQUIRED') {
        onNavigate('daily-reports', { checkoutPrompt: true });
        return;
      }
      setAttendanceNotice(error.message || 'Check-out failed.');
    }
  };

  // Authorized teams led by this Team Lead (or fallback to primary team)
  const ledTeams = useMemo(() => {
    const owned = teams.filter((t) => t.teamLeadId === leadEmployeeId);
    if (owned.length > 0) return owned;
    return userTeamId ? teams.filter((t) => t.id === userTeamId) : [];
  }, [teams, leadEmployeeId, userTeamId]);

  const primaryTeam = useMemo(
    () => ledTeams.find((t) => t.status === 'Active') || ledTeams[0] || null,
    [ledTeams],
  );

  const authorizedTeamIds = useMemo(
    () => new Set(ledTeams.map((t) => t.id)),
    [ledTeams],
  );

  // Team members belonging strictly to authorized teams
  const teamEmployees = useMemo(() => {
    return employees.filter(
      (emp) =>
        authorizedTeamIds.has(emp.teamId) ||
        emp.reportingManagerId === leadEmployeeId ||
        emp.id === leadEmployeeId,
    );
  }, [employees, authorizedTeamIds, leadEmployeeId]);

  const teamEmployeeIds = useMemo(
    () => new Set(teamEmployees.map((e) => e.id)),
    [teamEmployees],
  );
  const teamEmployeeNames = useMemo(
    () => new Set(teamEmployees.map((e) => e.fullName)),
    [teamEmployees],
  );

  // Team tasks scoped strictly to this Team Lead / her team members
  const scopedTasks = useMemo(() => {
    return tasks.filter(
      (t) =>
        t.teamLeadName === leadName ||
        (t.teamId && authorizedTeamIds.has(t.teamId)) ||
        (t.assignedEmployee && teamEmployeeNames.has(t.assignedEmployee)),
    );
  }, [tasks, leadName, authorizedTeamIds, teamEmployeeNames]);

  // Period-filtered tasks for Team Task Progress
  const periodTasks = useMemo(() => {
    if (taskPeriod === 'all') return scopedTasks;
    const windowDays = taskPeriod === '7d' ? 7 : 30;
    return scopedTasks.filter(
      (t) =>
        Math.abs(getDaysDiff(effectiveToday, t.dueDate)) <= windowDays,
    );
  }, [scopedTasks, taskPeriod, effectiveToday]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  // Team Review Queue: employee submissions awaiting Team Lead action (never self-submissions)
  const needsReviewItems = useMemo(() => {
    const reviews = buildTaskReviewRecords(scopedTasks);
    const pendingItems = reviews.filter(
      (r) =>
        r.employeeName !== leadName &&
        (r.reviewStatus === 'Submitted' || r.reviewStatus === 'Pending Internal Review'),
    );
    if (!normalizedQuery) return pendingItems;
    return pendingItems.filter(
      (r) =>
        r.title.toLowerCase().includes(normalizedQuery) ||
        (r.employeeName || '').toLowerCase().includes(normalizedQuery),
    );
  }, [scopedTasks, leadName, normalizedQuery]);

  // KPI metrics calculated from scoped shared records
  const kpiMetrics = useMemo(() => {
    const activeMembersCount = teamEmployees.filter(
      (e) => e.status === 'Active',
    ).length;

    const myPending = scopedTasks.filter(
      (t) =>
        t.status !== 'Completed' &&
        (t.assignedEmployee === leadName ||
          (!t.assignedEmployee && t.status === 'Pending')),
    );

    const activeTeamTasks = scopedTasks.filter((t) => t.status !== 'Completed');
    const completedCount = scopedTasks.filter((t) => t.status === 'Completed').length;
    const scopedWorkRequests = filterWorkRequestsForTeamLead({
      workRequests,
      user,
      teams,
      clients,
      tasks,
    });
    const pendingWorkRequestsCount = scopedWorkRequests.filter((r) => isPendingWorkRequest(r)).length;

    return {
      teamMembers: {
        value: teamEmployees.length,
        note: `${activeMembersCount} active · ${ledTeams.length} ${ledTeams.length === 1 ? 'team' : 'teams'}`,
      },
      myPendingTasks: {
        value: myPending.length,
        note: `${scopedTasks.filter((t) => !t.assignedEmployee && t.status === 'Pending').length} awaiting delegation`,
      },
      activeTeamTasks: {
        value: activeTeamTasks.length,
        note: `${completedCount} completed across project timeline`,
      },
      pendingReviews: {
        value: needsReviewItems.length,
        note:
          needsReviewItems.length > 0
            ? 'Employee deliverables awaiting review'
            : 'All team submissions reviewed',
      },
      pendingWorkRequests: {
        value: pendingWorkRequestsCount,
        note:
          pendingWorkRequestsCount > 0
            ? 'Team client requests awaiting approval'
            : 'No pending team work requests',
      },
    };
  }, [
    teamEmployees,
    ledTeams.length,
    scopedTasks,
    leadName,
    needsReviewItems.length,
    workRequests,
    user,
    teams,
    clients,
    tasks,
  ]);

  // Team Task Progress breakdown
  const progressStats = useMemo(() => {
    const total = periodTasks.length;
    const completed = periodTasks.filter((t) => t.status === 'Completed').length;
    const inProgress = periodTasks.filter((t) => t.status === 'In Progress').length;
    const inReview = periodTasks.filter((t) => IN_REVIEW_STATUSES.has(t.status)).length;
    const pending = periodTasks.filter((t) => t.status === 'Pending').length;
    const completionPct = total > 0 ? Math.round((completed / total) * 100) : 0;

    return {
      total,
      completionPct,
      buckets: [
        { key: 'completed', label: 'Completed', count: completed, barColor: 'bg-[#292929]' },
        { key: 'in-progress', label: 'In Progress', count: inProgress, barColor: 'bg-[#7FA3C7]' },
        { key: 'in-review', label: 'In Review', count: inReview, barColor: 'bg-[#F5D66F]' },
        { key: 'pending', label: 'Pending', count: pending, barColor: 'bg-[#B49BC4]' },
      ],
    };
  }, [periodTasks]);

  // Scoped Team Attendance Summary
  const teamAttendance = useMemo(() => {
    const derived = computeDailyAttendanceSummary(
      teamEmployees,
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
  }, [teamEmployees, attendanceRecords, effectiveToday]);

  // Scoped Daily Work Reports Summary
  const dailyReportSummary = useMemo(() => {
    const memberIds = new Set(teamEmployees.map((employee) => employee.id));
    const reports = Object.values(submittedReportsByKey).filter((report) =>
      memberIds.has(report.employeeId) && report.reportDate === effectiveToday,
    ).map((report) => ({ ...report, reportStatus: report.status || report.reportStatus || 'Submitted' }));
    const submitted = reports.filter((r) => r.reportStatus === 'Submitted').length;
    const expected = computeDailyAttendanceSummary(teamEmployees, attendanceRecords, effectiveToday).workingCount;
    const pending = Math.max(0, expected - submitted);
    const pct = expected > 0 ? Math.round((submitted / expected) * 100) : 0;
    return { reports, submitted, pending, pct, total: expected };
  }, [teamEmployees, submittedReportsByKey, effectiveToday]);

  // Upcoming Team Task Deadlines
  const upcomingDeadlines = useMemo(() => {
    const list = scopedTasks
      .filter((t) => t.status !== 'Completed')
      .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
    const filtered = normalizedQuery
      ? list.filter(
          (t) =>
            t.title.toLowerCase().includes(normalizedQuery) ||
            (t.assignedEmployee || 'Unassigned').toLowerCase().includes(normalizedQuery),
        )
      : list;
    return filtered.slice(0, 4);
  }, [scopedTasks, normalizedQuery]);

  // Scoped Scheduled Team & Client Meetings
  const teamMeetings = useMemo(() => {
    const allUpcoming = getDashboardUpcomingMeetings(meetings);
    const scoped = allUpcoming.filter((m) => {
      const hasTeamMember = (m.participantIds || []).some((id) =>
        teamEmployeeIds.has(id),
      );
      const matchesTeam = (m.teamIds || []).some((tid) => authorizedTeamIds.has(tid));
      const matchesTeamName =
        primaryTeam &&
        (m.teamName || '').toLowerCase().includes(primaryTeam.name.toLowerCase());
      return hasTeamMember || matchesTeam || matchesTeamName;
    });
    if (!normalizedQuery) return scoped.slice(0, 4);
    return scoped
      .filter(
        (m) =>
          m.title.toLowerCase().includes(normalizedQuery) ||
          m.type.toLowerCase().includes(normalizedQuery),
      )
      .slice(0, 4);
  }, [meetings, teamEmployeeIds, authorizedTeamIds, primaryTeam, normalizedQuery]);

  return (
    <div className="flex flex-col gap-[16px]">
      {/* 1. Personalized Team Lead Greeting & Attendance Action */}
      <section
        aria-label="Team Lead dashboard greeting and primary action"
        className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[22px] sm:text-[24px] font-semibold leading-tight tracking-[-0.015em] text-[#292929]">
              {getTimeGreeting()}, {firstName}
            </h2>
            {primaryTeam && (
              <span className="inline-flex items-center rounded-full bg-[#F5D66F] px-2.5 py-0.5 text-[11px] font-semibold text-[#292929]">
                {primaryTeam.name}
              </span>
            )}
          </div>
          <p className="mt-1 text-[12px] font-normal text-[#666662]">
            {getFormattedTodayDate()} · {leadName} · {user?.department || 'Creative & Content'}
          </p>
          <p className="mt-1 text-[11px] text-[#666662]" aria-live="polite">
            {!attendanceLoaded
              ? 'Attendance: loading today’s status…'
              : todayAttendance.checkIn
              ? todayAttendance.checkOut
                ? `Attendance: Checked Out · ${formatTime12hSimple(todayAttendance.checkOut)} (checked in ${formatTime12hSimple(todayAttendance.checkIn)})`
                : `Attendance: Checked In · ${formatTime12hSimple(todayAttendance.checkIn)}`
              : attendanceLoadFailed ? 'Attendance: status unavailable' : 'Attendance: not checked in yet'}
          </p>
        </div>

        {!attendanceLoaded ? attendanceLoadFailed ? <button type="button" onClick={() => window.dispatchEvent(new Event('focus'))} className="inline-flex h-[38px] shrink-0 items-center justify-center rounded-[8px] border border-[#E4E1E0] bg-white px-4 text-[12px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer self-start sm:self-center">Retry Attendance Load</button> : <button type="button" disabled className="inline-flex h-[38px] shrink-0 items-center justify-center rounded-[8px] border border-[#E4E1E0] bg-white px-4 text-[12px] font-medium text-[#666662] cursor-wait self-start sm:self-center">Loading Attendance…</button> : !isCheckedIn ? <button
          type="button"
          onClick={() => !isWeeklyOff && setIsCheckInOpen(true)}
          disabled={isWeeklyOff}
          className="inline-flex h-[38px] shrink-0 items-center gap-2 rounded-[8px] bg-[#292929] px-4 text-[12px] font-medium text-white hover:bg-[#3A3A3A] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#292929] cursor-pointer self-start sm:self-center"
        >
          <IconAttendance className="w-[15px] h-[15px] text-[#F5D66F]" />
          <span>{isWeeklyOff ? 'Sunday Weekly Off' : 'Check In'}</span>
        </button> : !isCheckedOut ? <button type="button" onClick={handleCheckOut} disabled={isWeeklyOff} className="inline-flex h-[38px] shrink-0 items-center justify-center gap-2 rounded-[8px] bg-[#292929] px-4 text-[12px] font-medium text-white hover:bg-[#3A3A3A] transition-colors cursor-pointer disabled:opacity-50 self-start sm:self-center"><IconAttendance className="w-[15px] h-[15px] text-[#F5D66F]" /><span>{isWeeklyOff ? 'Sunday Weekly Off' : 'Check Out'}</span></button> : <span className="inline-flex h-[38px] items-center gap-2 rounded-[24px] border border-[#E4E1E0] bg-white px-4 text-[12px] font-medium text-[#292929]"><IconCheckCircle className="w-[15px] h-[15px] text-[#1F4A2E]" />Checked Out ({formatTime12hSimple(todayAttendance.checkOut)})</span>}
      </section>

      {attendanceNotice && <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#D7CCB1] bg-[#E7DDC5]/65 px-4 py-2.5 text-[12px] text-[#292929]"><span>{attendanceNotice}</span><button type="button" onClick={() => setAttendanceNotice('')} className="text-[11px] font-semibold underline cursor-pointer">Dismiss</button></div>}
      <EmployeeCheckInModal isOpen={isCheckInOpen} authToken={authToken} employee={leadEmployee} dateLabel={formatShortDate(attendanceDate || effectiveToday)} onClose={() => setIsCheckInOpen(false)} onSubmitCheckIn={handleCheckIn} />

      {normalizedQuery !== '' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#E4E1E0] bg-white px-4 py-2.5">
          <p className="text-[12px] text-[#52524E]">
            Filtering Team Lead dashboard by{' '}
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

      {/* 2. Dashboard KPI Cards */}
      <section
        aria-label="Team Lead key performance indicators"
        className="grid grid-cols-1 min-[360px]:grid-cols-2 xl:grid-cols-5 gap-[16px]"
      >
        <KpiCard
          title="Team Members"
          value={kpiMetrics.teamMembers.value}
          subtitle={kpiMetrics.teamMembers.note}
          tone="blue"
          icon={<IconEmployees className="w-[18px] h-[18px]" />}
          onClick={() => onNavigate('teams')}
        />
        <KpiCard
          title="My Pending Tasks"
          value={kpiMetrics.myPendingTasks.value}
          subtitle={kpiMetrics.myPendingTasks.note}
          tone="lavender"
          icon={<IconTasks className="w-[18px] h-[18px]" />}
          onClick={() => onNavigate('my-tasks')}
        />
        <KpiCard
          title="Active Team Tasks"
          value={kpiMetrics.activeTeamTasks.value}
          subtitle={kpiMetrics.activeTeamTasks.note}
          tone="yellow"
          icon={<IconCheckCircle className="w-[18px] h-[18px]" />}
          onClick={() => onNavigate('tasks')}
        />
        <KpiCard
          title="Pending Reviews"
          value={kpiMetrics.pendingReviews.value}
          subtitle={kpiMetrics.pendingReviews.note}
          tone="beige"
          icon={<IconReviews className="w-[18px] h-[18px]" />}
          onClick={() => onNavigate('reviews-reports')}
        />
        <KpiCard
          title="Pending Work Requests"
          value={kpiMetrics.pendingWorkRequests.value}
          subtitle={kpiMetrics.pendingWorkRequests.note}
          tone="yellow"
          icon={<IconTasks className="w-[18px] h-[18px]" />}
          onClick={() => onNavigate('projects-clients')}
        />
      </section>

      {/* 3 & 4. Team Task Progress + Team Attendance Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-[16px]">
        <div className="lg:col-span-7 xl:col-span-8 min-w-0">
          <DashboardPanel
            title="Team Task Progress"
            subtitle={`${progressStats.total} scoped tasks · ${progressStats.completionPct}% completed`}
            action={
              <div
                role="group"
                aria-label="Team task period filter"
                className="inline-flex rounded-[24px] border border-[#E4E1E0] bg-[#F8F8F6] p-0.5"
              >
                {PERIOD_OPTIONS.map((opt) => {
                  const active = taskPeriod === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setTaskPeriod(opt.id)}
                      className={[
                        'h-[28px] rounded-[8px] px-2.5 text-[11px] font-medium transition-colors cursor-pointer',
                        active
                          ? 'bg-[#292929] text-white'
                          : 'text-[#52524E] hover:text-[#292929]',
                      ].join(' ')}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            }
          >
            {/* Stacked Overview Bar */}
            <div className="space-y-4">
              <div>
                <div className="mb-2 flex items-center justify-between text-[12px]">
                  <span className="font-medium text-[#52524E]">
                    Stage Distribution ({PERIOD_OPTIONS.find((p) => p.id === taskPeriod)?.label})
                  </span>
                  <span className="font-semibold text-[#292929]">
                    {progressStats.total} Total Tasks
                  </span>
                </div>
                <div className="flex h-[12px] w-full overflow-hidden rounded-full bg-[#E4E1E0]/75">
                  {progressStats.buckets.map((b) => {
                    const widthPct =
                      progressStats.total > 0
                        ? (b.count / progressStats.total) * 100
                        : 0;
                    if (widthPct <= 0) return null;
                    return (
                      <div
                        key={b.key}
                        style={{ width: `${widthPct}%` }}
                        title={`${b.label}: ${b.count}`}
                        className={`${b.barColor} transition-all duration-300`}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Individual Category Progress Rows */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {progressStats.buckets.map((b) => {
                  const pct =
                    progressStats.total > 0
                      ? Math.round((b.count / progressStats.total) * 100)
                      : 0;
                  return (
                    <div
                      key={b.key}
                      className="rounded-[12px] border border-[#E4E1E0] bg-[#F8F8F6]/70 p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 text-[12px]">
                        <span className="flex items-center gap-2 font-medium text-[#292929]">
                          <span
                            aria-hidden="true"
                            className={`h-2.5 w-2.5 rounded-full ${b.barColor}`}
                          />
                          <span>{b.label}</span>
                        </span>
                        <span className="font-semibold text-[#292929]">
                          {b.count} <span className="text-[11px] font-normal text-[#666662]">({pct}%)</span>
                        </span>
                      </div>
                      <div className="h-[6px] w-full overflow-hidden rounded-full bg-[#E4E1E0]/80">
                        <div
                          style={{ width: `${pct}%` }}
                          className={`h-full rounded-full ${b.barColor} transition-all duration-300`}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </DashboardPanel>
        </div>

        <div className="lg:col-span-5 xl:col-span-4 min-w-0">
          <AttendanceDistributionCard
            records={teamAttendance.records}
            summary={teamAttendance.summary}
            onNavigateAttendance={() => onNavigate('attendance')}
          />
        </div>
      </div>

      {/* 5 & 6. Needs Your Review + Daily Reports Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-[16px]">
        <div className="lg:col-span-7 xl:col-span-8 min-w-0">
          <DashboardPanel
            title="Needs Your Review"
            subtitle="Recent employee deliverables awaiting Team Lead approval"
            action={
              <button
                type="button"
                onClick={() => onNavigate('reviews-reports')}
                className="inline-flex h-[32px] items-center gap-1.5 rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
              >
                <span>Task Reviews</span>
                <IconArrowRight className="w-[13px] h-[13px]" />
              </button>
            }
          >
            {needsReviewItems.length === 0 ? (
              <p className="py-6 text-center text-[12px] text-[#666662]">
                No pending team submissions require review right now.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {needsReviewItems.map((item) => (
                  <li
                    key={item.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6]/70 p-3.5"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-semibold text-[#6E6E6B]">
                          {item.taskId}
                        </span>
                        <StatusBadge label={item.reviewStatus} />
                      </div>
                      <p className="mt-1 truncate text-[13px] font-semibold text-[#292929]">
                        {item.title}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#666662]">
                        Submitted by <strong className="font-medium text-[#292929]">{item.employeeName || 'Team Member'}</strong> · {item.submittedAt}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        onNavigate('reviews-reports', { openReviewTaskId: item.taskId })
                      }
                      className="inline-flex h-[32px] shrink-0 items-center gap-1.5 rounded-[8px] bg-[#292929] px-3.5 text-[11px] font-medium text-white hover:bg-[#3A3A3A] cursor-pointer self-start sm:self-center"
                    >
                      <span>Review</span>
                      <IconArrowRight className="w-[12px] h-[12px] text-[#F5D66F]" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </DashboardPanel>
        </div>

        <div className="lg:col-span-5 xl:col-span-4 min-w-0">
          <DashboardPanel
            title="Daily Reports Summary"
            subtitle={`Team report compliance · ${formatShortDate(effectiveToday)}`}
            action={
              <button
                type="button"
                onClick={() => onNavigate('daily-reports')}
                className="inline-flex h-[32px] items-center gap-1.5 rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
              >
                <span>View Reports</span>
                <IconArrowRight className="w-[13px] h-[13px]" />
              </button>
            }
          >
            <div className="space-y-3.5">
              <div className="rounded-[12px] border border-[#E4E1E0] bg-[#F8F8F6] p-3 space-y-2">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="font-medium text-[#52524E]">
                    Submitted: <strong className="text-[#292929]">{dailyReportSummary.submitted}</strong> / {dailyReportSummary.total}
                  </span>
                  <span className="font-semibold text-[#292929]">
                    {dailyReportSummary.pending} Pending
                  </span>
                </div>
                <ProgressBar
                  value={dailyReportSummary.pct}
                  label="Team daily work report completion"
                />
              </div>

              <ul className="divide-y divide-[#E4E1E0]/75 text-[12px]">
                {dailyReportSummary.reports.map((rep) => (
                  <li key={rep.id} className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-[#292929]">{rep.employeeName}</p>
                      <p className="truncate text-[10px] text-[#8A8A85]">
                        {rep.reportStatus === 'Submitted' && rep.submissionTime !== '—'
                          ? `Submitted ${rep.submissionTime}`
                          : 'Awaiting 7:00 PM submission'}
                      </p>
                    </div>
                    <StatusBadge label={rep.reportStatus} />
                  </li>
                ))}
              </ul>
            </div>
          </DashboardPanel>
        </div>
      </div>

      {/* 7 & 8. Upcoming Team Deadlines + Scheduled Meetings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-[16px]">
        <div className="lg:col-span-7 xl:col-span-8 min-w-0">
          <DashboardPanel
            title="Upcoming Task Deadlines"
            subtitle="Active deliverables across your team schedule"
            action={
              <button
                type="button"
                onClick={() => onNavigate('tasks')}
                className="inline-flex h-[32px] items-center gap-1.5 rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
              >
                <span>Team Tasks</span>
                <IconArrowRight className="w-[13px] h-[13px]" />
              </button>
            }
          >
            {upcomingDeadlines.length === 0 ? (
              <p className="py-6 text-center text-[12px] text-[#666662]">
                No upcoming active tasks match your filter.
              </p>
            ) : (
              <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
                <table className="w-full min-w-[520px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-[#E4E1E0] text-[11px] font-medium text-[#6E6E6B]">
                      <th className="py-2 pr-3">Task</th>
                      <th className="py-2 px-3">Assignee</th>
                      <th className="py-2 px-3">Priority</th>
                      <th className="py-2 px-3">Due Date</th>
                      <th className="py-2 pl-3 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E1E0]/75 text-[12px]">
                    {upcomingDeadlines.map((task) => (
                      <tr key={task.id} className="h-[46px] hover:bg-[#F8F8F6] transition-colors">
                        <td className="py-2 pr-3 font-medium text-[#292929] max-w-[220px]">
                          <span className="line-clamp-1">{task.title}</span>
                        </td>
                        <td className="py-2 px-3 text-[#52524E] whitespace-nowrap">
                          {task.assignedEmployee || 'Unassigned'}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <StatusBadge label={task.priority} />
                        </td>
                        <td className="py-2 px-3 text-[#52524E] whitespace-nowrap">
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
            )}
          </DashboardPanel>
        </div>

        <div className="lg:col-span-5 xl:col-span-4 min-w-0">
          <DashboardPanel
            title="Upcoming Meetings"
            subtitle="Team & client sessions on your calendar"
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
            {teamMeetings.length === 0 ? (
              <p className="py-6 text-center text-[12px] text-[#666662]">
                No scheduled meetings match your current filter.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {teamMeetings.map((meeting) => {
                  const typeMeta =
                    MEETING_TYPE_META[meeting.type] || MEETING_TYPE_META.Internal;
                  return (
                    <li key={meeting.id}>
                      <button
                        type="button"
                        onClick={() => onNavigate('meetings')}
                        className="flex w-full items-start justify-between gap-2.5 rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6]/70 p-3 text-left hover:border-[#292929] hover:bg-[#F8F8F6] transition-colors cursor-pointer"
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

      {/* Top Performers Podium & Leaderboard */}
      <TopPerformersPodiumPanel authToken={authToken} />
    </div>
  );
}

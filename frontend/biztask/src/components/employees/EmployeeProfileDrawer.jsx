import { useEffect, useMemo, useRef, useState } from 'react';
import { addDaysToDateStr, getTodayDateStr } from '../../utils/dateTime';
import {
  formatAttendanceDate,
  resolveAttendanceRecord,
} from '../../data/attendanceData';
import {
  canModifyEmployeeAccount,
  getEmployeeMonthAttendance,
  isProtectedAccount,
} from '../../data/employeeManagementData';
import {
  computeEmployeePerformance,
  getTasksForEmployee,
  PERFORMANCE_PERIODS,
} from '../../data/employeePerformanceHelper';
import { getDefaultTaskProgress, isTaskOverdue } from '../../data/taskManagementData';
import ProgressBar from '../dashboard/ProgressBar';
import StatusBadge from '../dashboard/StatusBadge';
import {
  IconArrowRight,
  IconClose,
  IconContentCalendar,
  IconEdit,
  IconLock,
} from '../icons/NavIcons';
import DailyReportDetailsDrawer from '../reviews/DailyReportDetailsDrawer';
import AttendanceCalendarPopover from './AttendanceCalendarPopover';
import EmployeeAvatar from './EmployeeAvatar';
import EmployeePerformanceGraph from './EmployeePerformanceGraph';

const ADMIN_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'performance', label: 'Performance' },
  { id: 'attendance', label: 'Attendance' },
  { id: 'activity', label: 'Activity' },
];

const TEAM_LEAD_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'performance', label: 'Performance' },
  { id: 'attendance', label: 'Attendance' },
  { id: 'daily-reports', label: 'Daily Reports' },
];

function formatDate(dateStr) {
  if (!dateStr) return '—';
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

/**
 * Right-side Employee Profile Drawer with Overview, Performance, Attendance, and Activity tabs.
 */
export default function EmployeeProfileDrawer({
  employee,
  tasks = [],
  submittedReportsByKey = {},
  attendanceRecords = {},
  actorRole,
  onClose,
  onEdit,
  onOpenTeamTask = null,
  onAssignTaskToEmployee = null,
}) {
  if (!employee) return null;
  return (
    <EmployeeProfileDrawerContent
      key={employee.id}
      employee={employee}
      tasks={tasks}
      attendanceRecords={attendanceRecords}
      actorRole={actorRole}
      onClose={onClose}
      onEdit={onEdit}
      onOpenTeamTask={onOpenTeamTask}
      onAssignTaskToEmployee={onAssignTaskToEmployee}
    />
  );
}

function EmployeeProfileDrawerContent({
  employee,
  tasks,
  attendanceRecords,
  actorRole,
  onClose,
  onEdit,
  onOpenTeamTask,
  onAssignTaskToEmployee,
}) {
  const isTeamLeadMode = actorRole === 'team_lead';
  const tabs = isTeamLeadMode ? TEAM_LEAD_TABS : ADMIN_TABS;

  const [activeTab, setActiveTab] = useState('overview');
  const [selectedPerfPeriod, setSelectedPerfPeriod] = useState(null); // null | 'week' | 'month' | 'year'
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [isCalendarHovered, setIsCalendarHovered] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState({ year: 2026, monthIndex: 11 });
  const [selectedReport, setSelectedReport] = useState(null);
  const [leadNotesByReportId, setLeadNotesByReportId] = useState({});
  const calendarAnchorRef = useRef(null);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        if (selectedReport) {
          setSelectedReport(null);
        } else if (isCalendarOpen) {
          setIsCalendarOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, isCalendarOpen, selectedReport]);

  useEffect(() => {
    if (!isCalendarOpen) return undefined;
    const handleOutsideClick = (event) => {
      if (
        calendarAnchorRef.current &&
        !calendarAnchorRef.current.contains(event.target)
      ) {
        setIsCalendarOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isCalendarOpen]);

  const att = useMemo(
    () => getEmployeeMonthAttendance(employee, calendarMonth.year, calendarMonth.monthIndex),
    [employee, calendarMonth.year, calendarMonth.monthIndex],
  );

  const overallPerformance = useMemo(
    () => computeEmployeePerformance(employee, tasks, null),
    [employee, tasks],
  );

  const periodPerformance = useMemo(
    () => computeEmployeePerformance(employee, tasks, selectedPerfPeriod),
    [employee, tasks, selectedPerfPeriod],
  );

  const todayDateStr = getTodayDateStr();

  const todayAttendance = useMemo(
    () =>
      resolveAttendanceRecord(
        employee,
        todayDateStr,
        attendanceRecords,
      ),
    [employee, todayDateStr, attendanceRecords],
  );

  const employeeTasksList = useMemo(
    () => getTasksForEmployee(employee, tasks),
    [employee, tasks],
  );

  const employeeDailyReports = useMemo(() => {
    if (!isTeamLeadMode) return [];
    return Object.values(submittedReportsByKey)
      .filter((report) => report.employeeId === employee.id && report.submittedAt)
      .sort((a, b) => String(b.submittedAt).localeCompare(String(a.submittedAt)))
      .slice(0, 3)
      .map((report) => ({ ...report, reportStatus: report.status || 'Submitted' }));
  }, [isTeamLeadMode, employee, submittedReportsByKey]);

  const canEdit = canModifyEmployeeAccount(actorRole, employee, 'edit');
  const isProtected = isProtectedAccount(employee);
  const overviewMetrics = overallPerformance.metrics;
  const metrics = periodPerformance.metrics;
  const completionRate = metrics.completionRate;

  const attTotal = att.present + att.absent + att.leave + att.halfDay + att.wfh;
  const attWorking = att.present + att.wfh + att.halfDay;
  const attRate = attTotal > 0 ? Math.round((attWorking / attTotal) * 1000) / 10 : 0;

  const canPrevMonth =
    calendarMonth.year > 2026 || (calendarMonth.year === 2026 && calendarMonth.monthIndex > 6);
  const canNextMonth =
    calendarMonth.year < 2026 || (calendarMonth.year === 2026 && calendarMonth.monthIndex < 11);

  const handlePrevMonth = () => {
    if (!canPrevMonth) return;
    setCalendarMonth((prev) =>
      prev.monthIndex === 0
        ? { year: prev.year - 1, monthIndex: 11 }
        : { year: prev.year, monthIndex: prev.monthIndex - 1 },
    );
  };

  const handleNextMonth = () => {
    if (!canNextMonth) return;
    setCalendarMonth((prev) =>
      prev.monthIndex === 11
        ? { year: prev.year + 1, monthIndex: 0 }
        : { year: prev.year, monthIndex: prev.monthIndex + 1 },
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={`Employee profile for ${employee.fullName}`}
    >
      <div onClick={onClose} className="fixed inset-0 bg-black/40" />

      <div className="relative z-10 flex h-full w-full sm:max-w-[600px] flex-col bg-white border-l border-[#E4E1E0]">
        {/* Header */}
        <div className="flex h-[68px] shrink-0 items-center justify-between gap-3 border-b border-[#E4E1E0] px-5">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[12px] font-semibold text-[#6E6E6B]">{employee.id}</span>
            <StatusBadge label={employee.role} />
            <StatusBadge label={employee.status} />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {canEdit ? (
              <button
                type="button"
                onClick={() => onEdit(employee)}
                className="inline-flex h-[34px] items-center gap-1.5 rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
              >
                <IconEdit className="w-[14px] h-[14px]" />
                <span>Edit</span>
              </button>
            ) : (
              isProtected && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#F8F8F6] border border-[#E4E1E0] px-2.5 py-1 text-[11px] font-medium text-[#52524E]">
                  <IconLock />
                  <span>Protected Account</span>
                </span>
              )
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close employee profile"
              className="flex h-9 w-9 items-center justify-center rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] text-[#292929] hover:bg-[#E4E1E0] cursor-pointer"
            >
              <IconClose />
            </button>
          </div>
        </div>

        {/* Profile Summary Banner */}
        <div className="border-b border-[#E4E1E0] bg-[#F8F8F6] px-5 py-4">
          <div className="flex items-center gap-3.5">
            <EmployeeAvatar
              name={employee.fullName}
              initials={employee.initials}
              avatarUrl={employee.avatarUrl}
              size="lg"
            />
            <div className="min-w-0">
              <h2 className="truncate text-[17px] font-semibold text-[#292929]">
                {employee.fullName}
              </h2>
              <p className="text-[12px] font-medium text-[#52524E]">
                {employee.designation} · {employee.department}
              </p>
              <p className="mt-0.5 text-[11px] text-[#666662]">
                Team: <strong className="text-[#292929]">{employee.teamName}</strong> · Joined{' '}
                {formatDate(employee.joiningDate)}
              </p>
            </div>
          </div>

          {/* Profile Tabs */}
          <div
            role="tablist"
            aria-label="Employee profile sections"
            className="mt-4 flex flex-wrap gap-1.5"
          >
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setActiveTab(tab.id);
                    if (tab.id !== 'attendance') {
                      setIsCalendarOpen(false);
                    }
                  }}
                  className={[
                    'h-[34px] rounded-[8px] px-3.5 text-[12px] font-medium transition-colors duration-150 cursor-pointer',
                    active
                      ? 'bg-[#292929] text-[#F5D66F]'
                      : 'border border-[#E4E1E0] bg-white text-[#52524E] hover:text-[#292929]',
                  ].join(' ')}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {activeTab === 'overview' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-[14px] border border-[#E4E1E0] p-3.5">
                  <span className="block text-[11px] font-medium text-[#6E6E6B]">Email</span>
                  <p className="mt-1 text-[13px] font-medium text-[#292929] break-all">
                    {employee.email}
                  </p>
                </div>
                <div className="rounded-[14px] border border-[#E4E1E0] p-3.5">
                  <span className="block text-[11px] font-medium text-[#6E6E6B]">Contact Number</span>
                  <p className="mt-1 text-[13px] font-medium text-[#292929]">
                    {employee.contactNumber}
                  </p>
                </div>
                <div className="rounded-[14px] border border-[#E4E1E0] p-3.5">
                  <span className="block text-[11px] font-medium text-[#6E6E6B]">Reporting Manager</span>
                  <p className="mt-1 text-[13px] font-medium text-[#292929]">
                    {employee.reportingManagerName || 'Executive Board'}
                  </p>
                </div>
                <div className="rounded-[14px] border border-[#E4E1E0] p-3.5">
                  <span className="block text-[11px] font-medium text-[#6E6E6B]">Department &amp; Team</span>
                  <p className="mt-1 text-[13px] font-medium text-[#292929]">
                    {employee.department} · {employee.teamName}
                  </p>
                </div>
              </div>

              <div>
                <h3 className="text-[14px] font-semibold text-[#292929]">
                  Assigned Responsibilities
                </h3>
                {employee.responsibilities?.length > 0 ? (
                  <ul className="mt-2 space-y-2">
                    {employee.responsibilities.map((item, idx) => (
                      <li
                        key={idx}
                        className="rounded-[12px] border border-[#E4E1E0] bg-[#F8F8F6] px-3.5 py-2.5 text-[12px] text-[#292929]"
                      >
                        {item}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-[12px] text-[#666662]">
                    No responsibilities documented yet.
                  </p>
                )}
              </div>

              <div className="rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] p-4">
                <span className="block text-[12px] font-semibold text-[#292929]">
                  Task Summary
                </span>
                <p className="mt-1 text-[12px] text-[#52524E]">
                  {overviewMetrics.completed} completed out of {overviewMetrics.totalAssigned} assigned tasks ({overviewMetrics.pending} pending, {overviewMetrics.overdue} overdue).
                </p>
              </div>
            </div>
          )}

          {activeTab === 'tasks' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-4 py-3">
                <div>
                  <span className="block text-[11px] font-medium text-[#666662]">
                    Current Workload
                  </span>
                  <p className="mt-0.5 text-[13px] font-semibold text-[#292929]">
                    {employeeTasksList.filter((t) => t.status !== 'Completed').length} active ·{' '}
                    {employeeTasksList.filter((t) => t.status === 'Completed').length} completed
                  </p>
                </div>

                {onAssignTaskToEmployee && (
                  <button
                    type="button"
                    onClick={() => onAssignTaskToEmployee(employee)}
                    className="h-[32px] rounded-[8px] bg-[#292929] px-3.5 text-[11px] font-medium text-white hover:bg-[#3A3A3A] cursor-pointer"
                  >
                    + Assign Task
                  </button>
                )}
              </div>

              {employeeTasksList.length === 0 ? (
                <p className="py-6 text-center text-[12px] text-[#666662]">
                  No tasks currently assigned to {employee.fullName}.
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {employeeTasksList.map((t) => {
                    const overdue = isTaskOverdue(t);
                    const prog = getDefaultTaskProgress(t);
                    return (
                      <li
                        key={t.id}
                        className={[
                          'rounded-[14px] border p-3.5 space-y-2',
                          overdue
                            ? 'border-[#E9C1C1] bg-[#FBE4E4]/20'
                            : 'border-[#E4E1E0] bg-white',
                        ].join(' ')}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] font-semibold text-[#6E6E6B]">
                              {t.id}
                            </span>
                            <StatusBadge label={t.priority} />
                            {overdue && <StatusBadge label="Overdue" />}
                          </div>
                          <StatusBadge label={t.status} />
                        </div>

                        <p className="text-[13px] font-semibold text-[#292929]">{t.title}</p>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#666662]">
                          <span>
                            Due{' '}
                            <strong className={overdue ? 'text-[#8E2A2A]' : 'text-[#292929]'}>
                              {formatDate(t.dueDate)}
                            </strong>{' '}
                            · {prog}% progress
                          </span>

                          {onOpenTeamTask && (
                            <button
                              type="button"
                              onClick={() => onOpenTeamTask(t.id)}
                              className="inline-flex items-center gap-1 font-semibold text-[#292929] hover:underline cursor-pointer"
                            >
                              <span>Open in Team Tasks</span>
                              <IconArrowRight className="w-[12px] h-[12px]" />
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {activeTab === 'performance' && (
            <div className="space-y-4">
              {/* Performance Overview Header with Week / Month / Year Pills */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-[14px] font-semibold text-[#292929]">
                    Performance Overview
                  </h3>
                  <p className="text-[11px] text-[#666662]">
                    {periodPerformance.dateRangeLabel}
                  </p>
                </div>

                <div
                  role="group"
                  aria-label="Performance period filter"
                  className="inline-flex items-center gap-1.5"
                >
                  {PERFORMANCE_PERIODS.map((periodOpt) => {
                    const isSelected = selectedPerfPeriod === periodOpt.id;
                    return (
                      <button
                        key={periodOpt.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() =>
                          setSelectedPerfPeriod((prev) =>
                            prev === periodOpt.id ? null : periodOpt.id,
                          )
                        }
                        className={[
                          'h-[28px] rounded-[8px] px-3 text-[11px] font-medium transition-colors duration-150 cursor-pointer',
                          isSelected
                            ? 'bg-[#292929] text-[#F5D66F]'
                            : 'border border-[#E4E1E0] bg-white text-[#52524E] hover:border-[#292929] hover:text-[#292929]',
                        ].join(' ')}
                      >
                        {periodOpt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Subtle Expand / Collapse Graph Container */}
              <div
                className={[
                  'grid transition-[grid-template-rows,opacity] duration-200 ease-out',
                  selectedPerfPeriod
                    ? 'grid-rows-[1fr] opacity-100'
                    : 'grid-rows-[0fr] opacity-0 pointer-events-none',
                ].join(' ')}
                aria-hidden={!selectedPerfPeriod}
              >
                <div className="overflow-hidden">
                  {selectedPerfPeriod && (
                    <EmployeePerformanceGraph
                      title={periodPerformance.graphTitle}
                      dateRangeLabel={periodPerformance.dateRangeLabel}
                      series={periodPerformance.series}
                      onClose={() => setSelectedPerfPeriod(null)}
                    />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-[14px] border border-[#B8C9DA] bg-[#CBD9E6] p-4">
                  <span className="block text-[12px] font-semibold text-[#292929]">Total Assigned</span>
                  <span className="mt-1.5 block text-[26px] font-bold text-[#292929]">
                    {metrics.totalAssigned}
                  </span>
                </div>
                <div className="rounded-[14px] border border-[#D5C5DB] bg-[#E5D9E9] p-4">
                  <span className="block text-[12px] font-semibold text-[#292929]">Completed Tasks</span>
                  <span className="mt-1.5 block text-[26px] font-bold text-[#292929]">
                    {metrics.completed}
                  </span>
                </div>
                <div className="rounded-[14px] border border-[#E7C658] bg-[#F5D66F] p-4">
                  <span className="block text-[12px] font-semibold text-[#292929]">Pending Tasks</span>
                  <span className="mt-1.5 block text-[26px] font-bold text-[#292929]">
                    {metrics.pending}
                  </span>
                </div>
                <div className="rounded-[14px] border border-[#D7CCB1] bg-[#E7DDC5] p-4">
                  <span className="block text-[12px] font-semibold text-[#292929]">Overdue Tasks</span>
                  <span className="mt-1.5 block text-[26px] font-bold text-[#292929]">
                    {metrics.overdue}
                  </span>
                </div>
              </div>

              <div className="rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] p-4">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[13px] font-semibold text-[#292929]">
                    Task Completion Rate
                  </span>
                  <span className="text-[14px] font-bold text-[#292929]">
                    {completionRate}%
                  </span>
                </div>
                <ProgressBar value={completionRate} label="Task completion rate" />
                <p className="mt-2 text-[11px] text-[#666662]">
                  Calculated directly from assigned ({metrics.totalAssigned}) and completed ({metrics.completed}) task counts.
                </p>
              </div>
            </div>
          )}

          {activeTab === 'attendance' && (
            <div className="space-y-4">
              {isTeamLeadMode && (
                <div className="flex items-center justify-between gap-2 rounded-[14px] border border-[#E4E1E0] bg-white px-4 py-3">
                  <div>
                    <span className="block text-[11px] font-medium text-[#666662]">
                      Today&rsquo;s Attendance Status
                    </span>
                    <span className="text-[12px] font-medium text-[#292929]">
                      {formatAttendanceDate(todayDateStr)}
                    </span>
                  </div>
                  <StatusBadge label={todayAttendance.status} />
                </div>
              )}

              <div className="relative rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="block text-[11px] font-medium text-[#666662]">
                      {att.monthLabel} Attendance Rate
                    </span>
                    <span className="mt-0.5 block text-[24px] font-bold text-[#292929]">
                      {attRate}%
                    </span>
                  </div>

                  <div className="flex flex-col items-end gap-1.5">
                    <div ref={calendarAnchorRef} className="relative">
                      <button
                        type="button"
                        onClick={() => {
                          setIsCalendarOpen((prev) => !prev);
                          setIsCalendarHovered(false);
                        }}
                        onMouseEnter={() => setIsCalendarHovered(true)}
                        onMouseLeave={() => setIsCalendarHovered(false)}
                        onFocus={() => setIsCalendarHovered(true)}
                        onBlur={() => setIsCalendarHovered(false)}
                        aria-label="View Attendance Calendar"
                        aria-expanded={isCalendarOpen}
                        aria-haspopup="dialog"
                        className={[
                          'flex h-7 w-7 items-center justify-center rounded-[8px] border transition-colors duration-150 cursor-pointer',
                          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#292929]',
                          isCalendarOpen
                            ? 'border-[#292929] bg-[#292929] text-[#F5D66F]'
                            : 'border-[#E4E1E0] bg-white text-[#292929] hover:border-[#292929]',
                        ].join(' ')}
                      >
                        <IconContentCalendar className="w-[15px] h-[15px]" />
                      </button>

                      {isCalendarHovered && !isCalendarOpen && (
                        <div
                          role="tooltip"
                          className="pointer-events-none absolute right-0 bottom-[calc(100%+6px)] z-40 whitespace-nowrap rounded-[8px] bg-[#292929] px-2.5 py-1 text-[10px] font-medium text-white shadow-sm"
                        >
                          View Attendance Calendar
                        </div>
                      )}

                      {isCalendarOpen && (
                        <AttendanceCalendarPopover
                          year={calendarMonth.year}
                          monthIndex={calendarMonth.monthIndex}
                          monthData={att}
                          canPrev={canPrevMonth}
                          canNext={canNextMonth}
                          onPrevMonth={handlePrevMonth}
                          onNextMonth={handleNextMonth}
                        />
                      )}
                    </div>

                    <span className="text-[12px] font-medium text-[#52524E]">
                      {attWorking} of {attTotal} logged days
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {[
                  { label: 'Present', count: att.present, bg: 'bg-[#E4E1E0]/75' },
                  { label: 'WFH', count: att.wfh, bg: 'bg-[#CBD9E6]/75' },
                  { label: 'Half-Day', count: att.halfDay, bg: 'bg-[#F5D66F]/65' },
                  { label: 'Leave', count: att.leave, bg: 'bg-[#E5D9E9]/80' },
                  { label: 'Absent', count: att.absent, bg: 'bg-[#E7DDC5]/80' },
                ].map((item) => (
                  <div
                    key={item.label}
                    className={`rounded-[14px] border border-[#E4E1E0] ${item.bg} p-3.5`}
                  >
                    <span className="block text-[11px] font-medium text-[#52524E]">
                      {item.label}
                    </span>
                    <span className="mt-1 block text-[20px] font-bold text-[#292929]">
                      {item.count}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'daily-reports' && (
            <div className="space-y-3">
              <h3 className="text-[14px] font-semibold text-[#292929]">
                Submitted &amp; Recent Daily Reports
              </h3>
              {employeeDailyReports.length === 0 ? (
                <p className="py-6 text-center text-[12px] text-[#666662]">
                  No daily work report records available for recent working days.
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {employeeDailyReports.map((rep) => (
                    <li
                      key={rep.id}
                      className="rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6]/70 p-3.5 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-[13px] font-semibold text-[#292929]">
                            {formatAttendanceDate(rep.reportDate)}
                          </p>
                          <p className="text-[11px] text-[#666662]">
                            {rep.reportStatus === 'Submitted'
                              ? `Submitted at ${rep.submissionTime} · ${rep.completedTaskCount} completed tasks`
                              : rep.progressUpdates}
                          </p>
                        </div>
                        <StatusBadge label={rep.reportStatus} />
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#E4E1E0]/75">
                        <span className="truncate text-[11px] text-[#52524E]">
                          {rep.workInProgress}
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedReport(rep)}
                          className="inline-flex h-[28px] shrink-0 items-center gap-1 rounded-[8px] border border-[#E4E1E0] bg-white px-3 text-[11px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
                        >
                          <span>View Report</span>
                          <IconArrowRight className="w-[11px] h-[11px]" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {activeTab === 'activity' && (
            <div>
              <h3 className="text-[14px] font-semibold text-[#292929]">
                Recent Submissions &amp; Work Activity
              </h3>
              {employee.recentActivity?.length > 0 ? (
                <ol className="mt-3 space-y-3">
                  {employee.recentActivity.map((act, idx) => (
                    <li key={act.id} className="relative flex items-start gap-3">
                      {idx !== employee.recentActivity.length - 1 && (
                        <span
                          aria-hidden="true"
                          className="absolute left-[6px] top-4 bottom-[-12px] w-[1px] bg-[#E4E1E0]"
                        />
                      )}
                      <span
                        aria-hidden="true"
                        className="mt-1.5 h-[13px] w-[13px] shrink-0 rounded-full bg-[#292929]"
                      />
                      <div className="min-w-0">
                        <p className="text-[12px] font-semibold text-[#292929]">{act.title}</p>
                        <p className="text-[12px] text-[#52524E]">{act.detail}</p>
                        <span className="mt-0.5 block text-[10px] text-[#8A8A85]">
                          {act.timestamp}
                        </span>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="mt-3 text-[12px] text-[#666662]">
                  No recent activity recorded for this employee yet.
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      <DailyReportDetailsDrawer
        report={selectedReport}
        savedLeadNote={selectedReport ? leadNotesByReportId[selectedReport.id] || '' : ''}
        onSaveLeadNote={(reportId, note) =>
          setLeadNotesByReportId((prev) => ({ ...prev, [reportId]: note }))
        }
        onClose={() => setSelectedReport(null)}
      />
    </div>
  );
}

import { useMemo, useState } from 'react';
import ToastNotification from '../components/ui/ToastNotification';
import KpiCard from '../components/dashboard/KpiCard';
import ProgressBar from '../components/dashboard/ProgressBar';
import StatusBadge from '../components/dashboard/StatusBadge';
import EmployeeAvatar from '../components/employees/EmployeeAvatar';
import EmployeeProfileDrawer from '../components/employees/EmployeeProfileDrawer';
import {
  IconAttendance,
  IconCheckCircle,
  IconEmployees,
  IconEye,
  IconFilter,
  IconKanban,
  IconList,
  IconPlus,
  IconSearch,
  IconTasks,
} from '../components/icons/NavIcons';
import TeamTaskAssignmentDrawer from '../components/tasks/TeamTaskAssignmentDrawer';
import { updateTask as updateTaskApi } from '../services/taskService';
import {
  ATTENDANCE_REFERENCE_TODAY,
  ATTENDANCE_STATUS_OPTIONS,
  resolveAttendanceRecord,
} from '../data/attendanceData';
import {
  getEmployeeActiveTaskCount,
  getScopedTeamTasks,
} from '../data/taskManagementData';

function formatTimestampNow() {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date());
}

function resolveTaskAssigneeEmployeeId(task, employees) {
  const rawAssignee = task?.assignedEmployee;
  const directId = task?.assignedEmployeeId || task?.assigneeEmployeeId || rawAssignee?.id;
  if (directId && employees.some((employee) => String(employee.id) === String(directId))) {
    return String(directId);
  }
  const assignedValue = typeof rawAssignee === 'string' ? rawAssignee.trim() : '';
  if (!assignedValue) return '';
  const byEmployeeId = employees.find((employee) => String(employee.id) === assignedValue);
  if (byEmployeeId) return String(byEmployeeId.id);
  const normalizedName = assignedValue.toLocaleLowerCase();
  const byName = employees.find((employee) => String(employee.fullName || '').trim().toLocaleLowerCase() === normalizedName);
  return byName ? String(byName.id) : '';
}

function isCompletedTask(task) {
  return String(task?.status || '').trim().toLocaleLowerCase() === 'completed';
}

/**
 * Portal 03 — Team Lead My Team Module (Task 3.4).
 * Displays only employees in the Team Lead's authorized teams, factual task workload,
 * live attendance badges, and reuses EmployeeProfileDrawer & TeamTaskAssignmentDrawer
 * without exposing admin-only account/role/credential controls.
 */
export default function MyTeamPage({
  role,
  user,
  authToken = '',
  teams = [],
  employees = [],
  tasks = [],
  attendanceRecords = {},
  onTasksChange,
  onOpenTeamTask,
  onLogActivity,
}) {
  const leadEmployeeId = user?.linkedEmployeeId || '';
  const userTeamId = user?.teamId;
  const leadName = user?.name || 'Team Lead';

  const [viewMode, setViewMode] = useState('cards'); // Card view selected by default
  const [searchQuery, setSearchQuery] = useState('');
  const [designationFilter, setDesignationFilter] = useState('all');
  const [attendanceFilter, setAttendanceFilter] = useState('all');
  const [availabilityFilter, setAvailabilityFilter] = useState('all');
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  const [selectedEmployeeId, setSelectedEmployeeId] = useState(null);
  const [assignState, setAssignState] = useState({
    isOpen: false,
    employee: null,
  });
  const [feedback, setFeedback] = useState(null);

  // Authorized teams led by this Team Lead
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

  const teamEmployeeIds = useMemo(
    () => new Set(employees.filter((employee) =>
      authorizedTeamIds.has(employee.teamId) ||
      employee.reportingManagerId === leadEmployeeId ||
      employee.id === leadEmployeeId,
    ).map((employee) => String(employee.id))),
    [employees, authorizedTeamIds, leadEmployeeId],
  );

  // Authorized team members enriched with live attendance & factual task counts
  const teamMembersEnriched = useMemo(() => {
    return employees
      .filter(
        (emp) =>
          authorizedTeamIds.has(emp.teamId) ||
          emp.reportingManagerId === leadEmployeeId ||
          emp.id === leadEmployeeId,
      )
      .map((emp) => {
        const att = resolveAttendanceRecord(
          emp,
          ATTENDANCE_REFERENCE_TODAY,
          attendanceRecords,
        );
        const empTasks = tasks.filter((task) => resolveTaskAssigneeEmployeeId(task, employees) === String(emp.id));
        const completedCount = empTasks.filter(isCompletedTask).length;
        const activeCount = empTasks.length - completedCount;
        const isWorkingToday =
          att.status === 'Present' || att.status === 'WFH' || att.status === 'Half-Day';

        return {
          ...emp,
          todayAttendanceStatus: att.status,
          isWorkingToday,
          activeTaskCount: activeCount,
          completedTaskCount: completedCount,
          totalAssignedTaskCount: empTasks.length,
          taskCompletionPercent: empTasks.length > 0 ? Math.round((completedCount / empTasks.length) * 100) : 0,
        };
      });
  }, [employees, authorizedTeamIds, leadEmployeeId, attendanceRecords, tasks]);

  const teamEmployeeNames = useMemo(
    () => new Set(teamMembersEnriched.map((m) => m.fullName)),
    [teamMembersEnriched],
  );

  const scopedTasks = useMemo(
    () =>
      getScopedTeamTasks(tasks, {
        leadName,
        authorizedTeamIds,
        teamEmployeeNames,
        teamEmployeeIds,
      }),
    [tasks, leadName, authorizedTeamIds, teamEmployeeNames, teamEmployeeIds],
  );

  const eligibleAssignTasks = useMemo(
    () => scopedTasks.filter((t) => !t.assignedEmployee && t.status !== 'Completed'),
    [scopedTasks],
  );

  // Summary KPIs calculated directly from shared team & task records
  const kpis = useMemo(() => {
    const memberCount = teamMembersEnriched.length;
    const presentToday = teamMembersEnriched.filter((m) => m.isWorkingToday).length;
    const activeTasks = teamMembersEnriched.reduce(
      (sum, m) => sum + m.activeTaskCount,
      0,
    );
    const totalCompleted = teamMembersEnriched.reduce((sum, member) => sum + member.completedTaskCount, 0);
    const totalTeamTasks = teamMembersEnriched.reduce((sum, member) => sum + member.totalAssignedTaskCount, 0);
    const completionRate =
      totalTeamTasks > 0 ? Math.round((totalCompleted / totalTeamTasks) * 100) : 0;

    return {
      memberCount,
      presentToday,
      activeTasks,
      completionRate,
      totalCompleted,
      totalTeamTasks,
    };
  }, [teamMembersEnriched]);

  const designations = useMemo(
    () => Array.from(new Set(teamMembersEnriched.map((m) => m.designation).filter(Boolean))),
    [teamMembersEnriched],
  );

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return teamMembersEnriched.filter((member) => {
      if (designationFilter !== 'all' && member.designation !== designationFilter) {
        return false;
      }
      if (attendanceFilter !== 'all' && member.todayAttendanceStatus !== attendanceFilter) {
        return false;
      }
      if (availabilityFilter === 'working' && !member.isWorkingToday) return false;
      if (availabilityFilter === 'light' && member.activeTaskCount > 1) return false;
      if (availabilityFilter === 'balanced' && member.activeTaskCount !== 2) return false;
      if (availabilityFilter === 'high' && member.activeTaskCount < 3) return false;

      if (q) {
        const hay = `${member.fullName} ${member.id} ${member.designation} ${member.email} ${member.teamName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    teamMembersEnriched,
    searchQuery,
    designationFilter,
    attendanceFilter,
    availabilityFilter,
  ]);

  const selectedEmployee = useMemo(
    () => teamMembersEnriched.find((m) => m.id === selectedEmployeeId) || null,
    [teamMembersEnriched, selectedEmployeeId],
  );

  const hasFilters =
    searchQuery.trim() !== '' ||
    designationFilter !== 'all' ||
    attendanceFilter !== 'all' ||
    availabilityFilter !== 'all';

  const handleClearFilters = () => {
    setSearchQuery('');
    setDesignationFilter('all');
    setAttendanceFilter('all');
    setAvailabilityFilter('all');
  };

  const handleAssignFromTeam = async (task, employee, additionalInstructions) => {
    const nowLabel = formatTimestampNow();
    try {
      if (!authToken) throw new Error('Your session has expired. Sign in again to assign tasks.');
      const updatedTask = await updateTaskApi(authToken, task.id, {
        assignedEmployee: employee.fullName,
        timeline: [
          ...(task.timeline || []),
          {
            id: `tl-${Date.now()}`,
            text: `${leadName} (Team Lead) assigned ${task.id} to ${employee.fullName}.${additionalInstructions ? ` Note: ${additionalInstructions}` : ''}`,
            timestamp: nowLabel,
          },
        ],
      });
      onTasksChange((prev) => prev.map((item) => item.id === updatedTask.id ? updatedTask : item));

      onLogActivity?.({
        module: 'Team Management',
        moduleRouteId: 'teams',
        activityType: 'Assignment & Workflow',
        actionDescription: `${leadName} delegated ${task.id} to ${employee.fullName} from My Team.`,
        relatedEntityId: task.id,
        outcome: 'Success',
        updatedValues: { assignedEmployee: employee.fullName },
      });

      setAssignState({ isOpen: false, employee: null });
      setFeedback({
        type: 'success',
        message: `${task.id} assigned to ${employee.fullName}. Employee workload updated (${getEmployeeActiveTaskCount(tasks, employee.fullName) + 1} active tasks).`,
      });
    } catch (error) {
      setFeedback({ type: 'error', message: error.message || 'Unable to assign task.' });
    }
  };

  return (
    <div className="flex flex-col gap-[16px] min-w-0">
      {/* 1. Team Header */}
      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[22px] sm:text-[24px] font-semibold leading-tight tracking-[-0.015em] text-[#292929]">
              My Team
            </h2>
            {primaryTeam && (
              <>
                <span className="inline-flex items-center rounded-full bg-[#F5D66F] px-2.5 py-0.5 text-[11px] font-semibold text-[#292929]">
                  {primaryTeam.name}
                </span>
                <StatusBadge label={primaryTeam.status} />
              </>
            )}
          </div>
          <p className="mt-1 text-[12px] text-[#666662]">
            {primaryTeam?.department || user?.department} · Authorized team directory, live attendance, and task workload.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setAssignState({ isOpen: true, employee: null })}
          className="inline-flex h-[38px] shrink-0 items-center gap-2 rounded-[8px] bg-[#292929] px-4 text-[12px] font-medium text-white hover:bg-[#3A3A3A] cursor-pointer self-start sm:self-center"
        >
          <IconPlus className="w-[15px] h-[15px] text-[#F5D66F]" />
          <span>Assign Task</span>
        </button>
      </section>

      {/* 2. Summary KPI Cards */}
      <section
        aria-label="My Team summary cards"
        className="grid grid-cols-1 min-[360px]:grid-cols-2 xl:grid-cols-4 gap-[16px]"
      >
        <KpiCard
          title="Team Members"
          value={kpis.memberCount}
          subtitle={`Across ${ledTeams.length} authorized ${ledTeams.length === 1 ? 'team' : 'teams'}`}
          tone="blue"
          icon={<IconEmployees className="w-[18px] h-[18px]" />}
          onClick={handleClearFilters}
        />
        <KpiCard
          title="Present Today"
          value={kpis.presentToday}
          subtitle="Present, WFH, or Half-Day today"
          tone="yellow"
          icon={<IconAttendance className="w-[18px] h-[18px]" />}
          onClick={() => setAvailabilityFilter('working')}
        />
        <KpiCard
          title="Active Tasks"
          value={kpis.activeTasks}
          subtitle="Assigned across team roster"
          tone="lavender"
          icon={<IconTasks className="w-[18px] h-[18px]" />}
        />
        <KpiCard
          title="Task Completion Rate"
          value={`${kpis.completionRate}%`}
          subtitle={`${kpis.totalCompleted} of ${kpis.totalTeamTasks} team tasks`}
          tone="beige"
          icon={<IconCheckCircle className="w-[18px] h-[18px]" />}
        />
      </section>

      <ToastNotification feedback={feedback} onDismiss={() => setFeedback(null)} />

      {/* 3. Search, Filters & View Toggle */}
      <section className="rounded-[16px] border border-[#E4E1E0] bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <IconSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-[14px] h-[14px] text-[#8A8A85]" />
            <input
              type="search"
              aria-label="Search team members"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search team member name, designation, email..."
              className="h-[36px] w-full rounded-[20px] border border-[#E4E1E0] bg-[#F8F8F6] pl-8 pr-3 text-[12px] text-[#292929] focus:border-[#292929] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowMobileFilters((p) => !p)}
              aria-expanded={showMobileFilters}
              className="md:hidden inline-flex h-[34px] items-center gap-1.5 rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[11px] font-medium text-[#292929] cursor-pointer"
            >
              <IconFilter className="w-[13px] h-[13px]" />
              <span>Filters</span>
            </button>

            <div
              role="group"
              aria-label="My team view switcher"
              className="inline-flex rounded-[20px] border border-[#E4E1E0] bg-[#F8F8F6] p-0.5"
            >
              <button
                type="button"
                aria-pressed={viewMode === 'cards'}
                onClick={() => setViewMode('cards')}
                className={[
                  'inline-flex h-[28px] items-center gap-1 rounded-[8px] px-2.5 text-[11px] font-medium cursor-pointer',
                  viewMode === 'cards' ? 'bg-[#292929] text-white' : 'text-[#52524E]',
                ].join(' ')}
              >
                <IconKanban className="w-[13px] h-[13px]" />
                <span>Cards</span>
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'list'}
                onClick={() => setViewMode('list')}
                className={[
                  'inline-flex h-[28px] items-center gap-1 rounded-[8px] px-2.5 text-[11px] font-medium cursor-pointer',
                  viewMode === 'list' ? 'bg-[#292929] text-white' : 'text-[#52524E]',
                ].join(' ')}
              >
                <IconList className="w-[13px] h-[13px]" />
                <span>List</span>
              </button>
            </div>
          </div>
        </div>

        <div
          className={[
            'grid-cols-1 sm:grid-cols-3 gap-2',
            showMobileFilters ? 'grid' : 'hidden md:grid',
          ].join(' ')}
        >
          <select
            aria-label="Filter by designation"
            value={designationFilter}
            onChange={(e) => setDesignationFilter(e.target.value)}
            className="h-[34px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] text-[#292929] cursor-pointer"
          >
            <option value="all">All Designations</option>
            {designations.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by attendance status"
            value={attendanceFilter}
            onChange={(e) => setAttendanceFilter(e.target.value)}
            className="h-[34px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] text-[#292929] cursor-pointer"
          >
            <option value="all">All Attendance</option>
            {ATTENDANCE_STATUS_OPTIONS.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by workload and availability"
            value={availabilityFilter}
            onChange={(e) => setAvailabilityFilter(e.target.value)}
            className="h-[34px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] text-[#292929] cursor-pointer"
          >
            <option value="all">All Workload &amp; Availability</option>
            <option value="working">Available Today (Working)</option>
            <option value="light">Light Workload (0–1 active)</option>
            <option value="balanced">Balanced (2 active)</option>
            <option value="high">High Workload (3+ active)</option>
          </select>
        </div>

        {hasFilters && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleClearFilters}
              className="text-[11px] font-medium text-[#292929] underline cursor-pointer"
            >
              Clear filters
            </button>
          </div>
        )}
      </section>

      {/* 4. Employee Cards (Default) / List Table */}
      {filteredMembers.length === 0 ? (
        <div className="rounded-[16px] border border-[#E4E1E0] bg-white p-10 text-center space-y-2">
          <p className="text-[14px] font-semibold text-[#292929]">
            No team members match these filters
          </p>
          <p className="text-[12px] text-[#666662]">
            Reset filters to view all employees in your authorized team.
          </p>
        </div>
      ) : viewMode === 'cards' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-[16px]">
          {filteredMembers.map((member) => {
            const memberRate = member.taskCompletionPercent;
            return (
              <article
                key={member.id}
                className="flex flex-col justify-between rounded-[16px] border border-[#E4E1E0] bg-white p-4 space-y-3.5"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <EmployeeAvatar
                        name={member.fullName}
                        initials={member.initials}
                        avatarUrl={member.avatarUrl}
                        size="md"
                      />
                      <div className="min-w-0">
                        <h3 className="truncate text-[14px] font-semibold text-[#292929]">
                          {member.fullName}
                        </h3>
                        <p className="truncate text-[12px] text-[#666662]">
                          {member.designation}
                        </p>
                      </div>
                    </div>
                    <StatusBadge label={member.todayAttendanceStatus} />
                  </div>

                  {/* Separate Account Status & Workload Metrics */}
                  <div className="grid grid-cols-2 gap-2 rounded-[12px] bg-[#F8F8F6] p-3 text-[11px]">
                    <div>
                      <span className="text-[#666662]">Active Tasks</span>
                      <p className="mt-0.5 text-[15px] font-bold text-[#292929]">
                        {member.activeTaskCount}
                      </p>
                    </div>
                    <div>
                      <span className="text-[#666662]">Completed</span>
                      <p className="mt-0.5 text-[15px] font-bold text-[#292929]">
                        {member.completedTaskCount}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#666662]">
                        Account: <strong className="font-medium text-[#292929]">{member.status}</strong>
                      </span>
                      <span className="font-semibold text-[#292929]">{memberRate}% done</span>
                    </div>
                    <ProgressBar
                      value={memberRate}
                      label={`${member.fullName} task completion`}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E4E1E0]/75 pt-3">
                  <button
                    type="button"
                    onClick={() => setSelectedEmployeeId(member.id)}
                    className="inline-flex h-[32px] items-center gap-1.5 rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[11px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
                  >
                    <IconEye className="w-[12px] h-[12px]" />
                    <span>View Profile</span>
                  </button>

                  {member.status === 'Active' && (
                    <button
                      type="button"
                      onClick={() => setAssignState({ isOpen: true, employee: member })}
                      className="inline-flex h-[32px] items-center gap-1 rounded-[8px] bg-[#292929] px-3 text-[11px] font-medium text-white hover:bg-[#3A3A3A] cursor-pointer"
                    >
                      <IconPlus className="w-[11px] h-[11px] text-[#F5D66F]" />
                      <span>Assign Task</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="rounded-[16px] border border-[#E4E1E0] bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[#E4E1E0] bg-[#F8F8F6] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#666662]">
                  <th className="py-2.5 px-3.5">Team Member</th>
                  <th className="py-2.5 px-3">Designation</th>
                  <th className="py-2.5 px-3">Attendance Today</th>
                  <th className="py-2.5 px-3">Account</th>
                  <th className="py-2.5 px-3">Active Tasks</th>
                  <th className="py-2.5 px-3">Completed</th>
                  <th className="py-2.5 px-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E1E0]/80 text-[12px]">
                {filteredMembers.map((member) => (
                  <tr key={member.id} className="hover:bg-[#F8F8F6]/70">
                    <td className="py-2.5 px-3.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <EmployeeAvatar
                          name={member.fullName}
                          initials={member.initials}
                          avatarUrl={member.avatarUrl}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[#292929]">
                            {member.fullName}
                          </p>
                          <p className="truncate text-[11px] text-[#666662]">{member.id}</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-[#52524E]">{member.designation}</td>
                    <td className="py-2.5 px-3">
                      <StatusBadge label={member.todayAttendanceStatus} />
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusBadge label={member.status} />
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-[#292929]">
                      {member.activeTaskCount}
                    </td>
                    <td className="py-2.5 px-3 text-[#52524E]">{member.completedTaskCount}</td>
                    <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedEmployeeId(member.id)}
                          className="h-[28px] rounded-[8px] border border-[#E4E1E0] bg-white px-2.5 text-[11px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
                        >
                          View Profile
                        </button>
                        {member.status === 'Active' && (
                          <button
                            type="button"
                            onClick={() => setAssignState({ isOpen: true, employee: member })}
                            className="h-[28px] rounded-[8px] bg-[#292929] px-2.5 text-[11px] font-medium text-white hover:bg-[#3A3A3A] cursor-pointer"
                          >
                            Assign
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Reused Employee Profile Drawer (Team Lead scoped tabs & permissions) */}
      <EmployeeProfileDrawer
        employee={selectedEmployee}
        tasks={tasks}
        attendanceRecords={attendanceRecords}
        actorRole={role}
        onClose={() => setSelectedEmployeeId(null)}
        onOpenTeamTask={(taskId) => {
          setSelectedEmployeeId(null);
          onOpenTeamTask?.(taskId);
        }}
        onAssignTaskToEmployee={(emp) => {
          setSelectedEmployeeId(null);
          setAssignState({ isOpen: true, employee: emp });
        }}
      />

      {/* Reused Team Task Assignment Drawer */}
      <TeamTaskAssignmentDrawer
        isOpen={assignState.isOpen}
        preselectedEmployee={assignState.employee}
        eligibleTasks={eligibleAssignTasks}
        teamMembers={teamMembersEnriched}
        allTasks={tasks}
        attendanceRecords={attendanceRecords}
        onClose={() => setAssignState({ isOpen: false, employee: null })}
        onAssign={handleAssignFromTeam}
      />
    </div>
  );
}

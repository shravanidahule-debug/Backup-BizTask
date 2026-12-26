import { useMemo, useState } from 'react';
import ToastNotification from '../components/ui/ToastNotification';
import KpiCard from '../components/dashboard/KpiCard';
import {
  IconAttendance,
  IconCheckCircle,
  IconFilter,
  IconKanban,
  IconList,
  IconPlus,
  IconReviews,
  IconSearch,
  IconTasks,
} from '../components/icons/NavIcons';
import TaskDetailsDrawer from '../components/tasks/TaskDetailsDrawer';
import TaskKanbanBoard from '../components/tasks/TaskKanbanBoard';
import TaskListView from '../components/tasks/TaskListView';
import TeamTaskAssignmentDrawer from '../components/tasks/TeamTaskAssignmentDrawer';
import TeamTaskReassignModal from '../components/tasks/TeamTaskReassignModal';
import TaskFormDrawer from '../components/tasks/TaskFormDrawer';
import { createTask as createTaskApi, updateTask as updateTaskApi } from '../services/taskService';
import {
  getScopedTeamTasks,
  PROJECTS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  TEAM_LEAD_KANBAN_STAGES,
  validateTeamLeadStageTransition,
} from '../data/taskManagementData';

const PAGE_SIZE = 6;
const IN_REVIEW_SET = new Set([
  'Submitted',
  'Internal Review',
  'Changes Requested',
  'Client Review',
]);

function formatTimestampNow() {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date());
}

function getLocalToday() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function hasPastTaskDate(task) {
  const today = getLocalToday();
  return Boolean((task.startDate && task.startDate < today) || (task.dueDate && task.dueDate < today));
}

/**
 * Portal 03 — Team Lead Team Task Management Module (Task 3.3).
 * Reuses Super Admin TaskListView, TaskKanbanBoard, and TaskDetailsDrawer while scoping strictly
 * to the Team Lead's authorized teams and providing delegation/reassignment workflows.
 */
export default function TeamTasksPage({
  user,
  authToken = '',
  teams = [],
  employees = [],
  tasks = [],
  clients = [],
  attendanceRecords = {},
  openTaskIdSignal = null,
  onConsumeTaskIdSignal = null,
  onTasksChange,
  onNavigateReviews,
  onLogActivity,
}) {
  const leadEmployeeId = user?.linkedEmployeeId || '';
  const userTeamId = user?.teamId;
  const leadName = user?.name || 'Team Lead';

  const [viewMode, setViewMode] = useState('list'); // 'list' | 'kanban'
  const [searchQuery, setSearchQuery] = useState('');
  const [employeeFilter, setEmployeeFilter] = useState('all');
  const [projectFilter, setProjectFilter] = useState('all');
  const [clientFilter, setClientFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [sortBy, setSortBy] = useState('due-asc');
  const [page, setPage] = useState(1);
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  const [selectedTaskId, setSelectedTaskId] = useState(() => openTaskIdSignal || null);
  const [assignDrawerState, setAssignDrawerState] = useState({
    isOpen: false,
    task: null,
  });
  const [reassignTarget, setReassignTarget] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [isCreateTaskOpen, setIsCreateTaskOpen] = useState(false);
  const [isCreatingTask, setIsCreatingTask] = useState(false);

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

  const teamMembers = useMemo(() => {
    return employees.filter(
      (emp) =>
        authorizedTeamIds.has(emp.teamId) ||
        emp.reportingManagerId === leadEmployeeId ||
        emp.id === leadEmployeeId,
    );
  }, [employees, authorizedTeamIds, leadEmployeeId]);

  const teamEmployeeNames = useMemo(
    () => new Set(teamMembers.map((m) => m.fullName)),
    [teamMembers],
  );

  const scopedTasks = useMemo(
    () =>
      getScopedTeamTasks(tasks, {
        leadName,
        authorizedTeamIds,
        teamEmployeeNames,
      }),
    [tasks, leadName, authorizedTeamIds, teamEmployeeNames],
  );

  // Eligible tasks for Assign Task drawer (unassigned tasks received from Super Admin / Admin)
  const eligibleAssignTasks = useMemo(
    () => scopedTasks.filter((t) => !t.assignedEmployee && t.status !== 'Completed'),
    [scopedTasks],
  );

  const kpis = useMemo(() => {
    return {
      unassigned: scopedTasks.filter((t) => !t.assignedEmployee && t.status !== 'Completed')
        .length,
      inProgress: scopedTasks.filter((t) => t.status === 'In Progress').length,
      inReview: scopedTasks.filter((t) => IN_REVIEW_SET.has(t.status)).length,
      completed: scopedTasks.filter((t) => t.status === 'Completed').length,
    };
  }, [scopedTasks]);

  const clientOptions = useMemo(() => {
    const ids = new Set(scopedTasks.map((t) => t.clientId).filter(Boolean));
    return clients.filter((c) => ids.has(c.id));
  }, [scopedTasks, clients]);

  const projectOptions = useMemo(() => {
    const seen = new Map();
    scopedTasks.forEach((t) => {
      if (t.projectId && t.projectName && !seen.has(t.projectId)) {
        seen.set(t.projectId, { id: t.projectId, name: t.projectName });
      }
    });
    return seen.size > 0 ? Array.from(seen.values()) : PROJECTS;
  }, [scopedTasks]);

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const matches = scopedTasks.filter((t) => {
      if (employeeFilter === 'unassigned') {
        if (t.assignedEmployee) return false;
      } else if (employeeFilter !== 'all' && t.assignedEmployee !== employeeFilter) {
        return false;
      }
      if (projectFilter !== 'all' && t.projectId !== projectFilter) return false;
      if (clientFilter === 'internal') {
        if (t.clientId) return false;
      } else if (clientFilter !== 'all' && t.clientId !== clientFilter) {
        return false;
      }
      if (statusFilter === 'Unassigned') {
        if (t.assignedEmployee || t.status !== 'Pending') return false;
      } else if (statusFilter !== 'all' && t.status !== statusFilter) {
        return false;
      }
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;

      if (q) {
        const hay = `${t.id} ${t.title} ${t.assignedEmployee || 'unassigned'} ${t.clientName || ''} ${t.projectName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...matches].sort((a, b) => {
      if (sortBy === 'due-asc') return (a.dueDate || '').localeCompare(b.dueDate || '');
      if (sortBy === 'due-desc') return (b.dueDate || '').localeCompare(a.dueDate || '');
      return 0;
    });
  }, [
    scopedTasks,
    searchQuery,
    employeeFilter,
    projectFilter,
    clientFilter,
    statusFilter,
    priorityFilter,
    sortBy,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedTasks = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredAndSorted.slice(start, start + PAGE_SIZE);
  }, [filteredAndSorted, safePage]);

  const selectedTask = useMemo(
    () => scopedTasks.find((t) => t.id === selectedTaskId) || null,
    [scopedTasks, selectedTaskId],
  );

  const hasFilters =
    searchQuery.trim() !== '' ||
    employeeFilter !== 'all' ||
    projectFilter !== 'all' ||
    clientFilter !== 'all' ||
    statusFilter !== 'all' ||
    priorityFilter !== 'all';

  const handleClearFilters = () => {
    setSearchQuery('');
    setEmployeeFilter('all');
    setProjectFilter('all');
    setClientFilter('all');
    setStatusFilter('all');
    setPriorityFilter('all');
    setPage(1);
  };

  // Delegate unassigned task to active employee
  const handleAssignTask = async (task, employee, additionalInstructions) => {
    if (hasPastTaskDate(task)) {
      setFeedback({ type: 'error', message: 'A task with a past start or due date cannot be assigned. Update the dates to today or later first.' });
      return;
    }
    const nowLabel = formatTimestampNow();
    try {
      const updated = await updateTaskApi(authToken, task.id, {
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
      onTasksChange((prev) => prev.map((item) => item.id === updated.id ? updated : item));

      onLogActivity?.({
      module: 'Task Management',
      moduleRouteId: 'tasks',
      activityType: 'Assignment & Workflow',
      actionDescription: `${leadName} assigned team task ${task.id} to ${employee.fullName} (notification payload prepared).`,
      relatedEntityId: task.id,
      outcome: 'Success',
      updatedValues: { assignedEmployee: employee.fullName },
    });

      setAssignDrawerState({ isOpen: false, task: null });
      setFeedback({ type: 'success', message: `${task.id} assigned to ${employee.fullName}.` });
    } catch (error) {
      setFeedback({ type: 'error', message: error.message || 'Unable to assign task.' });
    }
  };

  // Reassign task without creating duplicate record
  const handleConfirmReassign = async (task, nextEmployee, reason) => {
    if (hasPastTaskDate(task)) {
      setFeedback({ type: 'error', message: 'A task with a past start or due date cannot be reassigned. Update the dates to today or later first.' });
      return;
    }
    const nowLabel = formatTimestampNow();
    const prevAssignee = task.assignedEmployee;

    try {
      const updated = await updateTaskApi(authToken, task.id, {
        assignedEmployee: nextEmployee.fullName,
        timeline: [
          ...(task.timeline || []),
          {
            id: `tl-${Date.now()}`,
            text: `${leadName} reassigned ${task.id} from ${prevAssignee} to ${nextEmployee.fullName} (${reason}).`,
            timestamp: nowLabel,
          },
        ],
      });
      onTasksChange((prev) => prev.map((item) => item.id === updated.id ? updated : item));

      onLogActivity?.({
      module: 'Task Management',
      moduleRouteId: 'tasks',
      activityType: 'Assignment & Workflow',
      actionDescription: `${leadName} reassigned ${task.id} from ${prevAssignee} to ${nextEmployee.fullName}.`,
      relatedEntityId: task.id,
      outcome: 'Updated',
      previousValues: { assignedEmployee: prevAssignee },
      updatedValues: { assignedEmployee: nextEmployee.fullName, reason },
    });

      setReassignTarget(null);
      setFeedback({ type: 'success', message: `${task.id} reassigned from ${prevAssignee} to ${nextEmployee.fullName}.` });
    } catch (error) {
      setFeedback({ type: 'error', message: error.message || 'Unable to reassign task.' });
    }
  };

  // Guarded Kanban transitions preventing bypass of employee submission or approvals
  const handleTransitionTask = async (taskId, targetStage) => {
    const target = scopedTasks.find((t) => t.id === taskId);
    if (!target) return;

    const validation = validateTeamLeadStageTransition(target, targetStage);
    if (!validation.valid) {
      setFeedback({ type: 'error', message: validation.reason });
      return;
    }

    const nowLabel = formatTimestampNow();
    try {
      const updated = await updateTaskApi(authToken, target.id, {
        status: targetStage,
        timeline: [
          ...(target.timeline || []),
          {
            id: `tl-${Date.now()}`,
            text: `${leadName} updated stage from ${target.status} to ${targetStage}.`,
            timestamp: nowLabel,
          },
        ],
      });
      onTasksChange((prev) => prev.map((item) => item.id === updated.id ? updated : item));
      setFeedback({ type: 'success', message: `${taskId} moved to ${targetStage}.` });
    } catch (error) {
      setFeedback({ type: 'error', message: error.message || `Unable to update ${taskId}.` });
    }
  };

  const handleCreateTask = async (formData) => {
    if (isCreatingTask || !primaryTeam) return;
    setIsCreatingTask(true);
    const timestamp = formatTimestampNow();
    const payload = {
      ...formData,
      teamId: primaryTeam.id,
      teamLeadName: leadName,
      assignedEmployee: formData.assignedEmployee,
      status: 'Pending',
      deliverables: [],
      reviewHistory: [],
      timeline: [{ id: `tl-${Date.now()}`, text: `Task created by ${leadName} for ${formData.assignedEmployee}.`, timestamp }],
    };
    try {
      if (authToken) {
        const created = await createTaskApi(authToken, payload);
        onTasksChange((prev) => [created, ...prev]);
        setFeedback({ type: 'success', message: `${created.id} created and assigned to ${created.assignedEmployee || formData.assignedEmployee}.` });
      } else {
        const nextNum = tasks.reduce((max, task) => {
          const parsed = Number(String(task.id).replace('TSK-', ''));
          return Number.isFinite(parsed) ? Math.max(max, parsed) : max;
        }, 1050) + 1;
        const created = { id: `TSK-${nextNum}`, ...payload, createdAt: new Date().toISOString(), teamLeadId: leadEmployeeId };
        onTasksChange((prev) => [created, ...prev]);
        setFeedback({ type: 'success', message: `${created.id} created and assigned to ${created.assignedEmployee}.` });
      }
      setIsCreateTaskOpen(false);
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Failed to create task.' });
    } finally {
      setIsCreatingTask(false);
    }
  };

  return (
    <div className="flex flex-col gap-[16px] min-w-0">
      {/* 1. Header & Create Task CTA */}
      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[22px] sm:text-[24px] font-semibold leading-tight tracking-[-0.015em] text-[#292929]">
              Team Tasks
            </h2>
            {primaryTeam && (
              <span className="inline-flex items-center rounded-full bg-[#F5D66F] px-2.5 py-0.5 text-[11px] font-semibold text-[#292929]">
                {primaryTeam.name}
              </span>
            )}
          </div>
          <p className="mt-1 text-[12px] text-[#666662]">
            Delegate and monitor tasks for {primaryTeam?.name || 'your team'} ({user?.department}). Deadlines and priorities are locked by leadership.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsCreateTaskOpen(true)}
          className="inline-flex h-[38px] shrink-0 items-center gap-2 rounded-[8px] bg-[#292929] px-4 text-[12px] font-medium text-white hover:bg-[#3A3A3A] cursor-pointer self-start sm:self-center"
        >
          <IconPlus className="w-[15px] h-[15px] text-[#F5D66F]" />
          <span>Create Task</span>
        </button>
      </section>

      {/* 2. Summary KPI Cards */}
      <section
        aria-label="Team Tasks summary cards"
        className="grid grid-cols-1 min-[360px]:grid-cols-2 xl:grid-cols-4 gap-[16px]"
      >
        <KpiCard
          title="Unassigned"
          value={kpis.unassigned}
          subtitle="Awaiting Team Lead delegation"
          tone="yellow"
          icon={<IconTasks className="w-[18px] h-[18px]" />}
          onClick={() => {
            setStatusFilter('Unassigned');
            setPage(1);
          }}
        />
        <KpiCard
          title="In Progress"
          value={kpis.inProgress}
          subtitle="Active team execution"
          tone="blue"
          icon={<IconAttendance className="w-[18px] h-[18px]" />}
          onClick={() => {
            setStatusFilter('In Progress');
            setPage(1);
          }}
        />
        <KpiCard
          title="In Review"
          value={kpis.inReview}
          subtitle="Submitted & awaiting approval"
          tone="lavender"
          icon={<IconReviews className="w-[18px] h-[18px]" />}
          onClick={() => {
            setStatusFilter('Submitted');
            setPage(1);
          }}
        />
        <KpiCard
          title="Completed"
          value={kpis.completed}
          subtitle="Verified deliverables"
          tone="beige"
          icon={<IconCheckCircle className="w-[18px] h-[18px]" />}
          onClick={() => {
            setStatusFilter('Completed');
            setPage(1);
          }}
        />
      </section>

      <ToastNotification feedback={feedback} onDismiss={() => setFeedback(null)} />

      {/* 3. Search, Filters, Deadline Sort & List/Kanban Toggle */}
      <section className="rounded-[16px] border border-[#E4E1E0] bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <IconSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-[14px] h-[14px] text-[#8A8A85]" />
            <input
              type="search"
              aria-label="Search team tasks"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search task ID, title, employee, project..."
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
              aria-label="Team tasks view toggle"
              className="inline-flex rounded-[20px] border border-[#E4E1E0] bg-[#F8F8F6] p-0.5"
            >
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
              <button
                type="button"
                aria-pressed={viewMode === 'kanban'}
                onClick={() => setViewMode('kanban')}
                className={[
                  'inline-flex h-[28px] items-center gap-1 rounded-[8px] px-2.5 text-[11px] font-medium cursor-pointer',
                  viewMode === 'kanban' ? 'bg-[#292929] text-white' : 'text-[#52524E]',
                ].join(' ')}
              >
                <IconKanban className="w-[13px] h-[13px]" />
                <span>Kanban</span>
              </button>
            </div>
          </div>
        </div>

        <div
          className={[
            'grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2',
            showMobileFilters ? 'grid' : 'hidden md:grid',
          ].join(' ')}
        >
          <select
            aria-label="Filter by employee"
            value={employeeFilter}
            onChange={(e) => {
              setEmployeeFilter(e.target.value);
              setPage(1);
            }}
            className="h-[34px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-2.5 text-[12px] text-[#292929] cursor-pointer"
          >
            <option value="all">All Team Members</option>
            <option value="unassigned">Unassigned Only</option>
            {teamMembers.map((m) => (
              <option key={m.id} value={m.fullName}>
                {m.fullName}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by project"
            value={projectFilter}
            onChange={(e) => {
              setProjectFilter(e.target.value);
              setPage(1);
            }}
            className="h-[34px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-2.5 text-[12px] text-[#292929] cursor-pointer"
          >
            <option value="all">All Projects</option>
            {projectOptions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by client"
            value={clientFilter}
            onChange={(e) => {
              setClientFilter(e.target.value);
              setPage(1);
            }}
            className="h-[34px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-2.5 text-[12px] text-[#292929] cursor-pointer"
          >
            <option value="all">All Clients</option>
            <option value="internal">Internal BizLeap</option>
            {clientOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.companyName}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="h-[34px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-2.5 text-[12px] text-[#292929] cursor-pointer"
          >
            <option value="all">All Statuses</option>
            <option value="Unassigned">Unassigned</option>
            {TASK_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) => {
              setPriorityFilter(e.target.value);
              setPage(1);
            }}
            className="h-[34px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-2.5 text-[12px] text-[#292929] cursor-pointer"
          >
            <option value="all">All Priorities</option>
            {TASK_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            aria-label="Sort by deadline"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="h-[34px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-2.5 text-[12px] text-[#292929] cursor-pointer"
          >
            <option value="due-asc">Deadline: Earliest</option>
            <option value="due-desc">Deadline: Latest</option>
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

      {/* 4. Reused TaskListView or TaskKanbanBoard */}
      {viewMode === 'list' ? (
        <TaskListView
          tasks={paginatedTasks}
          totalFilteredCount={filteredAndSorted.length}
          page={safePage}
          totalPages={totalPages}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
          onViewDetails={(task) => setSelectedTaskId(task.id)}
          canEdit={false}
          canDelete={false}
          showDepartmentColumns={false}
          showProgressColumn
          onAssignTask={(task) => setAssignDrawerState({ isOpen: true, task })}
          onReassignTask={(task) => setReassignTarget(task)}
          onClearFilters={handleClearFilters}
        />
      ) : (
        <TaskKanbanBoard
          tasks={filteredAndSorted}
          stages={TEAM_LEAD_KANBAN_STAGES}
          getTaskStage={(t) =>
            !t.assignedEmployee && t.status === 'Pending' ? 'Unassigned' : t.status
          }
          onSelectTask={(task) => setSelectedTaskId(task.id)}
          onTransitionTask={handleTransitionTask}
          renderCardActions={(task) => (
            <>
              {!task.assignedEmployee && task.status !== 'Completed' && (
                <button
                  type="button"
                  onClick={() => setAssignDrawerState({ isOpen: true, task })}
                  className="h-[26px] rounded-[8px] bg-[#292929] px-2.5 text-[10px] font-medium text-white cursor-pointer"
                >
                  Assign
                </button>
              )}
              {task.assignedEmployee && task.status !== 'Completed' && (
                <button
                  type="button"
                  onClick={() => setReassignTarget(task)}
                  className="h-[26px] rounded-[8px] border border-[#E4E1E0] bg-white px-2.5 text-[10px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
                >
                  Reassign
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedTaskId(task.id)}
                className="h-[26px] rounded-[8px] border border-[#E4E1E0] bg-white px-2.5 text-[10px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
              >
                Details
              </button>
            </>
          )}
        />
      )}

      {/* 5. Reused TaskDetailsDrawer + Delegation Drawers */}
      <TaskDetailsDrawer
        task={selectedTask}
        onClose={() => {
          setSelectedTaskId(null);
          onConsumeTaskIdSignal?.();
        }}
        canEdit={false}
        showExtendedMeta
        allowManualTransitions={false}
        onTransitionTask={handleTransitionTask}
        onAssignTask={(t) => {
          setSelectedTaskId(null);
          setAssignDrawerState({ isOpen: true, task: t });
        }}
        onReassignTask={(t) => {
          setSelectedTaskId(null);
          setReassignTarget(t);
        }}
        onOpenTaskReviews={() => {
          setSelectedTaskId(null);
          onNavigateReviews?.();
        }}
      />

      <TeamTaskAssignmentDrawer
        isOpen={assignDrawerState.isOpen}
        preselectedTask={assignDrawerState.task}
        eligibleTasks={eligibleAssignTasks}
        teamMembers={teamMembers}
        allTasks={tasks}
        attendanceRecords={attendanceRecords}
        onClose={() => setAssignDrawerState({ isOpen: false, task: null })}
        onAssign={handleAssignTask}
      />

      <TaskFormDrawer
        isOpen={isCreateTaskOpen}
        editingTask={null}
        clients={clients}
        teamMembers={teamMembers.filter((member) => member.id !== leadEmployeeId)}
        teamId={primaryTeam?.id}
        onClose={() => setIsCreateTaskOpen(false)}
        onSave={handleCreateTask}
      />

      <TeamTaskReassignModal
        task={reassignTarget}
        teamMembers={teamMembers}
        allTasks={tasks}
        attendanceRecords={attendanceRecords}
        onCancel={() => setReassignTarget(null)}
        onConfirmReassign={handleConfirmReassign}
      />
    </div>
  );
}

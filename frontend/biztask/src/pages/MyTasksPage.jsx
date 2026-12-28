import { useMemo, useState } from 'react';
import KpiCard from '../components/dashboard/KpiCard';
import ProgressBar from '../components/dashboard/ProgressBar';
import StatusBadge from '../components/dashboard/StatusBadge';
import {
  IconArrowRight,
  IconAttendance,
  IconCheckCircle,
  IconEye,
  IconFilter,
  IconKanban,
  IconList,
  IconPlus,
  IconSearch,
  IconTasks,
} from '../components/icons/NavIcons';
import PersonalTaskDetailsDrawer from '../components/myTasks/PersonalTaskDetailsDrawer';
import PersonalTaskFormModal from '../components/myTasks/PersonalTaskFormModal';
import PersonalWorkSubmissionModal from '../components/myTasks/PersonalWorkSubmissionModal';
import {
  createTask as createTaskApi,
  deleteTask as deleteTaskApi,
  updateTask as updateTaskApi,
  uploadTaskDeliverable,
} from '../services/taskService';
import { buildSubmissionVersions } from '../data/reviewsReportsData';
import {
  getDefaultTaskProgress,
  getTaskAssignedBy,
  isTaskOverdue,
  MOCK_REFERENCE_TODAY,
  PROJECTS,
  TASK_PRIORITIES,
  TASK_STATUSES,
} from '../data/taskManagementData';

const TABS = [
  { id: 'all', label: 'All Tasks' },
  { id: 'today', label: 'Today' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'overdue', label: 'Overdue' },
];

const PRIORITY_ORDER = { High: 1, Medium: 2, Low: 3 };

function formatDateShort(dateStr) {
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

function getDaysDiff(fromStr, toStr) {
  if (!fromStr || !toStr) return 999;
  const [fy, fm, fd] = fromStr.split('-').map(Number);
  const [ty, tm, td] = toStr.split('-').map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return 999;
  return Math.round(
    (Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000,
  );
}

function formatNowLabel() {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date());
}

/**
 * Reusable My Tasks Module (Portal 03 Team Lead Task 3.2; prepared for Employee Portal 04 reuse).
 * Displays ONLY tasks personally assigned to the authenticated user.
 */
export default function MyTasksPage({
  user,
  authToken = '',
  tasks = [],
  initialTaskId = null,
  onTasksChange,
  onLogActivity,
}) {
  const currentAssignee = user?.name || user?.fullName || '';

  const [activeTab, setActiveTab] = useState('all'); // 'all' | 'today' | 'upcoming' | 'overdue'
  const [scopeFilter, setScopeFilter] = useState('all'); // 'all' | 'assigned' | 'personal'
  const [viewMode, setViewMode] = useState('cards'); // 'cards' | 'list'
  const [searchQuery, setSearchQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [projectFilter, setProjectFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [dateRangeFilter, setDateRangeFilter] = useState('all'); // 'all' | 'today' | '7d' | '30d'
  const [sortBy, setSortBy] = useState('deadline-asc');
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  const [selectedTaskId, setSelectedTaskId] = useState(initialTaskId);
  const [submissionTask, setSubmissionTask] = useState(null);
  const [isPersonalFormOpen, setIsPersonalFormOpen] = useState(false);
  const [editingPersonalTask, setEditingPersonalTask] = useState(null);
  const [isSavingPersonal, setIsSavingPersonal] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState(null);

  // Employee tasks are assigned by employee name. Team Lead intake tasks are
  // assigned by the Team Lead's user ID (with employee-code/name fallbacks for
  // older task rows); once assigned to an employee they leave the lead inbox.
  const personalTasks = useMemo(
    () => {
      const ownIds = new Set([user?.id, user?.linkedEmployeeId].filter(Boolean).map(String));
      return tasks.filter((task) => {
        const assignedToCurrentUser = task.assignedEmployee === currentAssignee ||
          (task.assignedEmployeeId && ownIds.has(String(task.assignedEmployeeId)));
        if (assignedToCurrentUser) return true;
        if (task.isPersonal && String(task.ownerUserId || '') === String(user?.id || '')) return true;
        if (user?.role !== 'team_lead') return false;

        const assignedToTeamLead = [task.teamLeadUserId, task.teamLeadId]
          .some((id) => id && ownIds.has(String(id))) ||
          String(task.teamLeadName || '').trim().toLowerCase() === currentAssignee.trim().toLowerCase();
        return assignedToTeamLead && (!task.assignedEmployee || task.assignedEmployee === currentAssignee);
      });
    },
    [tasks, user, currentAssignee],
  );

  // KPI metrics calculated directly from personal tasks
  const kpis = useMemo(() => {
    const total = personalTasks.length;
    const inProgress = personalTasks.filter((t) => t.status === 'In Progress').length;
    const pending = personalTasks.filter((t) => t.status === 'Pending').length;
    const completed = personalTasks.filter((t) => t.status === 'Completed').length;
    const changesRequested = personalTasks.filter(
      (t) => t.status === 'Changes Requested',
    ).length;
    return { total, inProgress, pending, completed, changesRequested };
  }, [personalTasks]);

  const tabCounts = useMemo(() => {
    const today = personalTasks.filter(
      (t) => t.dueDate === MOCK_REFERENCE_TODAY && t.status !== 'Completed',
    ).length;
    const upcoming = personalTasks.filter(
      (t) => t.dueDate > MOCK_REFERENCE_TODAY && t.status !== 'Completed',
    ).length;
    const overdue = personalTasks.filter((t) => isTaskOverdue(t)).length;
    return {
      all: personalTasks.length,
      today,
      upcoming,
      overdue,
    };
  }, [personalTasks]);

  const projectOptions = useMemo(() => {
    const seen = new Map();
    personalTasks.forEach((t) => {
      if (t.projectId && t.projectName && !seen.has(t.projectId)) {
        seen.set(t.projectId, { id: t.projectId, name: t.projectName });
      }
    });
    if (seen.size === 0) return PROJECTS;
    return Array.from(seen.values());
  }, [personalTasks]);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const matches = personalTasks.filter((task) => {
      if (activeTab === 'today') {
        if (task.dueDate !== MOCK_REFERENCE_TODAY || task.status === 'Completed') return false;
      } else if (activeTab === 'upcoming') {
        if (task.dueDate <= MOCK_REFERENCE_TODAY || task.status === 'Completed') return false;
      } else if (activeTab === 'overdue') {
        if (!isTaskOverdue(task)) return false;
      }

      if (scopeFilter === 'assigned' && task.isPersonal) return false;
      if (scopeFilter === 'personal' && !task.isPersonal) return false;
      if (priorityFilter !== 'all' && task.priority !== priorityFilter) return false;
      if (projectFilter !== 'all' && task.projectId !== projectFilter) return false;
      if (statusFilter !== 'all' && task.status !== statusFilter) return false;

      if (dateRangeFilter === 'today' && task.dueDate !== MOCK_REFERENCE_TODAY) return false;
      if (dateRangeFilter === '7d') {
        const diff = getDaysDiff(MOCK_REFERENCE_TODAY, task.dueDate);
        if (diff < -7 || diff > 7) return false;
      }
      if (dateRangeFilter === '30d') {
        const diff = getDaysDiff(MOCK_REFERENCE_TODAY, task.dueDate);
        if (diff < -30 || diff > 30) return false;
      }

      if (q) {
        const hay = [
          task.id,
          task.title,
          task.clientName || '',
          task.projectName || '',
          getTaskAssignedBy(task),
          task.status,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    return [...matches].sort((a, b) => {
      if (sortBy === 'deadline-asc') {
        return (a.dueDate || '').localeCompare(b.dueDate || '');
      }
      if (sortBy === 'deadline-desc') {
        return (b.dueDate || '').localeCompare(a.dueDate || '');
      }
      if (sortBy === 'priority-high') {
        return (PRIORITY_ORDER[a.priority] || 9) - (PRIORITY_ORDER[b.priority] || 9);
      }
      if (sortBy === 'priority-low') {
        return (PRIORITY_ORDER[b.priority] || 9) - (PRIORITY_ORDER[a.priority] || 9);
      }
      return 0;
    });
  }, [
    personalTasks,
    activeTab,
    scopeFilter,
    searchQuery,
    priorityFilter,
    projectFilter,
    statusFilter,
    dateRangeFilter,
    sortBy,
  ]);

  const selectedTask = useMemo(
    () => personalTasks.find((t) => t.id === selectedTaskId) || null,
    [personalTasks, selectedTaskId],
  );

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    priorityFilter !== 'all' ||
    projectFilter !== 'all' ||
    statusFilter !== 'all' ||
    dateRangeFilter !== 'all';

  const handleClearFilters = () => {
    setSearchQuery('');
    setPriorityFilter('all');
    setProjectFilter('all');
    setStatusFilter('all');
    setDateRangeFilter('all');
    setActiveTab('all');
  };

  // Start Task: Pending -> In Progress
  const handleStartTask = async (task) => {
    if (!task || task.status !== 'Pending') return;
    const nowLabel = formatNowLabel();
    const currentProg = getDefaultTaskProgress(task);
    const nextProg = currentProg === 0 ? 15 : currentProg;
    const nextTimeline = [
      ...(task.timeline || []),
      {
        id: `tl-${Date.now()}`,
        text: `${currentAssignee} started task (moved from Pending to In Progress).`,
        timestamp: nowLabel,
      },
    ];

    if (authToken) {
      try {
        const updated = await updateTaskApi(authToken, task.id, {
          status: 'In Progress',
          progress: nextProg,
          timeline: nextTimeline,
        });
        onTasksChange((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      } catch (err) {
        setFeedbackBanner({ type: 'error', message: err.message || 'Unable to start task.' });
        return;
      }
    } else {
      onTasksChange((prev) =>
        prev.map((item) =>
          item.id === task.id
            ? {
                ...item,
                status: 'In Progress',
                progress: nextProg,
                timeline: nextTimeline,
              }
            : item,
        ),
      );
    }
    onLogActivity?.({
      module: 'Task Management',
      moduleRouteId: 'tasks',
      activityType: 'Assignment & Workflow',
      actionDescription: `${currentAssignee} started personal task ${task.id} (${task.title}).`,
      relatedEntityId: task.id,
      outcome: 'Updated',
      previousValues: { status: 'Pending' },
      updatedValues: { status: 'In Progress' },
    });
    setFeedbackBanner({
      type: 'success',
      message: `${task.id} moved to In Progress.`,
    });
  };

  // Update Progress without bypassing required submission & review
  const handleUpdateProgress = async (taskId, nextProgress) => {
    const safeVal = Math.min(95, Math.max(0, Math.round(nextProgress)));
    const nowLabel = formatNowLabel();
    const target = personalTasks.find((t) => t.id === taskId);
    const nextTimeline = [
      ...(target?.timeline || []),
      {
        id: `tl-${Date.now()}`,
        text: `${currentAssignee} updated work progress to ${safeVal}%.`,
        timestamp: nowLabel,
      },
    ];

    if (authToken) {
      try {
        const updated = await updateTaskApi(authToken, taskId, {
          progress: safeVal,
          timeline: nextTimeline,
        });
        onTasksChange((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      } catch (err) {
        setFeedbackBanner({ type: 'error', message: err.message || 'Unable to update progress.' });
      }
      return;
    }

    onTasksChange((prev) =>
      prev.map((item) =>
        item.id === taskId
          ? {
              ...item,
              progress: safeVal,
              timeline: nextTimeline,
            }
          : item,
      ),
    );
  };

  const handleSavePersonalTask = async (formData) => {
    if (isSavingPersonal) return;
    setIsSavingPersonal(true);
    const nowLabel = formatNowLabel();
    try {
      if (editingPersonalTask) {
        const nextTimeline = [
          ...(editingPersonalTask.timeline || []),
          {
            id: `tl-${Date.now()}`,
            text: `Personal task updated by ${currentAssignee}.`,
            timestamp: nowLabel,
          },
        ];
        if (authToken) {
          const updated = await updateTaskApi(authToken, editingPersonalTask.id, {
            ...formData,
            timeline: nextTimeline,
          });
          onTasksChange((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
        } else {
          onTasksChange((prev) =>
            prev.map((t) =>
              t.id === editingPersonalTask.id ? { ...t, ...formData, timeline: nextTimeline } : t,
            ),
          );
        }
        setFeedbackBanner({ type: 'success', message: `${editingPersonalTask.id} updated.` });
      } else {
        const initialTimeline = [
          {
            id: `tl-${Date.now()}`,
            text: `Personal task created by ${currentAssignee}.`,
            timestamp: nowLabel,
          },
        ];
        if (authToken) {
          const created = await createTaskApi(authToken, {
            ...formData,
            isPersonal: true,
            department: formData.category || 'Personal',
            assignedEmployee: currentAssignee,
            status: 'Pending',
            progress: 0,
            timeline: initialTimeline,
          });
          onTasksChange((prev) => [created, ...prev]);
          setFeedbackBanner({ type: 'success', message: `${created.id} added to your personal tasks.` });
        } else {
          const newTask = {
            id: `PT-${Date.now().toString().slice(-4)}`,
            ...formData,
            isPersonal: true,
            department: formData.category || 'Personal',
            assignedEmployee: currentAssignee,
            status: 'Pending',
            progress: 0,
            deliverables: [],
            reviewHistory: [],
            timeline: initialTimeline,
            createdAt: new Date().toISOString(),
          };
          onTasksChange((prev) => [newTask, ...prev]);
          setFeedbackBanner({ type: 'success', message: `${newTask.id} added to your personal tasks.` });
        }
      }
      setIsPersonalFormOpen(false);
      setEditingPersonalTask(null);
    } catch (err) {
      setFeedbackBanner({ type: 'error', message: err.message || 'Failed to save personal task.' });
    } finally {
      setIsSavingPersonal(false);
    }
  };

  const handleTogglePersonalStatus = async (task) => {
    if (!task?.isPersonal) return;
    const nextStatus = task.status === 'Completed' ? 'In Progress' : 'Completed';
    const nextProgress = nextStatus === 'Completed' ? 100 : 50;
    const nextTimeline = [
      ...(task.timeline || []),
      {
        id: `tl-${Date.now()}`,
        text: `Personal task marked as ${nextStatus}.`,
        timestamp: formatNowLabel(),
      },
    ];
    try {
      if (authToken) {
        const updated = await updateTaskApi(authToken, task.id, {
          status: nextStatus,
          progress: nextProgress,
          timeline: nextTimeline,
        });
        onTasksChange((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      } else {
        onTasksChange((prev) =>
          prev.map((t) =>
            t.id === task.id
              ? { ...t, status: nextStatus, progress: nextProgress, timeline: nextTimeline }
              : t,
          ),
        );
      }
      setFeedbackBanner({ type: 'success', message: `${task.id} marked ${nextStatus}.` });
    } catch (err) {
      setFeedbackBanner({ type: 'error', message: err.message || 'Failed to update task status.' });
    }
  };

  const handleDeletePersonalTask = async (task) => {
    if (!task?.isPersonal) return;
    try {
      if (authToken) {
        await deleteTaskApi(authToken, task.id);
      }
      onTasksChange((prev) => prev.filter((t) => t.id !== task.id));
      if (selectedTaskId === task.id) setSelectedTaskId(null);
      setFeedbackBanner({ type: 'success', message: `${task.id} deleted.` });
    } catch (err) {
      setFeedbackBanner({ type: 'error', message: err.message || 'Failed to delete personal task.' });
    }
  };

  // Submit / Resubmit Work -> status becomes 'Submitted' (cannot self-approve!)
  const handleSubmitWork = async (task, payload) => {
    if (!task || !personalTasks.some((personalTask) => personalTask.id === task.id)) {
      throw new Error('This task is not assigned to your My Tasks list. Refresh the page and try again.');
    }

    const nowLabel = formatNowLabel();
    const deliverableName = payload.attachedFile?.name || 'Deliverable Link';
    const nextVersionNumber = (task.submissionVersions?.length || (task.deliverables?.length ? 1 : 0)) + 1;
    const versionLabel = `v${nextVersionNumber}`;
    let newDeliverable = {
      id: `del-${Date.now()}`,
      version: versionLabel,
      name: deliverableName,
      size: payload.attachedFile?.size || null,
      link: payload.deliverableLink || null,
      submittedBy: currentAssignee,
      date: new Date().toISOString().slice(0, 10),
      completedWorkDescription: payload.completedWorkDescription,
      submissionNotes: payload.submissionNotes,
    };

    const nextTimeline = [
      ...(task.timeline || []),
      {
        id: `tl-${Date.now()}`,
        text: `${currentAssignee} ${payload.isResubmit ? `resubmitted (${versionLabel})` : `submitted (${versionLabel})`} "${deliverableName}" for authorized review.`,
        timestamp: nowLabel,
      },
    ];
    const nextDeliverables = [...(task.deliverables || []), newDeliverable];

    if (authToken) {
      try {
        if (payload.attachedFile?.file) {
          const storedFile = await uploadTaskDeliverable(authToken, task.id, newDeliverable.id, payload.attachedFile.file);
          newDeliverable = { ...newDeliverable, storageKey: storedFile.storageKey, type: storedFile.type, fileSize: storedFile.size };
        }
        const nextDeliverables = [...(task.deliverables || []), newDeliverable];
        const updated = await updateTaskApi(authToken, task.id, {
          status: 'Submitted',
          progress: 100,
          deliverables: nextDeliverables,
          timeline: nextTimeline,
        });
        onTasksChange((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      } catch (err) {
        setFeedbackBanner({ type: 'error', message: err.message || 'Failed to submit work.' });
        throw err;
      }
    } else {
      const nextVersionRecord = {
        id: `subv-${Date.now()}`,
        versionNumber: nextVersionNumber,
        versionLabel,
        employeeName: currentAssignee,
        submittedAt: nowLabel,
        submittedDate: MOCK_REFERENCE_TODAY,
        submissionNotes: payload.submissionNotes || payload.completedWorkDescription || 'Deliverable uploaded.',
        completedWorkDescription: payload.completedWorkDescription || '',
        deliverables: [newDeliverable],
        outcome: 'Submitted',
        reviewer: task.assignedBy || 'Super Admin / Admin',
        reviewedAt: null,
        feedback: '',
      };

      onTasksChange((prev) =>
        prev.map((item) => {
          if (item.id !== task.id) return item;
          const baseVersions =
            Array.isArray(item.submissionVersions) && item.submissionVersions.length > 0
              ? item.submissionVersions
              : item.deliverables?.length
                ? buildSubmissionVersions(item)
                : [];
          return {
            ...item,
            status: 'Submitted',
            progress: 100,
            deliverables: nextDeliverables,
            submissionVersions: [...baseVersions, nextVersionRecord],
            timeline: nextTimeline,
          };
        }),
      );
    }

    onLogActivity?.({
      module: 'Task Management',
      moduleRouteId: 'reviews-reports',
      activityType: 'Assignment & Workflow',
      actionDescription: `${currentAssignee} ${payload.isResubmit ? 'resubmitted' : 'submitted'} deliverable on ${task.id} for reviewer approval.`,
      relatedEntityId: task.id,
      outcome: 'Success',
      previousValues: { status: task.status },
      updatedValues: { status: 'Submitted' },
    });

    setSubmissionTask(null);
    setFeedbackBanner({
      type: 'success',
      message: `${task.id} work submitted for authorized review.`,
    });
  };

  return (
    <div className="flex flex-col gap-[16px] min-w-0">
      {/* 1. Heading */}
      <section aria-label="My Tasks header" className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[22px] sm:text-[24px] font-semibold leading-tight tracking-[-0.015em] text-[#292929]">
              My Tasks
            </h2>
            <p className="mt-1 text-[12px] text-[#666662]">
              Manage tasks assigned to <strong className="text-[#292929]">{currentAssignee}</strong> and self-assigned tasks you can submit to the organization.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-[12px] border border-[#E4E1E0] bg-white p-1">
              {[
                { id: 'all', label: 'All' },
                { id: 'assigned', label: 'Assigned' },
                { id: 'personal', label: 'Self-Assigned' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setScopeFilter(opt.id)}
                  className={`px-2.5 py-1 rounded-[8px] text-[11px] font-medium cursor-pointer transition-colors ${
                    scopeFilter === opt.id
                      ? 'bg-[#292929] text-white'
                      : 'text-[#666662] hover:text-[#292929]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingPersonalTask(null);
                setIsPersonalFormOpen(true);
              }}
              className="inline-flex h-[36px] items-center justify-center gap-1.5 rounded-[8px] bg-[#292929] px-4 text-[12px] font-medium text-white hover:bg-[#3A3A3A] transition-colors cursor-pointer"
            >
              <IconPlus className="w-[14px] h-[14px] text-[#F5D66F]" />
              <span>Add Task</span>
            </button>
          </div>
        </div>
      </section>

      {/* 2. Summary KPI Cards */}
      <section
        aria-label="My Tasks summary cards"
        className="grid grid-cols-1 min-[360px]:grid-cols-2 xl:grid-cols-4 gap-[16px]"
      >
        <KpiCard
          title="Assigned Tasks"
          value={kpis.total}
          subtitle="Personally assigned to you"
          tone="blue"
          icon={<IconTasks className="w-[18px] h-[18px]" />}
          onClick={() => handleClearFilters()}
        />
        <KpiCard
          title="In Progress"
          value={kpis.inProgress}
          subtitle={`${kpis.changesRequested} revision requested`}
          tone="yellow"
          icon={<IconAttendance className="w-[18px] h-[18px]" />}
          onClick={() => setStatusFilter('In Progress')}
        />
        <KpiCard
          title="Pending"
          value={kpis.pending}
          subtitle="Ready to start"
          tone="lavender"
          icon={<IconFilter className="w-[18px] h-[18px]" />}
          onClick={() => setStatusFilter('Pending')}
        />
        <KpiCard
          title="Completed"
          value={kpis.completed}
          subtitle="Approved & closed"
          tone="beige"
          icon={<IconCheckCircle className="w-[18px] h-[18px]" />}
          onClick={() => setStatusFilter('Completed')}
        />
      </section>

      {feedbackBanner && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#C3DEC9] bg-[#D7E8DC]/60 px-4 py-2.5 text-[12px] text-[#1F4A2E]"
        >
          <span>{feedbackBanner.message}</span>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="text-[11px] font-semibold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 3. Tabs, Search, Filters & View Toggle */}
      <section className="rounded-[16px] border border-[#E4E1E0] bg-white p-4 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E4E1E0] pb-3">
          {/* Status Scope Tabs */}
          <div
            role="tablist"
            aria-label="Personal task schedule tabs"
            className="flex flex-wrap items-center gap-1.5"
          >
            {TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={[
                    'inline-flex h-[32px] items-center gap-1.5 rounded-[8px] px-3 text-[12px] font-medium transition-colors cursor-pointer',
                    active
                      ? 'bg-[#292929] text-white'
                      : 'bg-[#F8F8F6] text-[#52524E] hover:text-[#292929]',
                  ].join(' ')}
                >
                  <span>{tab.label}</span>
                  <span
                    className={[
                      'rounded-full px-1.5 py-0.2 text-[10px] font-semibold',
                      active
                        ? 'bg-[#F5D66F] text-[#292929]'
                        : 'bg-[#E4E1E0] text-[#292929]',
                    ].join(' ')}
                  >
                    {tabCounts[tab.id]}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Card / List Toggle + Mobile Filter Toggle */}
          <div className="flex items-center gap-2 self-start sm:self-center">
            <button
              type="button"
              onClick={() => setShowMobileFilters((p) => !p)}
              aria-expanded={showMobileFilters}
              className="md:hidden inline-flex h-[32px] items-center gap-1.5 rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[11px] font-medium text-[#292929] cursor-pointer"
            >
              <IconFilter className="w-[13px] h-[13px]" />
              <span>Filters</span>
            </button>

            <div
              role="group"
              aria-label="View layout switcher"
              className="inline-flex rounded-[20px] border border-[#E4E1E0] bg-[#F8F8F6] p-0.5"
            >
              <button
                type="button"
                aria-pressed={viewMode === 'cards'}
                onClick={() => setViewMode('cards')}
                className={[
                  'inline-flex h-[28px] items-center gap-1 rounded-[8px] px-2.5 text-[11px] font-medium transition-colors cursor-pointer',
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
                  'inline-flex h-[28px] items-center gap-1 rounded-[8px] px-2.5 text-[11px] font-medium transition-colors cursor-pointer',
                  viewMode === 'list' ? 'bg-[#292929] text-white' : 'text-[#52524E]',
                ].join(' ')}
              >
                <IconList className="w-[13px] h-[13px]" />
                <span>List</span>
              </button>
            </div>
          </div>
        </div>

        {/* Search & Filters */}
        <div
          className={[
            'grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5',
            showMobileFilters ? 'grid' : 'hidden md:grid',
          ].join(' ')}
        >
          <div className="relative sm:col-span-2 lg:col-span-3">
            <IconSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-[14px] h-[14px] text-[#8A8A85]" />
            <input
              type="search"
              aria-label="Search my tasks"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search task ID, title, project..."
              className="h-[34px] w-full rounded-[20px] border border-[#E4E1E0] bg-[#F8F8F6] pl-8 pr-3 text-[12px] text-[#292929] focus:border-[#292929] focus:bg-white focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="lg:col-span-2 h-[34px] rounded-[20px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] text-[#292929] cursor-pointer"
          >
            <option value="all">All Priorities</option>
            {TASK_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by project"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="lg:col-span-2 h-[34px] rounded-[20px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] text-[#292929] cursor-pointer"
          >
            <option value="all">All Projects</option>
            {projectOptions.map((prj) => (
              <option key={prj.id} value={prj.id}>
                {prj.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="lg:col-span-2 h-[34px] rounded-[20px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] text-[#292929] cursor-pointer"
          >
            <option value="all">All Statuses</option>
            {TASK_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by date range"
            value={dateRangeFilter}
            onChange={(e) => setDateRangeFilter(e.target.value)}
            className="lg:col-span-1 h-[34px] rounded-[20px] border border-[#E4E1E0] bg-[#F8F8F6] px-2.5 text-[12px] text-[#292929] cursor-pointer"
          >
            <option value="all">Dates</option>
            <option value="today">Today</option>
            <option value="7d">±7d</option>
            <option value="30d">±30d</option>
          </select>

          <select
            aria-label="Sort tasks"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="lg:col-span-2 h-[34px] rounded-[20px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] text-[#292929] cursor-pointer"
          >
            <option value="deadline-asc">Deadline: Earliest</option>
            <option value="deadline-desc">Deadline: Latest</option>
            <option value="priority-high">Priority: High first</option>
            <option value="priority-low">Priority: Low first</option>
          </select>
        </div>

        {/* Mobile quick search visible even when extra filters collapsed */}
        {!showMobileFilters && (
          <div className="md:hidden relative">
            <IconSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-[14px] h-[14px] text-[#8A8A85]" />
            <input
              type="search"
              aria-label="Search my tasks mobile"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search task ID, title, project..."
              className="h-[34px] w-full rounded-[20px] border border-[#E4E1E0] bg-[#F8F8F6] pl-8 pr-3 text-[12px] text-[#292929]"
            />
          </div>
        )}

        {hasActiveFilters && (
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

      {/* 4. Task Cards / List View */}
      {filteredTasks.length === 0 ? (
        <div className="rounded-[16px] border border-[#E4E1E0] bg-white p-10 text-center space-y-2">
          <p className="text-[14px] font-semibold text-[#292929]">
            No personal tasks match this view
          </p>
          <p className="text-[12px] text-[#666662]">
            Try switching tabs or resetting your filters to inspect all tasks assigned to {currentAssignee}.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="mt-2 h-[34px] rounded-[8px] bg-[#292929] px-4 text-[12px] font-medium text-white cursor-pointer"
            >
              Show All Tasks
            </button>
          )}
        </div>
      ) : viewMode === 'cards' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-[16px]">
          {filteredTasks.map((task) => {
            const overdue = isTaskOverdue(task);
            const progress = getDefaultTaskProgress(task);
            const assignedBy = getTaskAssignedBy(task);
            const hasChanges = task.status === 'Changes Requested';

            return (
              <article
                key={task.id}
                className={[
                  'flex flex-col justify-between rounded-[16px] border bg-white p-4 space-y-3.5 transition-colors',
                  overdue
                    ? 'border-[#E9C1C1] bg-[#FBE4E4]/15'
                    : hasChanges
                      ? 'border-[#ECC5A1]'
                      : 'border-[#E4E1E0]',
                ].join(' ')}
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-[#6E6E6B]">
                        {task.id}
                      </span>
                      {task.isPersonal && (
                        <span className="inline-flex items-center rounded-full bg-[#E5D9E9] px-2 py-0.5 text-[10px] font-semibold text-[#292929]">
                          Self-Assigned{task.category ? ` · ${task.category}` : ''}
                        </span>
                      )}
                      <StatusBadge label={task.priority} />
                      {overdue && <StatusBadge label="Overdue" />}
                    </div>
                    <StatusBadge label={task.status} />
                  </div>

                  <div>
                    <h3 className="text-[14px] font-semibold leading-snug text-[#292929]">
                      {task.title}
                    </h3>
                    {task.description && (
                      <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[#666662]">
                        {task.description}
                      </p>
                    )}
                    <p className="mt-1 text-[12px] text-[#666662]">
                      {task.clientName || 'Internal BizLeap'}
                      {task.projectName ? ` · ${task.projectName}` : ''}
                    </p>
                  </div>

                  <div className="rounded-[10px] bg-[#F8F8F6] px-3 py-2 text-[11px] text-[#52524E] space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span>Assigned by</span>
                      <strong className="font-medium text-[#292929] truncate">{assignedBy}</strong>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span>Window</span>
                      <strong className={`font-medium ${overdue ? 'text-[#8E2A2A]' : 'text-[#292929]'}`}>
                        {formatDateShort(task.startDate)} → {formatDateShort(task.dueDate)}
                      </strong>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#666662]">Progress</span>
                      <span className="font-semibold text-[#292929]">{progress}%</span>
                    </div>
                    <ProgressBar
                      value={progress}
                      tone={overdue ? 'warning' : 'default'}
                      label={`${task.title} progress`}
                    />
                  </div>
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E4E1E0]/75 pt-3">
                  <button
                    type="button"
                    onClick={() => setSelectedTaskId(task.id)}
                    className="inline-flex h-[32px] items-center gap-1 rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[11px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
                  >
                    <IconEye className="w-[12px] h-[12px]" />
                    <span>{hasChanges ? 'View Feedback' : 'View Details'}</span>
                  </button>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {task.status === 'Pending' && (
                      <button
                        type="button"
                        onClick={() => handleStartTask(task)}
                        className="inline-flex h-[32px] items-center gap-1 rounded-[8px] bg-[#292929] px-3 text-[11px] font-medium text-white hover:bg-[#3A3A3A] cursor-pointer"
                      >
                        <span>Start Task</span>
                        <IconArrowRight className="w-[12px] h-[12px] text-[#F5D66F]" />
                      </button>
                    )}

                    {(task.status === 'In Progress' || task.status === 'Changes Requested') && (
                      <button
                        type="button"
                        onClick={() => setSubmissionTask(task)}
                        className="inline-flex h-[32px] items-center gap-1 rounded-[8px] bg-[#292929] px-3 text-[11px] font-medium text-white hover:bg-[#3A3A3A] cursor-pointer"
                      >
                        <span>{hasChanges ? 'Resubmit Work' : 'Submit Work'}</span>
                        <IconArrowRight className="w-[12px] h-[12px] text-[#F5D66F]" />
                      </button>
                    )}

                    {task.isPersonal && task.status !== 'Submitted' && task.status !== 'Completed' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPersonalTask(task);
                            setIsPersonalFormOpen(true);
                          }}
                          className="inline-flex h-[32px] items-center rounded-[8px] border border-[#E4E1E0] bg-white px-2.5 text-[11px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeletePersonalTask(task)}
                          className="inline-flex h-[32px] items-center rounded-[8px] border border-[#E6B8B8] bg-[#FBE4E4]/60 px-2.5 text-[11px] font-medium text-[#8E2A2A] hover:bg-[#FBE4E4] cursor-pointer"
                        >
                          Delete
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="rounded-[16px] border border-[#E4E1E0] bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[840px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[#E4E1E0] bg-[#F8F8F6] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#666662]">
                  <th className="py-2.5 px-3.5">Task</th>
                  <th className="py-2.5 px-3">Client &amp; Project</th>
                  <th className="py-2.5 px-3">Assigned By</th>
                  <th className="py-2.5 px-3">Priority</th>
                  <th className="py-2.5 px-3">Timeline</th>
                  <th className="py-2.5 px-3">Progress</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E1E0]/80 text-[12px]">
                {filteredTasks.map((task) => {
                  const overdue = isTaskOverdue(task);
                  const progress = getDefaultTaskProgress(task);
                  const hasChanges = task.status === 'Changes Requested';

                  return (
                    <tr
                      key={task.id}
                      className={`hover:bg-[#F8F8F6]/70 transition-colors ${overdue ? 'bg-[#FBE4E4]/15' : ''}`}
                    >
                      <td className="py-3 px-3.5 max-w-[230px]">
                        <p className="text-[10px] font-semibold text-[#6E6E6B]">{task.id}</p>
                        <p className="font-semibold text-[#292929] line-clamp-1">{task.title}</p>
                      </td>
                      <td className="py-3 px-3">
                        <p className="font-medium text-[#292929]">
                          {task.clientName || 'Internal BizLeap'}
                        </p>
                        <p className="text-[11px] text-[#666662]">{task.projectName || '—'}</p>
                      </td>
                      <td className="py-3 px-3 text-[#52524E] whitespace-nowrap">
                        {getTaskAssignedBy(task)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <StatusBadge label={task.priority} />
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <p className="text-[11px] text-[#666662]">
                          {formatDateShort(task.startDate)}
                        </p>
                        <p className={`text-[12px] font-medium ${overdue ? 'text-[#8E2A2A]' : 'text-[#292929]'}`}>
                          Due {formatDateShort(task.dueDate)}
                        </p>
                      </td>
                      <td className="py-3 px-3 min-w-[110px]">
                        <div className="flex items-center gap-2">
                          <div className="flex-1">
                            <ProgressBar value={progress} label={`${task.id} progress`} />
                          </div>
                          <span className="text-[11px] font-semibold text-[#292929]">{progress}%</span>
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-1">
                          <StatusBadge label={task.status} />
                          {overdue && <StatusBadge label="Overdue" />}
                        </div>
                      </td>
                      <td className="py-3 px-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedTaskId(task.id)}
                            className="h-[28px] rounded-[8px] border border-[#E4E1E0] bg-white px-2.5 text-[11px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
                          >
                            {hasChanges ? 'Feedback' : 'Details'}
                          </button>
                          {task.status === 'Pending' && (
                            <button
                              type="button"
                              onClick={() => handleStartTask(task)}
                              className="h-[28px] rounded-[8px] bg-[#292929] px-2.5 text-[11px] font-medium text-white hover:bg-[#3A3A3A] cursor-pointer"
                            >
                              Start
                            </button>
                          )}
                          {(task.status === 'In Progress' || task.status === 'Changes Requested') && (
                            <button
                              type="button"
                              onClick={() => setSubmissionTask(task)}
                              className="h-[28px] rounded-[8px] bg-[#292929] px-2.5 text-[11px] font-medium text-white hover:bg-[#3A3A3A] cursor-pointer"
                            >
                              {hasChanges ? 'Resubmit' : 'Submit'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Details Drawer & Work Submission Modal */}
      <PersonalTaskDetailsDrawer
        task={selectedTask}
        onClose={() => setSelectedTaskId(null)}
        onStartTask={handleStartTask}
        onUpdateProgress={handleUpdateProgress}
        onOpenSubmitModal={(t) => setSubmissionTask(t)}
      />

      <PersonalWorkSubmissionModal
        task={submissionTask}
        onClose={() => setSubmissionTask(null)}
        onSubmitWork={handleSubmitWork}
      />

      <PersonalTaskFormModal
        isOpen={isPersonalFormOpen}
        editingTask={editingPersonalTask}
        submitting={isSavingPersonal}
        onClose={() => {
          setIsPersonalFormOpen(false);
          setEditingPersonalTask(null);
        }}
        onSave={handleSavePersonalTask}
      />
    </div>
  );
}

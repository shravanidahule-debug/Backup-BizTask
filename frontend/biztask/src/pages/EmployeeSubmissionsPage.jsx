import { useMemo, useState } from 'react';
import KpiCard from '../components/dashboard/KpiCard';
import StatusBadge from '../components/dashboard/StatusBadge';
import {
  IconCheckCircle,
  IconClients,
  IconClose,
  IconEye,
  IconPaperclip,
  IconPlus,
  IconReviews,
  IconSearch,
  IconTasks,
} from '../components/icons/NavIcons';
import PersonalWorkSubmissionModal from '../components/myTasks/PersonalWorkSubmissionModal';
import SubmissionDetailsDrawer from '../components/reviews/SubmissionDetailsDrawer';
import { buildSubmissionVersions, buildTaskReviewRecords } from '../data/reviewsReportsData';
import {
  canSelfApprovePersonalTask,
  getClientApprovalLabel,
  getPersonalTasksForUser,
  isTaskOverdue,
  MOCK_REFERENCE_TODAY,
} from '../data/taskManagementData';
import { updateTask as updateTaskApi, uploadTaskDeliverable } from '../services/taskService';

const TABS = [
  { id: 'pending-submissions', label: 'Pending Submissions' },
  { id: 'submitted', label: 'Submitted Work' },
  { id: 'changes', label: 'Changes Requested' },
  { id: 'approved', label: 'Approved Work' },
  { id: 'client-review', label: 'Client Review' },
  { id: 'all', label: 'All' },
];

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
 * Portal 04 — Employee Task Submissions Module (Phase 4.1).
 * Manages pending submissions, submitted deliverables, change requests, approved work,
 * client review status, version history, and resubmissions synced with Team Lead Task Reviews.
 */
export default function EmployeeSubmissionsPage({
  user,
  authToken = '',
  employees = [],
  tasks = [],
  onTasksChange,
  onLogActivity,
  onNotifyTeamLead,
  initialReviewTaskId = null,
}) {
  const employeeName = user?.name || 'Employee';
  const [activeTab, setActiveTab] = useState('pending-submissions');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTaskToSubmitId, setSelectedTaskToSubmitId] = useState('');
  const [submissionModalTask, setSubmissionModalTask] = useState(null);
  const [selectedReviewTaskId, setSelectedReviewTaskId] = useState(initialReviewTaskId);
  const [feedbackBanner, setFeedbackBanner] = useState(null);

  const personalTasks = useMemo(
    () => getPersonalTasksForUser(tasks, employeeName),
    [tasks, employeeName],
  );

  // Tasks eligible to submit or resubmit
  const submittableTasks = useMemo(
    () =>
      personalTasks.filter(
        (t) =>
          t.status === 'Pending' ||
          t.status === 'In Progress' ||
          t.status === 'Changes Requested',
      ),
    [personalTasks],
  );

  const reviewRecordsByTaskId = useMemo(() => {
    const map = new Map();
    buildTaskReviewRecords(personalTasks, employees).forEach((rev) => {
      map.set(rev.taskId, rev);
    });
    return map;
  }, [personalTasks, employees]);

  const counts = useMemo(() => {
    const pendingSubmissions = personalTasks.filter(
      (t) => t.status === 'Pending' || t.status === 'In Progress',
    ).length;
    const submitted = personalTasks.filter(
      (t) => t.status === 'Submitted' || t.status === 'Internal Review',
    ).length;
    const changes = personalTasks.filter((t) => t.status === 'Changes Requested').length;
    const approved = personalTasks.filter((t) => t.status === 'Completed').length;
    const clientReview = personalTasks.filter((t) => t.status === 'Client Review').length;
    return {
      'pending-submissions': pendingSubmissions,
      submitted,
      changes,
      approved,
      'client-review': clientReview,
      all: personalTasks.length,
    };
  }, [personalTasks]);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return personalTasks
      .filter((t) => {
        if (
          activeTab === 'pending-submissions' &&
          t.status !== 'Pending' &&
          t.status !== 'In Progress'
        ) {
          return false;
        }
        if (
          activeTab === 'submitted' &&
          t.status !== 'Submitted' &&
          t.status !== 'Internal Review'
        ) {
          return false;
        }
        if (activeTab === 'changes' && t.status !== 'Changes Requested') return false;
        if (activeTab === 'approved' && t.status !== 'Completed') return false;
        if (activeTab === 'client-review' && t.status !== 'Client Review') return false;

        if (q) {
          const hay = `${t.id} ${t.title} ${t.projectName || ''} ${t.clientName || ''} ${t.status}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
  }, [personalTasks, activeTab, searchQuery]);

  const selectedReview = useMemo(
    () => (selectedReviewTaskId ? reviewRecordsByTaskId.get(selectedReviewTaskId) || null : null),
    [reviewRecordsByTaskId, selectedReviewTaskId],
  );

  const handleOpenQuickSubmit = () => {
    const target =
      submittableTasks.find((t) => t.id === selectedTaskToSubmitId) || submittableTasks[0];
    if (!target) {
      setFeedbackBanner({
        type: 'info',
        message: 'All currently assigned tasks have already been submitted or completed.',
      });
      return;
    }
    setSubmissionModalTask(target);
  };

  const handleSubmitWork = async (task, payload) => {
    if (!task || canSelfApprovePersonalTask(task, employeeName)) return;

    const nowLabel = formatNowLabel();
    const deliverableName = payload.attachedFile?.name || 'Deliverable Link';
    const existingVersions =
      Array.isArray(task.submissionVersions) && task.submissionVersions.length > 0
        ? task.submissionVersions
        : task.deliverables?.length
          ? buildSubmissionVersions(task)
          : [];
    const nextVersionNumber = existingVersions.length + 1;
    const versionLabel = `v${nextVersionNumber}`;

    let newDeliverable = {
      id: `del-${Date.now()}`,
      version: versionLabel,
      name: deliverableName,
      size: payload.attachedFile?.size || null,
      link: payload.deliverableLink || null,
      submittedBy: employeeName,
      date: new Date().toISOString().slice(0, 10),
      completedWorkDescription: payload.completedWorkDescription,
      submissionNotes: payload.submissionNotes,
    };

    const nextDeliverables = [...(task.deliverables || []), newDeliverable];
    const nextTimeline = [
      ...(task.timeline || []),
      {
        id: `tl-${Date.now()}`,
        text: `${employeeName} ${payload.isResubmit ? `resubmitted (${versionLabel})` : `submitted (${versionLabel})`} "${deliverableName}" for Team Lead review.`,
        timestamp: nowLabel,
      },
    ];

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
        setFeedbackBanner({
          type: 'error',
          message: err.message || 'Failed to submit deliverable.',
        });
        throw err;
      }
    } else {
      const nextVersionRecord = {
        id: `subv-${Date.now()}`,
        versionNumber: nextVersionNumber,
        versionLabel,
        employeeName,
        submittedAt: nowLabel,
        submittedDate: MOCK_REFERENCE_TODAY,
        submissionNotes: payload.submissionNotes || payload.completedWorkDescription,
        completedWorkDescription: payload.completedWorkDescription || '',
        deliverables: [newDeliverable],
        outcome: 'Submitted',
        reviewer: task.teamLeadName || 'Team Lead',
        reviewedAt: null,
        feedback: '',
      };

      onTasksChange((prev) =>
        prev.map((item) =>
          item.id === task.id
            ? {
                ...item,
                status: 'Submitted',
                progress: 100,
                deliverables: nextDeliverables,
                submissionVersions: [...existingVersions, nextVersionRecord],
                timeline: nextTimeline,
              }
            : item,
        ),
      );
    }

    onNotifyTeamLead?.({
      category: 'Task Submission',
      title: `${payload.isResubmit ? 'Revised work resubmitted' : 'Deliverable submitted'}: ${task.id}`,
      detail: `${employeeName} submitted ${versionLabel} (${deliverableName}) on "${task.title}" for review.`,
      moduleRouteId: 'reviews-reports',
      relatedRecordId: task.id,
      iconName: 'reviews-reports',
    });

    onLogActivity?.({
      module: 'Reviews & Reports',
      moduleRouteId: 'reviews-reports',
      activityType: 'Assignment & Workflow',
      actionDescription: `${employeeName} ${payload.isResubmit ? `resubmitted (${versionLabel})` : `submitted (${versionLabel})`} on ${task.id} for Team Lead review.`,
      relatedEntityId: task.id,
      outcome: 'Success',
      previousValues: { status: task.status },
      updatedValues: { status: 'Submitted', version: versionLabel },
    });

    setSubmissionModalTask(null);
    setSelectedTaskToSubmitId('');
    setFeedbackBanner({
      type: 'success',
      message: `${task.id} (${versionLabel}) submitted for Team Lead review. Team Lead Task Reviews updated.`,
    });
  };

  return (
    <div className="flex flex-col gap-[16px] min-w-0">
      {/* Header + Quick Submit Form Selector */}
      <section
        aria-label="Task Submissions header"
        className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
      >
        <div className="min-w-0">
          <h2 className="text-[22px] sm:text-[24px] font-semibold leading-tight tracking-[-0.015em] text-[#292929]">
            Task Submissions
          </h2>
          <p className="mt-1 text-[12px] text-[#666662]">
            Submit deliverables, inspect Team Lead feedback and prior versions, and resubmit revisions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {submittableTasks.length > 0 && (
            <select
              aria-label="Select task to submit"
              value={selectedTaskToSubmitId || submittableTasks[0]?.id || ''}
              onChange={(e) => setSelectedTaskToSubmitId(e.target.value)}
              className="h-[38px] max-w-full sm:max-w-[260px] rounded-[24px] border border-[#E4E1E0] bg-white px-3.5 text-[12px] font-medium text-[#292929]"
            >
              {submittableTasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.id} · {t.title}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={handleOpenQuickSubmit}
            className="inline-flex h-[38px] shrink-0 items-center gap-1.5 rounded-[8px] bg-[#292929] px-4 text-[12px] font-medium text-white hover:bg-[#3A3A3A] cursor-pointer"
          >
            <IconPlus className="w-[14px] h-[14px] text-[#F5D66F]" />
            <span>Submit Work</span>
          </button>
        </div>
      </section>

      {feedbackBanner && (
        <div
          role="status"
          className={[
            'flex items-center justify-between gap-3 rounded-[14px] border px-4 py-2.5 text-[12px]',
            feedbackBanner.type === 'info'
              ? 'border-[#E4E1E0] bg-[#F8F8F6] text-[#292929]'
              : 'border-[#C3DEC9] bg-[#D7E8DC]/55 text-[#1F4A2E]',
          ].join(' ')}
        >
          <span>{feedbackBanner.message}</span>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            aria-label="Dismiss notification"
            className="hover:opacity-75 cursor-pointer"
          >
            <IconClose className="w-[15px] h-[15px]" />
          </button>
        </div>
      )}

      {/* Summary KPI Cards */}
      <section
        aria-label="Submission summary cards"
        className="grid grid-cols-1 min-[360px]:grid-cols-2 xl:grid-cols-4 gap-[16px]"
      >
        <KpiCard
          title="Pending Submissions"
          value={counts['pending-submissions']}
          subtitle="Tasks awaiting your deliverable"
          tone="blue"
          icon={<IconTasks className="w-[18px] h-[18px]" />}
          onClick={() => setActiveTab('pending-submissions')}
        />
        <KpiCard
          title="Submitted Work"
          value={counts.submitted}
          subtitle="In Team Lead review queue"
          tone="yellow"
          icon={<IconReviews className="w-[18px] h-[18px]" />}
          onClick={() => setActiveTab('submitted')}
        />
        <KpiCard
          title="Changes Requested"
          value={counts.changes}
          subtitle="Needs revision & resubmission"
          tone="orange"
          icon={<IconClients className="w-[18px] h-[18px]" />}
          onClick={() => setActiveTab('changes')}
        />
        <KpiCard
          title="Approved Work"
          value={counts.approved}
          subtitle={`${counts['client-review']} in Client Review`}
          tone="green"
          icon={<IconCheckCircle className="w-[18px] h-[18px]" />}
          onClick={() => setActiveTab('approved')}
        />
      </section>

      {/* Tabs & Search */}
      <section
        aria-label="Submission status tabs and search"
        className="rounded-[14px] border border-[#E4E1E0] bg-white p-3.5 space-y-3"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div
            role="tablist"
            aria-label="Submission status tabs"
            className="flex flex-wrap items-center gap-1.5"
          >
            {TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={[
                    'inline-flex h-[34px] items-center gap-1.5 rounded-[8px] border px-3.5 text-[12px] font-medium transition-colors cursor-pointer',
                    active
                      ? 'border-[#292929] bg-[#292929] text-white'
                      : 'border-[#E4E1E0] bg-[#F8F8F6] text-[#52524E] hover:border-[#292929] hover:text-[#292929]',
                  ].join(' ')}
                >
                  <span>{tab.label}</span>
                  <span
                    className={[
                      'inline-flex h-4 min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-semibold',
                      active ? 'bg-[#F5D66F] text-[#292929]' : 'bg-[#E4E1E0] text-[#292929]',
                    ].join(' ')}
                  >
                    {counts[tab.id] ?? 0}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full lg:w-[280px]">
            <IconSearch className="w-[15px] h-[15px] text-[#6E6E6B] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search task ID, title, or project..."
              aria-label="Search submissions"
              className="h-[36px] w-full rounded-[24px] border border-[#E4E1E0] bg-[#F8F8F6] pl-9 pr-3.5 text-[12px] text-[#292929] focus:border-[#292929] focus:bg-white focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* Submission Cards */}
      {filteredTasks.length === 0 ? (
        <div className="rounded-[14px] border border-[#E4E1E0] bg-white px-4 py-10 text-center">
          <p className="text-[14px] font-semibold text-[#292929]">No records in this category</p>
          <p className="mt-1 text-[12px] text-[#666662]">
            Switch status tabs or adjust your search query.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-[16px]">
          {filteredTasks.map((task) => {
            const rev = reviewRecordsByTaskId.get(task.id) || null;
            const overdue = isTaskOverdue(task);
            const canSubmit =
              task.status === 'Pending' ||
              task.status === 'In Progress' ||
              task.status === 'Changes Requested';
            const latestFeedback =
              task.reviewHistory && task.reviewHistory.length > 0
                ? task.reviewHistory[task.reviewHistory.length - 1]
                : null;

            return (
              <article
                key={task.id}
                className="flex flex-col justify-between rounded-[14px] border border-[#E4E1E0] bg-white p-4 space-y-3"
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-[#6E6E6B]">{task.id}</span>
                      <StatusBadge label={task.priority} />
                      {rev && (
                        <span className="rounded-full bg-[#F8F8F6] border border-[#E4E1E0] px-2 py-0.5 text-[10px] font-semibold text-[#292929]">
                          {rev.latestVersionLabel}
                        </span>
                      )}
                    </div>
                    <StatusBadge label={task.status} />
                  </div>

                  <div>
                    <h3 className="text-[15px] font-semibold text-[#292929] leading-snug">
                      {task.title}
                    </h3>
                    <p className="mt-0.5 text-[12px] text-[#666662]">
                      {task.projectName || 'Internal Operations'} ·{' '}
                      {task.clientName || 'Internal BizLeap'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#E4E1E0]/80 bg-[#F8F8F6] px-3 py-2 text-[11px] text-[#52524E]">
                    <span>
                      Reviewer: <strong className="text-[#292929]">{task.teamLeadName}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <IconPaperclip className="w-[12px] h-[12px]" />
                      <span>{(task.deliverables || []).length} deliverables</span>
                    </span>
                  </div>

                  {task.clientApprovalRequired && (
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-[#6E6E6B]">Client Approval:</span>
                      <StatusBadge label={getClientApprovalLabel(task)} />
                    </div>
                  )}

                  {latestFeedback && (
                    <div className="rounded-[10px] border border-[#E4E1E0] bg-[#F8F8F6]/70 px-3 py-2 text-[11px] text-[#52524E]">
                      <span className="font-semibold text-[#292929]">
                        {latestFeedback.reviewer}:{' '}
                      </span>
                      <span>{latestFeedback.note}</span>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E4E1E0]/80 pt-3">
                  <span
                    className={`text-[11px] ${
                      overdue ? 'font-semibold text-[#8E2A2A]' : 'text-[#666662]'
                    }`}
                  >
                    Due {task.dueDate}
                    {overdue ? ' (Overdue)' : ''}
                  </span>

                  <div className="flex items-center gap-1.5">
                    {rev && (
                      <button
                        type="button"
                        onClick={() => setSelectedReviewTaskId(task.id)}
                        className="inline-flex h-[32px] items-center gap-1 rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[11px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
                      >
                        <IconEye className="w-[13px] h-[13px]" />
                        <span>History</span>
                      </button>
                    )}

                    {canSubmit && (
                      <button
                        type="button"
                        onClick={() => setSubmissionModalTask(task)}
                        className="h-[32px] rounded-[8px] bg-[#292929] px-3.5 text-[11px] font-medium text-white hover:bg-[#3A3A3A] cursor-pointer"
                      >
                        {task.status === 'Changes Requested' ? 'Resubmit Work' : 'Submit Work'}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Submission / Resubmission Modal */}
      <PersonalWorkSubmissionModal
        task={submissionModalTask}
        onClose={() => setSubmissionModalTask(null)}
        onSubmitWork={handleSubmitWork}
      />

      {/* Reused Submission Details & Version History Drawer (Employee read-only mode) */}
      <SubmissionDetailsDrawer
        review={selectedReview}
        viewerRole="employee"
        onClose={() => setSelectedReviewTaskId(null)}
        onEmployeeResubmit={(task) => {
          setSelectedReviewTaskId(null);
          setSubmissionModalTask(task);
        }}
      />
    </div>
  );
}

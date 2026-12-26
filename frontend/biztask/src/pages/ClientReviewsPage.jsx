import { useEffect, useMemo, useState } from 'react';
import KpiCard from '../components/dashboard/KpiCard';
import StatusBadge from '../components/dashboard/StatusBadge';
import {
  IconCheckCircle,
  IconClose,
  IconEye,
  IconLock,
  IconPaperclip,
  IconReviews,
  IconSearch,
} from '../components/icons/NavIcons';
import { buildTaskReviewRecords } from '../data/reviewsReportsData';
import { downloadTaskDeliverable, fetchTaskDeliverable, submitClientTaskReview } from '../services/taskService';

function formatTimestampNow() {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date());
}

/**
 * Portal 05 — Client Reviews & Notes Module (Task 5.3).
 * Exposes ONLY internally approved deliverables requiring or having received client review.
 * Never exposes internal drafts, Pending, In Progress, Submitted, or Internal Review items.
 */
export default function ClientReviewsPage({
  user,
  employees = [],
  tasks = [],
  onTasksChange,
  onLogActivity,
  onNotifyTeam,
  apiToken = '',
}) {
  const clientId = user?.clientId || '';
  const companyName = user?.companyName || user?.name || 'Client Workspace';
  const clientReviewerName = user?.name || 'Nikhil Malhotra';

  const [activeTab, setActiveTab] = useState('awaiting'); // 'awaiting' | 'approved' | 'changes' | 'all'
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const [previewFileId, setPreviewFileId] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [fileError, setFileError] = useState('');
  const [feedbackText, setFeedbackText] = useState('');
  const [feedbackError, setFeedbackError] = useState('');
  const [notice, setNotice] = useState(null);
  const [isSavingDecision, setIsSavingDecision] = useState(false);

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  // Strictly internally-approved / client-visible deliverables
  const clientVisibleReviews = useMemo(() => {
    const eligibleTasks = tasks.filter(
      (t) =>
        t.clientId === clientId &&
        (t.status === 'Client Review' ||
          (t.status === 'Completed' && t.clientApprovalRequired) ||
          (t.status === 'Changes Requested' && t.clientChangesRequested)),
    );
    return buildTaskReviewRecords(eligibleTasks, employees);
  }, [tasks, clientId, employees]);

  const counts = useMemo(
    () => ({
      awaiting: clientVisibleReviews.filter((r) => r.task.status === 'Client Review').length,
      approved: clientVisibleReviews.filter((r) => r.task.status === 'Completed').length,
      changes: clientVisibleReviews.filter((r) => r.task.status === 'Changes Requested').length,
      all: clientVisibleReviews.length,
    }),
    [clientVisibleReviews],
  );

  const filteredReviews = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return clientVisibleReviews.filter((rev) => {
      if (activeTab === 'awaiting' && rev.task.status !== 'Client Review') return false;
      if (activeTab === 'approved' && rev.task.status !== 'Completed') return false;
      if (activeTab === 'changes' && rev.task.status !== 'Changes Requested') return false;
      if (q) {
        const hay = `${rev.taskId} ${rev.title} ${rev.projectName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [clientVisibleReviews, activeTab, searchQuery]);

  const selectedReview = useMemo(
    () => clientVisibleReviews.find((r) => r.taskId === selectedTaskId) || null,
    [clientVisibleReviews, selectedTaskId],
  );

  const openPreview = async (task, deliverable) => {
    if (!apiToken) { setFileError('Sign in again to preview submitted files.'); return; }
    setFileError('');
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl('');
    setPreviewFileId(deliverable.id);
    try {
      const blob = await fetchTaskDeliverable(apiToken, task.id, deliverable.id, { preview: true });
      setPreviewUrl(URL.createObjectURL(blob));
    } catch (error) {
      setFileError(error.message || 'Unable to preview this submitted file.');
    }
  };

  const downloadDeliverable = async (task, deliverable) => {
    setFileError('');
    try {
      if (!apiToken) throw new Error('Sign in again to download submitted files.');
      await downloadTaskDeliverable(apiToken, task.id, deliverable);
    } catch (error) {
      setFileError(error.message || 'Unable to download this submitted file.');
      setFeedbackError(error.message || 'Unable to download this submitted file.');
    }
  };

  const handleClientDecision = async (decision) => {
    if (!selectedReview || isSavingDecision) return;
    const task = selectedReview.task;
    if (task.status !== 'Client Review') return;

    const trimmed = feedbackText.trim();
    if ((decision === 'changes' || decision === 'reject') && trimmed.length < (apiToken ? 10 : 5)) {
      setFeedbackError(apiToken ? 'Provide at least 10 characters of feedback when requesting changes or rejecting.' : 'Please provide clear feedback when requesting changes or rejecting.');
      return;
    }

    const nowLabel = formatTimestampNow();
    const nextStatus = decision === 'approve' ? 'Completed' : 'Changes Requested';
    const decisionLabel =
      decision === 'approve'
        ? 'Approved'
        : decision === 'reject'
          ? 'Rejected'
          : 'Changes Requested';

    const noteText =
      trimmed ||
      (decision === 'approve' ? `Approved by ${companyName} (${clientReviewerName}).` : '');

    setIsSavingDecision(true);
    try {
      if (apiToken) {
        const updated = await submitClientTaskReview(apiToken, task.id, { decision: decision === 'approve' ? 'approve' : decision, note: noteText });
        onTasksChange((prev) => prev.map((item) => item.id === updated.id ? updated : item));
      } else {
        onTasksChange((prev) =>
          prev.map((t) =>
            t.id === task.id
              ? {
              ...t,
              status: nextStatus,
              progress: decision === 'approve' ? 100 : 65,
              clientChangesRequested: decision !== 'approve',
              reviewHistory: [
                ...(t.reviewHistory || []),
                {
                  id: `rev-cli-${Date.now()}`,
                  version: selectedReview.latestVersionLabel,
                  reviewer: `${companyName} (Client)`,
                  decision: decisionLabel,
                  note: noteText,
                  timestamp: nowLabel,
                },
              ],
              timeline: [
                ...(t.timeline || []),
                {
                  id: `tl-cli-${Date.now()}`,
                  text:
                    decision === 'approve'
                      ? `${companyName} approved deliverable (${task.id}); task marked Completed.`
                      : `${companyName} marked ${task.id} as ${decisionLabel}: ${noteText}`,
                  timestamp: nowLabel,
                },
              ],
                }
              : t,
          ),
        );
      }
    } catch (error) {
      setFeedbackError(error.message || 'Failed to save client feedback.');
      setIsSavingDecision(false);
      return;
    }

    onNotifyTeam?.({
      category: decision === 'approve' ? 'Task Approved' : 'Revision Update',
      title: `Client ${decisionLabel}: ${task.id}`,
      detail: `${companyName} ${decisionLabel.toLowerCase()} "${task.title}".`,
      moduleRouteId: 'reviews-reports',
      relatedRecordId: task.id,
      iconName: 'reviews-reports',
    });

    onLogActivity?.({
      module: 'Reviews & Reports',
      moduleRouteId: 'reviews-notes',
      activityType: 'Approval & Decision',
      actionDescription: `${companyName} (${clientReviewerName}) marked ${task.id} as ${decisionLabel}.`,
      relatedEntityId: task.id,
      outcome: decision === 'approve' ? 'Success' : 'Warning',
      previousValues: { status: task.status },
      updatedValues: { status: nextStatus },
    });

    setFeedbackText('');
    setFeedbackError('');
    setNotice(
      decision === 'approve'
        ? `Approved ${task.id} (${task.title}). Project progress and team queues updated.`
        : `Submitted ${decisionLabel.toLowerCase()} feedback on ${task.id}. Your team has been notified.`,
    );
    setIsSavingDecision(false);
  };

  return (
    <div className="flex flex-col gap-[16px] min-w-0">
      {/* Header */}
      <section aria-label="Client Reviews and Notes header" className="min-w-0">
        <h2 className="text-[22px] sm:text-[24px] font-semibold leading-tight tracking-[-0.015em] text-[#292929]">
          Reviews &amp; Notes
        </h2>
        <p className="mt-1 text-[12px] text-[#666662]">
          Review finalized deliverables, inspect prior feedback, and approve or request revisions.
        </p>
      </section>

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-[14px] border border-[#C3DEC9] bg-[#D7E8DC]/55 px-4 py-2.5 text-[12px] text-[#1F4A2E]"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notification"
            className="hover:opacity-75 cursor-pointer"
          >
            <IconClose className="w-[15px] h-[15px]" />
          </button>
        </div>
      )}

      {/* KPIs */}
      <section
        aria-label="Client review summary cards"
        className="grid grid-cols-1 min-[360px]:grid-cols-3 gap-[16px]"
      >
        <KpiCard
          title="Awaiting Approval"
          value={counts.awaiting}
          subtitle="Ready for client sign-off"
          tone="yellow"
          icon={<IconReviews className="w-[18px] h-[18px]" />}
          onClick={() => setActiveTab('awaiting')}
        />
        <KpiCard
          title="Approved"
          value={counts.approved}
          subtitle="Signed-off deliverables"
          tone="green"
          icon={<IconCheckCircle className="w-[18px] h-[18px]" />}
          onClick={() => setActiveTab('approved')}
        />
        <KpiCard
          title="Changes Requested"
          value={counts.changes}
          subtitle="Returned for revision"
          tone="orange"
          icon={<IconClose className="w-[18px] h-[18px]" />}
          onClick={() => setActiveTab('changes')}
        />
      </section>

      {/* Tabs & Search */}
      <section className="rounded-[14px] border border-[#E4E1E0] bg-white p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div role="tablist" aria-label="Client review tabs" className="flex flex-wrap gap-1.5">
          {[
            { id: 'awaiting', label: 'Awaiting Approval', count: counts.awaiting },
            { id: 'approved', label: 'Approved', count: counts.approved },
            { id: 'changes', label: 'Changes Requested', count: counts.changes },
            { id: 'all', label: 'All', count: counts.all },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={[
                'inline-flex h-[34px] items-center gap-1.5 rounded-[8px] border px-3.5 text-[12px] font-medium cursor-pointer',
                activeTab === tab.id
                  ? 'border-[#292929] bg-[#292929] text-white'
                  : 'border-[#E4E1E0] bg-[#F8F8F6] text-[#52524E]',
              ].join(' ')}
            >
              <span>{tab.label}</span>
              <span
                className={[
                  'inline-flex h-4 min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-semibold',
                  activeTab === tab.id
                    ? 'bg-[#F5D66F] text-[#292929]'
                    : 'bg-[#E4E1E0] text-[#292929]',
                ].join(' ')}
              >
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-[260px]">
          <IconSearch className="w-[15px] h-[15px] text-[#6E6E6B] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search deliverable or project..."
            aria-label="Search client reviews"
            className="h-[36px] w-full rounded-[24px] border border-[#E4E1E0] bg-[#F8F8F6] pl-9 pr-3.5 text-[12px] text-[#292929] focus:border-[#292929] focus:bg-white focus:outline-none"
          />
        </div>
      </section>

      {/* Deliverables Grid */}
      {filteredReviews.length === 0 ? (
        <div className="rounded-[14px] border border-[#E4E1E0] bg-white px-4 py-10 text-center">
          <p className="text-[14px] font-semibold text-[#292929]">No deliverables in this view</p>
          <p className="mt-1 text-[12px] text-[#666662]">
            Only internally approved deliverables ready for client review appear here.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-[16px]">
          {filteredReviews.map((rev) => (
            <article
              key={rev.id}
              className="flex flex-col justify-between rounded-[14px] border border-[#E4E1E0] bg-white p-4 space-y-3 text-[12px]"
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-[#6E6E6B]">{rev.taskId}</span>
                    {rev.latestVersionLabel && <span className="rounded-full border border-[#E4E1E0] bg-[#F8F8F6] px-2 py-0.5 text-[10px] font-semibold text-[#292929]">{rev.latestVersionLabel}</span>}
                  </div>
                  <StatusBadge label={rev.reviewStatus} />
                </div>

                <div>
                  <h3 className="text-[15px] font-semibold text-[#292929]">{rev.title}</h3>
                  <p className="text-[11px] text-[#666662]">{rev.projectName}</p>
                  <p className="mt-1 text-[11px] text-[#52524E]">
                    Employee: <span className="font-medium text-[#292929]">{rev.task.assignedEmployee || 'Not assigned'}</span>
                    <span className="mx-1.5 text-[#A5A5A0]">·</span>
                    Team Lead: <span className="font-medium text-[#292929]">{rev.task.teamLeadName || 'Team Lead'}</span>
                  </p>
                </div>

                <div className="flex items-center justify-between rounded-[10px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 py-2 text-[11px] text-[#52524E]">
                  <span className="inline-flex items-center gap-1">
                    <IconPaperclip className="w-[12px] h-[12px]" />
                    <span>{rev.deliverables.length} deliverables</span>
                  </span>
                  <span>{rev.submittedAt ? `Submitted ${rev.submittedAt}` : 'Submission date unavailable'}</span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-[#E4E1E0]/80 pt-3">
                <span className="text-[11px] text-[#666662]">Due {rev.dueDate}</span>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTaskId(rev.taskId);
                    setFeedbackText('');
                    setFeedbackError('');
                  }}
                  className="inline-flex h-[32px] items-center gap-1.5 rounded-[8px] bg-[#292929] px-4 text-[11px] font-medium text-white hover:bg-[#3A3A3A] cursor-pointer"
                >
                  <IconEye className="w-[13px] h-[13px] text-[#F5D66F]" />
                  <span>{rev.task.status === 'Client Review' ? 'Review & Decide' : 'View Details'}</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Client Review Drawer */}
      {selectedReview && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label={`Client review for ${selectedReview.title}`}
        >
          <div onClick={() => setSelectedTaskId(null)} className="fixed inset-0 bg-[#292929]/35" />

          <div className="relative z-10 flex h-full w-full sm:max-w-[540px] flex-col bg-white border-l border-[#E4E1E0]">
            <header className="flex items-start justify-between gap-3 border-b border-[#E4E1E0] px-5 py-4 shrink-0">
              <div>
                <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                  <span className="text-[11px] font-semibold text-[#6E6E6B]">
                    {selectedReview.taskId}
                  </span>
                  <StatusBadge label={selectedReview.reviewStatus} />
                  {selectedReview.latestVersionLabel && <span className="rounded-full bg-[#F8F8F6] border border-[#E4E1E0] px-2 py-0.5 text-[10px] font-semibold">{selectedReview.latestVersionLabel}</span>}
                </div>
                <h2 className="text-[17px] font-semibold text-[#292929]">
                  {selectedReview.title}
                </h2>
                <p className="text-[12px] text-[#666662]">{selectedReview.projectName}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTaskId(null)}
                aria-label="Close client review drawer"
                className="flex h-8 w-8 items-center justify-center rounded-[6px] border border-[#E4E1E0] bg-[#F8F8F6] cursor-pointer"
              >
                <IconClose className="w-[15px] h-[15px]" />
              </button>
            </header>

            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-[12px]">
              <p className="rounded-[12px] border border-[#E4E1E0] bg-[#F8F8F6]/70 p-3.5 text-[#292929] leading-relaxed">
                {selectedReview.description}
              </p>

              <section className="grid grid-cols-2 gap-2 rounded-[12px] border border-[#E4E1E0] bg-[#F8F8F6]/70 p-3.5">
                <div>
                  <span className="text-[#6E6E6B]">Assigned Employee</span>
                  <p className="font-semibold text-[#292929]">{selectedReview.task.assignedEmployee || 'Not assigned'}</p>
                </div>
                <div>
                  <span className="text-[#6E6E6B]">Team Lead</span>
                  <p className="font-semibold text-[#292929]">{selectedReview.task.teamLeadName || 'Team Lead'}</p>
                </div>
                <div>
                  <span className="text-[#6E6E6B]">Approval Status</span>
                  <p className="font-semibold text-[#292929]">{selectedReview.task.status}</p>
                </div>
                <div>
                  <span className="text-[#6E6E6B]">Due Date</span>
                  <p className="font-semibold text-[#292929]">{selectedReview.task.dueDate || 'Not set'}</p>
                </div>
                <div>
                  <span className="text-[#6E6E6B]">Submitted</span>
                  <p className="font-semibold text-[#292929]">{selectedReview.submittedAt || 'Not available'}</p>
                </div>
                <div>
                  <span className="text-[#6E6E6B]">Last Updated</span>
                  <p className="font-semibold text-[#292929]">{selectedReview.task.updatedAt ? new Date(selectedReview.task.updatedAt).toLocaleDateString() : 'Not available'}</p>
                </div>
              </section>

              {/* Deliverables */}
              <section className="space-y-2">
                <h3 className="text-[13px] font-semibold text-[#292929]">
                  Deliverables ({selectedReview.deliverables.length})
                </h3>
                {selectedReview.deliverables.map((del) => {
                  const open = previewFileId === del.id;
                  return (
                    <div
                      key={del.id}
                      className="rounded-[12px] border border-[#E4E1E0] bg-white p-3 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#292929]">{del.name}</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => previewFileId === del.id ? (setPreviewFileId(null), setPreviewUrl('')) : openPreview(selectedReview.task, del)}
                            className="h-[28px] rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[11px] font-medium cursor-pointer"
                          >
                            {open ? 'Hide' : 'Preview'}
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadDeliverable(selectedReview.task, del)}
                            className="h-[28px] rounded-[8px] bg-[#292929] px-3 text-[11px] font-medium text-white cursor-pointer"
                          >
                            Download
                          </button>
                        </div>
                      </div>
                      {open && <div className="overflow-hidden rounded-[8px] border border-[#E4E1E0] bg-white">
                        {fileError ? <p role="alert" className="p-3 text-[11px] text-[#8E2A2A]">{fileError}</p> : previewUrl ? <iframe title={`Preview ${del.name}`} src={previewUrl} className="h-[420px] w-full" /> : <p className="p-3 text-[11px] text-[#52524E]">Loading preview…</p>}
                      </div>}
                    </div>
                  );
                })}
              </section>

              {/* Client Feedback & Review History */}
              <section className="space-y-2">
                <h3 className="text-[13px] font-semibold text-[#292929]">
                  Review History ({selectedReview.reviewHistory.length})
                </h3>
                {selectedReview.reviewHistory.length > 0 ? (
                  <ul className="space-y-2">
                    {selectedReview.reviewHistory.map((item) => (
                      <li
                        key={item.id}
                        className="rounded-[10px] border border-[#E4E1E0] bg-[#F8F8F6]/70 p-3"
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="font-semibold text-[#292929]">{item.reviewer}</span>
                          <StatusBadge label={item.decision} />
                        </div>
                        <p className="text-[#52524E]">{item.note}</p>
                        <p className="mt-1 text-[10px] text-[#8A8A85]">{item.timestamp}</p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[#666662]">No review feedback recorded yet.</p>
                )}
              </section>

              {/* Decision Controls */}
              {selectedReview.task.status === 'Client Review' ? (
                <section className="rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] p-4 space-y-3">
                  <h3 className="text-[13px] font-semibold text-[#292929]">Your Decision</h3>
                  <textarea
                    rows={3}
                    aria-label="Client review feedback"
                    value={feedbackText}
                    onChange={(e) => {
                      setFeedbackText(e.target.value);
                      if (feedbackError) setFeedbackError('');
                    }}
                    placeholder="Add approval notes or required revision details..."
                    className="w-full rounded-[12px] border border-[#E4E1E0] bg-white px-3 py-2 text-[#292929]"
                  />
                  {feedbackError && (
                    <p role="alert" className="text-[11px] font-medium text-[#8E2A2A]">
                      {feedbackError}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleClientDecision('approve')}
                      className="h-[34px] rounded-[8px] bg-[#292929] px-4 text-[12px] font-medium text-white hover:bg-[#3A3A3A] cursor-pointer"
                    >
                      Approve Work
                    </button>
                    <button
                      type="button"
                      onClick={() => handleClientDecision('changes')}
                      className="h-[34px] rounded-[8px] border border-[#ECC5A1] bg-white px-3.5 text-[12px] font-medium text-[#9A4A12] cursor-pointer"
                    >
                      Request Changes
                    </button>
                    <button
                      type="button"
                      onClick={() => handleClientDecision('reject')}
                      className="h-[34px] rounded-[8px] border border-[#E9C1C1] bg-white px-3.5 text-[12px] font-medium text-[#8E2A2A] cursor-pointer"
                    >
                      Reject
                    </button>
                  </div>
                </section>
              ) : (
                <div className="flex items-center gap-2 rounded-[12px] border border-[#E4E1E0] bg-[#F8F8F6] px-3.5 py-2.5 text-[11px] text-[#52524E]">
                  <IconLock className="w-[14px] h-[14px] shrink-0" />
                  <span>
                    Current status: <strong className="text-[#292929]">{selectedReview.reviewStatus}</strong>
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

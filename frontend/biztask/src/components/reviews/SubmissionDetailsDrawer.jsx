import { useEffect, useState } from 'react';
import { buildInitials } from '../../data/employeeManagementData';
import { getClientApprovalLabel, isTaskOverdue } from '../../data/taskManagementData';
import StatusBadge from '../dashboard/StatusBadge';
import EmployeeAvatar from '../employees/EmployeeAvatar';
import {
  IconChevronDown,
  IconClose,
  IconExternalLink,
  IconLock,
  IconPaperclip,
} from '../icons/NavIcons';
import ReviewDecisionConfirmModal from './ReviewDecisionConfirmModal';
import { downloadTaskDeliverable, fetchTaskDeliverable } from '../../services/taskService';

/**
 * Structured right-side drawer displaying task description, instructions, employee submission,
 * deliverables & links with preview/download, collapsed-by-default submission version history,
 * review feedback history, activity timeline, and workflow-compliant review actions.
 */
export default function SubmissionDetailsDrawer({
  review,
  onClose,
  onApplyReviewDecision,
  currentReviewerName = '',
  useDirectReviewActions = false,
  viewerRole = 'reviewer',
  onEmployeeResubmit = null,
  authToken = '',
}) {
  if (!review) return null;
  return (
    <SubmissionDetailsDrawerContent
      key={`${review.id}-${review.task.status}-${review.submissionVersionCount}`}
      review={review}
      onClose={onClose}
      onApplyReviewDecision={onApplyReviewDecision}
      currentReviewerName={currentReviewerName}
      useDirectReviewActions={useDirectReviewActions}
      viewerRole={viewerRole}
      onEmployeeResubmit={onEmployeeResubmit}
      authToken={authToken}
    />
  );
}

function SubmissionDetailsDrawerContent({
  review,
  onClose,
  onApplyReviewDecision,
  currentReviewerName,
  useDirectReviewActions,
  viewerRole,
  onEmployeeResubmit,
  authToken,
}) {
  const [reviewComment, setReviewComment] = useState('');
  const [commentError, setCommentError] = useState('');
  const [previewDeliverableId, setPreviewDeliverableId] = useState(null);
  const [downloadNotice, setDownloadNotice] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewError, setPreviewError] = useState('');
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [downloadingDeliverableId, setDownloadingDeliverableId] = useState(null);
  const [isVersionHistoryOpen, setIsVersionHistoryOpen] = useState(false); // Collapsed by default
  const [expandedVersionId, setExpandedVersionId] = useState(null);
  const [confirmState, setConfirmState] = useState(null);

  useEffect(() => {
    const handleEsc = (e) => {
      if (e.key === 'Escape' && !confirmState) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [onClose, confirmState]);

  const { task } = review;
  const overdue = isTaskOverdue(task);
  const isSelfSubmission =
    Boolean(currentReviewerName) && review.employeeName === currentReviewerName;
  const employeeInitials =
    review.employeeInitials || buildInitials(review.employeeName);
  const versionsDesc = [...(review.submissionVersions || [])].reverse();

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    setPreviewUrl('');
    setPreviewError('');
    if (!previewDeliverableId) return undefined;
    const deliverable = review.deliverables.find((item) => item.id === previewDeliverableId);
    if (!deliverable?.storageKey) {
      setPreviewError('This submission has no stored file. It may have been submitted before file storage was enabled.');
      return undefined;
    }
    if (!/\.pdf$/i.test(deliverable.name || '') && deliverable.type !== 'application/pdf') {
      setPreviewError('Inline preview is available for PDF files. Download this file to open it.');
      return undefined;
    }
    if (!authToken) {
      setPreviewError('Sign in again to preview this file.');
      return undefined;
    }
    setIsPreviewLoading(true);
    fetchTaskDeliverable(authToken, review.task.id, deliverable.id, { preview: true })
      .then((blob) => {
        if (!active) return;
        if (blob.type && blob.type !== 'application/pdf') throw new Error('The stored file is not a PDF.');
        objectUrl = window.URL.createObjectURL(blob);
        setPreviewUrl(objectUrl);
      })
      .catch((error) => {
        if (active) setPreviewError(error.message || 'Failed to load PDF preview.');
      })
      .finally(() => {
        if (active) setIsPreviewLoading(false);
      });
    return () => {
      active = false;
      if (objectUrl) window.URL.revokeObjectURL(objectUrl);
    };
  }, [previewDeliverableId, review.deliverables, review.task.id, authToken]);

  const handleDownloadDeliverable = async (deliverable) => {
    setDownloadingDeliverableId(deliverable.id);
    setDownloadNotice('');
    setDownloadError('');
    try {
      await downloadTaskDeliverable(authToken, review.task.id, deliverable);
      setDownloadNotice(`Downloaded ${deliverable.name}.`);
    } catch (error) {
      setDownloadError(error.message || `Failed to download ${deliverable.name}.`);
    } finally {
      setDownloadingDeliverableId(null);
    }
  };

  const handleActionClick = (decisionType) => {
    if (isSelfSubmission) {
      setCommentError('Team Leads cannot approve or review their own submitted work.');
      return;
    }

    const trimmed = reviewComment.trim();
    if (decisionType === 'changes' && trimmed.length < 10) {
      setCommentError(
        'Please provide meaningful written revision feedback (at least 10 characters).',
      );
      return;
    }

    if (useDirectReviewActions && (decisionType === 'approve-internal' || decisionType === 'changes')) {
      setConfirmState({
        review,
        decisionType,
        comment: trimmed,
      });
      return;
    }

    onApplyReviewDecision(task, decisionType, trimmed);
    setReviewComment('');
    setCommentError('');
  };

  const handleConfirmDecision = () => {
    if (!confirmState) return;
    onApplyReviewDecision(
      confirmState.review.task,
      confirmState.decisionType,
      confirmState.comment,
    );
    setConfirmState(null);
    setReviewComment('');
    setCommentError('');
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex justify-end"
        role="dialog"
        aria-modal="true"
        aria-label={`Submission details for ${review.title}`}
      >
        <div
          className="fixed inset-0 bg-[#292929]/35"
          onClick={onClose}
          aria-hidden="true"
        />

        <div className="relative z-10 flex h-full w-full sm:max-w-[580px] flex-col bg-white border-l border-[#E4E1E0]">
          <header className="border-b border-[#E4E1E0] px-5 py-4 shrink-0">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 mb-2">
                  <span className="text-[11px] font-semibold text-[#6E6E6B]">{review.taskId}</span>
                  <StatusBadge label={review.reviewStatus} />
                  <StatusBadge label={review.priority} />
                  <span
                    className={[
                      'inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-semibold',
                      review.isRevisedSubmission
                        ? 'bg-[#E5D9E9] text-[#3C2847]'
                        : 'bg-[#CBD9E6]/85 text-[#1F3448]',
                    ].join(' ')}
                  >
                    {review.isRevisedSubmission ? 'Revised' : 'New'} · {review.latestVersionLabel}
                  </span>
                </div>
                <h2 className="text-[18px] font-semibold leading-snug text-[#292929]">
                  {review.title}
                </h2>
                <p className="mt-1 text-[12px] text-[#666662]">
                  {review.projectName} · {review.clientName} · {review.department}
                </p>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close submission drawer"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border border-[#E4E1E0] text-[#52524E] hover:bg-[#F8F8F6] cursor-pointer"
              >
                <IconClose className="w-[16px] h-[16px]" />
              </button>
            </div>
          </header>

          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
            {/* Task Description, Instructions, Priority & Deadline */}
            <section className="rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6]/75 p-4 space-y-3">
              <div className="space-y-2">
                <p className="text-[13px] leading-relaxed text-[#292929]">{review.description}</p>
                {review.instructions && (
                  <div className="rounded-[10px] border border-[#E4E1E0] bg-white px-3 py-2.5 text-[12px]">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-[#6E6E6B]">
                      Task Instructions
                    </p>
                    <p className="mt-0.5 text-[#52524E] leading-relaxed">{review.instructions}</p>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-[#E4E1E0] pt-3 text-[12px]">
                <div className="flex items-center gap-2.5 min-w-0">
                  <EmployeeAvatar
                    name={review.employeeName}
                    initials={employeeInitials}
                    avatarUrl={review.employeeAvatarUrl}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <p className="text-[11px] text-[#6E6E6B]">Submitted By</p>
                    <p className="truncate font-semibold text-[#292929]">{review.employeeName}</p>
                    <p className="text-[11px] text-[#666662]">{review.submittedAt}</p>
                  </div>
                </div>

                <div className="space-y-1">
                  <div>
                    <p className="text-[11px] text-[#6E6E6B]">Deadline & Client Approval</p>
                    <p className={`font-semibold ${overdue ? 'text-[#8E2A2A]' : 'text-[#292929]'}`}>
                      Due {review.dueDate || '—'} {overdue ? '· Overdue' : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge label={getClientApprovalLabel(task)} />
                    <span className="text-[11px] text-[#666662]">
                      ({review.clientApprovalRequired ? 'Client approval required' : 'Internal sign-off only'})
                    </span>
                  </div>
                </div>
              </div>
            </section>

            {/* Employee Submission Notes */}
            <section>
              <h3 className="text-[13px] font-semibold text-[#292929] mb-1.5">
                Submission Notes ({review.latestVersionLabel})
              </h3>
              <div className="rounded-[12px] border border-[#E4E1E0] bg-white px-3.5 py-2.5 text-[12px] text-[#52524E] space-y-1.5">
                {review.completedWorkDescription && (
                  <p className="font-medium text-[#292929]">{review.completedWorkDescription}</p>
                )}
                <p>{review.submissionNotes}</p>
              </div>
            </section>

            {/* Submitted Deliverables & Deliverable Links */}
            <section>
              <div className="flex items-center justify-between gap-2 mb-2">
                <h3 className="text-[13px] font-semibold text-[#292929]">
                  Submitted Files & Links ({review.deliverables.length})
                </h3>
                {downloadNotice && (
                  <span className="text-[11px] font-medium text-[#1F4A2E]">{downloadNotice}</span>
                )}
                {downloadError && <span role="alert" className="text-[11px] font-medium text-[#8E2A2A]">{downloadError}</span>}
              </div>

              {review.deliverables.length > 0 ? (
                <ul className="space-y-2.5">
                  {review.deliverables.map((del) => {
                    const isPreviewOpen = previewDeliverableId === del.id;
                    return (
                      <li
                        key={del.id}
                        className="rounded-[12px] border border-[#E4E1E0] bg-white p-3 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <IconPaperclip className="w-[14px] h-[14px] shrink-0 text-[#6E6E6B]" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <p className="truncate text-[12px] font-semibold text-[#292929]">
                                  {del.name}
                                </p>
                                {del.version && (
                                  <span className="rounded-full bg-[#F8F8F6] border border-[#E4E1E0] px-1.5 py-0.2 text-[10px] font-medium text-[#52524E]">
                                    {del.version}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-[#666662]">
                                Uploaded by {del.submittedBy} · {del.date}
                                {del.size ? ` · ${del.size}` : ''}
                              </p>
                              {del.link && (
                                <a
                                  href={del.link}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#1F3448] underline underline-offset-2"
                                >
                                  <span>Open deliverable link</span>
                                  <IconExternalLink className="w-[11px] h-[11px]" />
                                </a>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewDeliverableId((prev) => (prev === del.id ? null : del.id))
                              }
                              className="h-[30px] rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[11px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
                            >
                              {isPreviewOpen ? 'Hide Preview' : 'Preview'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownloadDeliverable(del)}
                              disabled={downloadingDeliverableId === del.id}
                              className="h-[30px] rounded-[8px] bg-[#292929] px-3 text-[11px] font-medium text-white hover:bg-[#3A3A3A] disabled:opacity-50 cursor-pointer"
                            >
                              {downloadingDeliverableId === del.id ? 'Downloading…' : 'Download'}
                            </button>
                          </div>
                        </div>

                        {isPreviewOpen && (
                          <div className="hidden rounded-[10px] border border-[#E4E1E0] bg-[#F8F8F6] p-3 text-[11px] text-[#52524E]">
                            <p className="font-semibold text-[#292929]">Deliverable File Preview</p>
                            <p className="mt-1">
                              Asset: <span className="font-medium text-[#292929]">{del.name}</span> ·
                              Author: {del.submittedBy}. File preview is currently unavailable.
                            </p>
                          </div>
                        )}
                        {isPreviewOpen && (
                          <div className="overflow-hidden rounded-[10px] border border-[#E4E1E0] bg-[#F8F8F6]">
                            <div className="border-b border-[#E4E1E0] px-3 py-2 text-[11px] text-[#52524E]">
                              <p className="font-semibold text-[#292929]">Deliverable File Preview</p>
                              <p className="mt-0.5">{del.name} · {del.submittedBy}</p>
                            </div>
                            {isPreviewLoading ? (
                              <p className="p-4 text-[12px] text-[#52524E]">Loading PDF preview…</p>
                            ) : previewError ? (
                              <p role="alert" className="p-4 text-[12px] text-[#8E2A2A]">{previewError}</p>
                            ) : previewUrl ? (
                              <iframe title={`PDF preview: ${del.name}`} src={previewUrl} className="h-[min(68vh,720px)] w-full bg-white" />
                            ) : null}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-[12px] text-[#666662]">No deliverable files attached.</p>
              )}
            </section>

            {/* Collapsible Version History (collapsed by default) */}
            <section className="rounded-[14px] border border-[#E4E1E0] bg-white overflow-hidden">
              <button
                type="button"
                aria-expanded={isVersionHistoryOpen}
                onClick={() => setIsVersionHistoryOpen((prev) => !prev)}
                className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left bg-[#F8F8F6]/70 hover:bg-[#F8F8F6] transition-colors cursor-pointer"
              >
                <div>
                  <h3 className="text-[13px] font-semibold text-[#292929]">
                    Submission Version History ({versionsDesc.length})
                  </h3>
                  <p className="text-[11px] text-[#666662]">
                    {isVersionHistoryOpen
                      ? 'Preserved chronological submission versions, reviewer outcomes, and attachments'
                      : 'Click to inspect prior submission versions and review feedback'}
                  </p>
                </div>
                <IconChevronDown
                  className={`w-[16px] h-[16px] text-[#52524E] transition-transform duration-150 ${
                    isVersionHistoryOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {isVersionHistoryOpen && (
                <div className="border-t border-[#E4E1E0] p-3.5 space-y-2.5">
                  {versionsDesc.map((ver, idx) => {
                    const verExpanded = expandedVersionId === ver.id || idx === 0;
                    return (
                      <div
                        key={ver.id || `${ver.versionLabel}-${idx}`}
                        className="rounded-[12px] border border-[#E4E1E0] bg-[#F8F8F6]/50 p-3 space-y-2 text-[12px]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-[#292929]">
                              {ver.versionLabel}
                            </span>
                            <span className="text-[11px] text-[#52524E]">
                              by {ver.employeeName}
                            </span>
                            <StatusBadge label={ver.outcome || 'Submitted'} />
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] text-[#8A8A85]">{ver.submittedAt}</span>
                            {versionsDesc.length > 1 && idx > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedVersionId((prev) => (prev === ver.id ? null : ver.id))
                                }
                                className="text-[11px] font-medium text-[#292929] underline underline-offset-2 cursor-pointer"
                              >
                                {verExpanded ? 'Hide' : 'Inspect'}
                              </button>
                            )}
                          </div>
                        </div>

                        {verExpanded && (
                          <div className="space-y-1.5 border-t border-[#E4E1E0]/75 pt-2">
                            <p className="text-[#52524E]">
                              <span className="font-medium text-[#292929]">Submission note: </span>
                              {ver.submissionNotes}
                            </p>
                            {ver.feedback && (
                              <p className="text-[#52524E]">
                                <span className="font-medium text-[#292929]">
                                  Feedback ({ver.reviewer || review.reviewerName}):{' '}
                                </span>
                                {ver.feedback}
                              </p>
                            )}
                            {ver.deliverables && ver.deliverables.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                {ver.deliverables.map((d) => (
                                  <span
                                    key={d.id || d.name}
                                    className="inline-flex items-center gap-1 rounded-full border border-[#E4E1E0] bg-white px-2.5 py-0.5 text-[10px] text-[#292929]"
                                  >
                                    <IconPaperclip className="w-[10px] h-[10px]" />
                                    <span>{d.name}</span>
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Previous Review Feedback */}
            <section>
              <h3 className="text-[13px] font-semibold text-[#292929] mb-2">
                Previous Review Feedback ({review.reviewHistory.length})
              </h3>
              {review.reviewHistory.length > 0 ? (
                <ul className="space-y-2">
                  {review.reviewHistory.map((item) => (
                    <li
                      key={item.id}
                      className="rounded-[12px] border border-[#E4E1E0] bg-[#F8F8F6]/70 p-3 text-[12px]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                        <span className="font-semibold text-[#292929]">{item.reviewer}</span>
                        <StatusBadge
                          label={item.decision}
                          variant={
                            item.decision === 'Approved Internally'
                              ? 'Internally Approved'
                              : item.decision
                          }
                        />
                      </div>
                      <p className="text-[#52524E]">{item.note}</p>
                      <p className="mt-1 text-[10px] text-[#8A8A85]">{item.timestamp}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[12px] text-[#666662]">No review feedback recorded yet.</p>
              )}
            </section>

            {/* Activity Timeline */}
            <section>
              <h3 className="text-[13px] font-semibold text-[#292929] mb-2">
                Review Activity Timeline
              </h3>
              <ol className="space-y-2">
                {review.timeline.map((t) => (
                  <li key={t.id} className="flex items-start gap-2.5 text-[12px]">
                    <span
                      aria-hidden="true"
                      className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#292929]"
                    />
                    <div>
                      <p className="text-[#292929]">{t.text}</p>
                      <p className="text-[10px] text-[#8A8A85]">{t.timestamp}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </section>

            {/* Workflow-compliant Review Controls */}
            {viewerRole === 'employee' ? (
              <div className="rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] p-4 space-y-2.5">
                <div className="flex items-start gap-2.5 text-[12px] text-[#52524E]">
                  <IconLock className="w-[15px] h-[15px] mt-0.5 shrink-0 text-[#292929]" />
                  <div>
                    <p className="font-semibold text-[#292929]">
                      {task.status === 'Changes Requested'
                        ? 'Revision Requested by Reviewer'
                        : task.status === 'Completed'
                          ? 'Submission Approved & Completed'
                          : task.status === 'Client Review'
                            ? 'Approved Internally · Awaiting Client Review'
                            : `Submitted for Review (${review.reviewerName})`}
                    </p>
                    <p className="mt-0.5 text-[11px]">
                      Employees cannot approve their own submissions or bypass mandatory internal/client review stages.
                    </p>
                  </div>
                </div>
                {task.status === 'Changes Requested' && onEmployeeResubmit && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => onEmployeeResubmit(task)}
                      className="h-[34px] rounded-[8px] bg-[#292929] px-4 text-[12px] font-medium text-white hover:bg-[#3A3A3A] cursor-pointer"
                    >
                      Resubmit Revised Work
                    </button>
                  </div>
                )}
              </div>
            ) : isSelfSubmission ? (
              <div className="flex items-start gap-2.5 rounded-[12px] border border-[#E9C1C1] bg-[#FBE4E4]/45 px-3.5 py-3 text-[12px] text-[#8E2A2A]">
                <IconLock className="w-[15px] h-[15px] mt-0.5 shrink-0" />
                <div>
                  <p className="font-semibold">Self-Approval Not Permitted</p>
                  <p className="mt-0.5 text-[11px]">
                    Team Leads cannot approve or review their own submitted deliverables. Personal
                    submissions must be reviewed by Super Admin or Admin.
                  </p>
                </div>
              </div>
            ) : review.canReviewInternally ? (
              <section className="rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[13px] font-semibold text-[#292929]">Review Feedback</h3>
                  <span className="text-[11px] text-[#666662]">
                    Required for Request Changes · Optional for Approval
                  </span>
                </div>

                <textarea
                  rows={3}
                  aria-label="Review feedback"
                  value={reviewComment}
                  onChange={(e) => {
                    setReviewComment(e.target.value);
                    if (commentError) setCommentError('');
                  }}
                  placeholder="Write specific review notes or required revision details for the employee..."
                  className="w-full rounded-[12px] border border-[#E4E1E0] bg-white px-3 py-2 text-[12px] text-[#292929] focus:border-[#292929] focus:outline-none"
                />
                {commentError && (
                  <p role="alert" className="text-[11px] font-medium text-[#8E2A2A]">
                    {commentError}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {useDirectReviewActions ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleActionClick('approve-internal')}
                        className="h-[36px] rounded-[8px] bg-[#292929] px-4 text-[12px] font-medium text-white hover:bg-[#3A3A3A] cursor-pointer"
                      >
                        Approve Work
                      </button>
                      <button
                        type="button"
                        onClick={() => handleActionClick('changes')}
                        className="h-[36px] rounded-[8px] border border-[#E9C1C1] bg-white px-4 text-[12px] font-medium text-[#8E2A2A] hover:bg-[#FBE4E4]/50 cursor-pointer"
                      >
                        Request Changes
                      </button>
                    </>
                  ) : task.status === 'Submitted' ? (
                    <button
                      type="button"
                      onClick={() => handleActionClick('start-internal')}
                      className="h-[34px] rounded-[8px] border border-[#E4E1E0] bg-white px-3.5 text-[12px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
                    >
                      Move to Internal Review
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => handleActionClick('approve-internal')}
                        className="h-[34px] rounded-[8px] bg-[#292929] px-4 text-[12px] font-medium text-white hover:bg-[#3A3A3A] cursor-pointer"
                      >
                        {review.clientApprovalRequired
                          ? 'Approve Internally -> Client Review'
                          : 'Approve & Mark Completed'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleActionClick('changes')}
                        className="h-[34px] rounded-[8px] border border-[#E9C1C1] bg-white px-3.5 text-[12px] font-medium text-[#8E2A2A] hover:bg-[#FBE4E4]/50 cursor-pointer"
                      >
                        Request Changes
                      </button>
                    </>
                  )}
                </div>
              </section>
            ) : review.isClientPending ? (
              <div className="flex items-start gap-2.5 rounded-[12px] border border-[#D7CCB1] bg-[#E7DDC5]/45 px-3.5 py-3 text-[12px] text-[#3F3522]">
                <IconLock className="w-[15px] h-[15px] mt-0.5 shrink-0" />
                <div>
                  <p className="font-semibold">Awaiting Client Approval</p>
                  <p className="mt-0.5 text-[11px]">
                    Internal review is complete. This deliverable requires Client Portal sign-off and
                    cannot be marked Completed internally.
                  </p>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <ReviewDecisionConfirmModal
        decisionState={confirmState}
        onCancel={() => setConfirmState(null)}
        onConfirm={handleConfirmDecision}
      />
    </>
  );
}

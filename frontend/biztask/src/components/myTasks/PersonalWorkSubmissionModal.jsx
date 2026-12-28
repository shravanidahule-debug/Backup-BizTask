import { useEffect, useState } from 'react';
import { getTaskAssignedBy } from '../../data/taskManagementData';
import StatusBadge from '../dashboard/StatusBadge';
import { IconClose, IconPaperclip, IconTrash } from '../icons/NavIcons';

function formatFileSize(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isValidHttpUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Compact work submission / resubmission modal for personally assigned tasks.
 * Stores mock deliverable metadata in state until backend upload endpoints are connected.
 */
export default function PersonalWorkSubmissionModal({ task, onClose, onSubmitWork }) {
  useEffect(() => {
    if (!task) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [task, onClose]);

  if (!task) return null;

  return (
    <PersonalWorkSubmissionContent
      key={task.id}
      task={task}
      onClose={onClose}
      onSubmitWork={onSubmitWork}
    />
  );
}

function PersonalWorkSubmissionContent({ task, onClose, onSubmitWork }) {
  const isResubmit = task.status === 'Changes Requested';
  const [completedWorkDescription, setCompletedWorkDescription] = useState('');
  const [submissionNotes, setSubmissionNotes] = useState('');
  const [deliverableLink, setDeliverableLink] = useState('');
  const [attachedFile, setAttachedFile] = useState(null);
  const [errors, setErrors] = useState({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const handleFileChange = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const baseInfo = {
      name: file.name,
      size: formatFileSize(file.size),
      type: file.type || 'application/octet-stream',
      file,
      previewUrl: null,
    };

    if (file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = () => {
        setAttachedFile({
          ...baseInfo,
          previewUrl: typeof reader.result === 'string' ? reader.result : null,
        });
      };
      reader.readAsDataURL(file);
    } else {
      setAttachedFile(baseInfo);
    }
    setErrors((prev) => ({ ...prev, deliverable: undefined }));
    event.target.value = '';
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setSubmitError('');
    const nextErrors = {};

    if (!completedWorkDescription.trim()) {
      nextErrors.completedWorkDescription = 'Describe the completed work prior to submission.';
    }
    if (!submissionNotes.trim()) {
      nextErrors.submissionNotes = 'Include brief notes for the reviewer.';
    }

    const trimmedLink = deliverableLink.trim();
    if (trimmedLink && !isValidHttpUrl(trimmedLink)) {
      nextErrors.deliverableLink = 'Enter a valid http:// or https:// deliverable link.';
    }

    if (!attachedFile && !trimmedLink) {
      nextErrors.deliverable =
        'Attach a deliverable file or provide a valid deliverable link.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setIsSubmitting(true);
    try {
      await onSubmitWork(task, {
        completedWorkDescription: completedWorkDescription.trim(),
        submissionNotes: submissionNotes.trim(),
        deliverableLink: trimmedLink || null,
        attachedFile,
        isResubmit,
      });
    } catch (error) {
      setSubmitError(error?.message || 'Work could not be submitted. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isResubmit ? 'Resubmit Work' : 'Submit Work'}
    >
      <div onClick={onClose} className="fixed inset-0 bg-black/45" />

      <div className="relative z-10 flex max-h-[92vh] w-full max-w-[520px] flex-col rounded-[20px] border border-[#E4E1E0] bg-white overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#E4E1E0] px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-[#6E6E6B]">{task.id}</span>
              <StatusBadge label={task.status} />
            </div>
            <h2 className="mt-1 text-[17px] font-semibold text-[#292929]">
              {isResubmit ? 'Resubmit Revised Work' : 'Submit Work for Review'}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close submission modal"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] border border-[#E4E1E0] bg-[#F8F8F6] text-[#292929] hover:border-[#292929] cursor-pointer"
          >
            <IconClose className="w-[15px] h-[15px]" />
          </button>
        </div>

        {/* Form Body */}
        <form
          id="personal-work-submission-form"
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto px-5 py-4 space-y-4"
        >
          <div className="rounded-[12px] border border-[#E4E1E0] bg-[#F8F8F6] p-3 text-[12px]">
            <p className="font-semibold text-[#292929]">{task.title}</p>
            <p className="mt-0.5 text-[11px] text-[#666662]">
              Reviewer: <strong className="text-[#292929]">{getTaskAssignedBy(task)}</strong> · Self-approval disabled
            </p>
          </div>

          <div>
            <label
              htmlFor="sub-work-desc"
              className="block text-[12px] font-medium text-[#292929] mb-1"
            >
              Completed Work Description <span className="text-[#8E2A2A]">*</span>
            </label>
            <textarea
              id="sub-work-desc"
              rows={3}
              value={completedWorkDescription}
              onChange={(e) => {
                setCompletedWorkDescription(e.target.value);
                if (errors.completedWorkDescription) {
                  setErrors((er) => ({ ...er, completedWorkDescription: undefined }));
                }
              }}
              placeholder="Summarize what was completed or updated..."
              className="w-full rounded-[12px] border border-[#E4E1E0] bg-white p-3 text-[13px] text-[#292929] focus:border-[#292929] focus:outline-none"
            />
            {errors.completedWorkDescription && (
              <p className="mt-1 text-[11px] text-[#8E2A2A]">
                {errors.completedWorkDescription}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="sub-notes"
              className="block text-[12px] font-medium text-[#292929] mb-1"
            >
              Submission Notes <span className="text-[#8E2A2A]">*</span>
            </label>
            <textarea
              id="sub-notes"
              rows={2}
              value={submissionNotes}
              onChange={(e) => {
                setSubmissionNotes(e.target.value);
                if (errors.submissionNotes) {
                  setErrors((er) => ({ ...er, submissionNotes: undefined }));
                }
              }}
              placeholder="Add verification notes or instructions for your reviewer..."
              className="w-full rounded-[12px] border border-[#E4E1E0] bg-white p-3 text-[13px] text-[#292929] focus:border-[#292929] focus:outline-none"
            />
            {errors.submissionNotes && (
              <p className="mt-1 text-[11px] text-[#8E2A2A]">{errors.submissionNotes}</p>
            )}
          </div>

          <div className="space-y-2.5 rounded-[12px] border border-[#E4E1E0] bg-[#F8F8F6]/70 p-3.5">
            <div>
              <label
                htmlFor="sub-link"
                className="block text-[12px] font-medium text-[#292929] mb-1"
              >
                Deliverable URL (Optional if file uploaded)
              </label>
              <input
                id="sub-link"
                type="url"
                value={deliverableLink}
                onChange={(e) => {
                  setDeliverableLink(e.target.value);
                  if (errors.deliverableLink || errors.deliverable) {
                    setErrors((er) => ({
                      ...er,
                      deliverableLink: undefined,
                      deliverable: undefined,
                    }));
                  }
                }}
                placeholder="https://drive.google.com/..."
                className="h-[38px] w-full rounded-[10px] border border-[#E4E1E0] bg-white px-3 text-[12px] text-[#292929] focus:border-[#292929] focus:outline-none"
              />
              {errors.deliverableLink && (
                <p className="mt-1 text-[11px] text-[#8E2A2A]">{errors.deliverableLink}</p>
              )}
            </div>

            <div>
              <span className="block text-[12px] font-medium text-[#292929] mb-1.5">
                File Attachment
              </span>
              {!attachedFile ? (
                <label className="flex cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-dashed border-[#C9C5C0] bg-white px-3 py-2.5 text-[12px] font-medium text-[#52524E] hover:border-[#292929] hover:text-[#292929]">
                  <IconPaperclip className="w-[14px] h-[14px]" />
                  <span>Attach deliverable file (PDF, ZIP, image)</span>
                  <input
                    type="file"
                    onChange={handleFileChange}
                    className="sr-only"
                  />
                </label>
              ) : (
                <div className="flex items-center justify-between gap-2.5 rounded-[10px] border border-[#E4E1E0] bg-white p-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {attachedFile.previewUrl ? (
                      <img
                        src={attachedFile.previewUrl}
                        alt={attachedFile.name}
                        className="h-9 w-9 shrink-0 rounded-[8px] object-cover border border-[#E4E1E0]"
                      />
                    ) : (
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-[#F8F8F6] border border-[#E4E1E0] text-[#292929]">
                        <IconPaperclip className="w-[14px] h-[14px]" />
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-[12px] font-medium text-[#292929]">
                        {attachedFile.name}
                      </p>
                      <p className="text-[10px] text-[#666662]">{attachedFile.size}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAttachedFile(null)}
                    aria-label="Remove attached file"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-[#8E2A2A] hover:bg-[#FBE4E4] cursor-pointer"
                  >
                    <IconTrash className="w-[13px] h-[13px]" />
                  </button>
                </div>
              )}
            </div>

            {errors.deliverable && (
              <p className="text-[11px] font-medium text-[#8E2A2A]">{errors.deliverable}</p>
            )}
          </div>

          <p className="rounded-[10px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 py-2 text-[11px] text-[#52524E]">
            Your submission is saved and routed to the appropriate reviewer.
          </p>
          {submitError && <p role="alert" className="rounded-[10px] border border-[#E9B8B8] bg-[#FFF1F1] px-3 py-2 text-[11px] text-[#8E2A2A]">{submitError}</p>}
        </form>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-[#E4E1E0] px-5 py-3.5 bg-white">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="h-[36px] rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] px-4 text-[12px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="personal-work-submission-form"
            disabled={isSubmitting}
            className="h-[36px] rounded-[8px] bg-[#292929] px-5 text-[12px] font-medium text-white hover:bg-[#3A3A3A] disabled:cursor-wait disabled:opacity-60 cursor-pointer"
          >
            {isSubmitting ? 'Submitting…' : isResubmit ? 'Resubmit Work' : 'Submit Work'}
          </button>
        </div>
      </div>
    </div>
  );
}

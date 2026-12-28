import { useEffect, useMemo, useState } from 'react';
import {
  CLIENTS,
  DEPARTMENTS,
  PROJECTS,
  TASK_PRIORITIES,
  TEAM_LEADS,
} from '../../data/taskManagementData';
import { IconClose, IconPaperclip, IconTrash } from '../icons/NavIcons';

const getLocalToday = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

function buildInitialForm(editingTask, resolvedLeads) {
  const today = getLocalToday();
  if (editingTask) {
    const exactMatch = resolvedLeads.find((tl) => tl.id === editingTask.teamLeadId);
    const nameMatch =
      !exactMatch && editingTask.teamLeadName
        ? resolvedLeads.find(
            (tl) => tl.name.toLowerCase() === editingTask.teamLeadName.toLowerCase(),
          )
        : null;
    const deptFallback = resolvedLeads.find(
      (tl) => tl.department === (editingTask.department || DEPARTMENTS[0]),
    );
    return {
      title: editingTask.title || '',
      description: editingTask.description || '',
      clientId: editingTask.clientId || '',
      projectId: editingTask.projectId || '',
      department: editingTask.department || DEPARTMENTS[0],
      teamLeadId:
        exactMatch?.id || nameMatch?.id || deptFallback?.id || editingTask.teamLeadId || '',
      priority: editingTask.priority || 'Medium',
      startDate: editingTask.startDate || today,
      dueDate: editingTask.dueDate || today,
      clientApprovalRequired: Boolean(editingTask.clientApprovalRequired),
      attachments: editingTask.attachments ? [...editingTask.attachments] : [],
    };
  }

  const defaultDept = DEPARTMENTS[0];
  const defaultLead = resolvedLeads.find((tl) => tl.department === defaultDept);
  return {
    title: '',
    description: '',
    clientId: '',
    projectId: '',
    department: defaultDept,
    teamLeadId: defaultLead?.id || '',
    priority: 'Medium',
    startDate: today,
    dueDate: today,
    clientApprovalRequired: false,
    attachments: [],
  };
}

function formatFileSize(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Right-side drawer (desktop/tablet) and full-screen modal form (mobile)
 * for creating or editing tasks per Super Admin workflow.
 */
export default function TaskFormDrawer({
  isOpen,
  editingTask,
  clients = null,
  teamLeads = null,
  teamMembers = null,
  teamId = null,
  onClose,
  onSave,
}) {
  if (!isOpen) return null;
  const resolvedClients =
    Array.isArray(clients) && clients.length > 0
      ? clients.map((c) => ({ id: c.id, name: c.companyName || c.name }))
      : CLIENTS;
  const resolvedLeads =
    Array.isArray(teamLeads) && teamLeads.length > 0 ? teamLeads : TEAM_LEADS;

  return (
    <TaskFormDrawerContent
      key={editingTask?.id || 'new-task'}
      editingTask={editingTask}
      resolvedClients={resolvedClients}
      resolvedLeads={resolvedLeads}
      teamMembers={teamMembers}
      teamId={teamId}
      onClose={onClose}
      onSave={onSave}
    />
  );
}

function TaskFormDrawerContent({
  editingTask,
  resolvedClients,
  resolvedLeads,
  teamMembers,
  teamId,
  onClose,
  onSave,
}) {
  const [form, setForm] = useState(() => buildInitialForm(editingTask, resolvedLeads));
  const [errors, setErrors] = useState({});
  const originalStartDate = String(editingTask?.startDate || '').slice(0, 10);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const availableProjects = useMemo(() => {
    if (!form.clientId) {
      return PROJECTS.filter((p) => p.clientId === null);
    }
    return PROJECTS.filter((p) => p.clientId === form.clientId);
  }, [form.clientId]);

  const availableTeamLeads = useMemo(() => {
    return resolvedLeads.filter((tl) => tl.department === form.department);
  }, [resolvedLeads, form.department]);

  const handleClientChange = (nextClientId) => {
    const matchingProjects = nextClientId
      ? PROJECTS.filter((p) => p.clientId === nextClientId)
      : PROJECTS.filter((p) => p.clientId === null);
    const keepCurrent = matchingProjects.some((p) => p.id === form.projectId);
    setForm((prev) => ({
      ...prev,
      clientId: nextClientId,
      projectId: keepCurrent ? prev.projectId : matchingProjects[0]?.id || '',
    }));
  };

  const handleDepartmentChange = (nextDept) => {
    const deptLeads = resolvedLeads.filter((tl) => tl.department === nextDept);
    const keepLead = deptLeads.some((tl) => tl.id === form.teamLeadId);
    setForm((prev) => ({
      ...prev,
      department: nextDept,
      teamLeadId: keepLead ? prev.teamLeadId : deptLeads[0]?.id || '',
    }));
    setErrors((prev) => ({ ...prev, department: undefined, teamLeadId: undefined }));
  };

  const handleFilesAdded = (event) => {
    const files = Array.from(event.target.files || []);
    if (files.length === 0) return;
    const mapped = files.map((file, idx) => ({
      id: `att-${Date.now()}-${idx}`,
      name: file.name,
      size: formatFileSize(file.size),
    }));
    setForm((prev) => ({
      ...prev,
      attachments: [...prev.attachments, ...mapped],
    }));
    event.target.value = '';
  };

  const handleRemoveAttachment = (attId) => {
    setForm((prev) => ({
      ...prev,
      attachments: prev.attachments.filter((a) => a.id !== attId),
    }));
  };

  const validate = () => {
    const nextErrors = {};
    const today = getLocalToday();
    if (!form.title.trim()) nextErrors.title = 'Task title is required.';
    if (!form.description.trim()) nextErrors.description = 'Task description is required.';
    if (!form.department) nextErrors.department = 'Please select a department.';
    if (teamMembers) {
      if (!form.assignedEmployee) nextErrors.assignedEmployee = 'Please assign this task to a team employee.';
    } else if (!form.teamLeadId) nextErrors.teamLeadId = 'Please assign a Team Lead.';
    if (!form.startDate) nextErrors.startDate = 'Start date is required.';
    if (!form.dueDate) nextErrors.dueDate = 'Due date is required.';
    const startDateChanged = !editingTask || form.startDate !== originalStartDate;
    if (form.startDate && form.startDate < today && startDateChanged) {
      nextErrors.startDate = 'Start date cannot be in the past. Choose today or a future date.';
    }
    if (form.dueDate && form.dueDate < today) nextErrors.dueDate = 'Due date cannot be in the past. Choose today or a future date.';
    if (form.startDate && form.dueDate && form.dueDate < form.startDate) {
      nextErrors.dueDate = 'Due date cannot be earlier than the start date.';
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    if (!validate()) return;

    const selectedClient = resolvedClients.find((c) => c.id === form.clientId) || null;
    const selectedProject = PROJECTS.find((p) => p.id === form.projectId) || null;
    const selectedLead = resolvedLeads.find((tl) => tl.id === form.teamLeadId) || null;
    const selectedMember = teamMembers?.find((member) => member.fullName === form.assignedEmployee) || null;

    onSave({
      ...form,
      title: form.title.trim(),
      description: form.description.trim(),
      clientId: selectedClient?.id || null,
      clientName: selectedClient?.name || null,
      projectId: selectedProject?.id || null,
      projectName: selectedProject?.name || null,
      teamLeadName: selectedLead?.name || '',
      ...(teamMembers ? { assignedEmployee: selectedMember?.fullName || '', teamId } : {}),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={editingTask ? 'Edit Task' : 'Create Task'}
    >
      {/* Overlay */}
      <div
        onClick={onClose}
        className="fixed inset-0 bg-black/40 transition-opacity"
      />

      {/* Drawer / Mobile Full-screen Panel */}
      <div className="relative z-10 flex h-full w-full sm:max-w-[540px] flex-col bg-white border-l border-[#E4E1E0]">
        {/* Drawer Header */}
        <div className="flex h-[68px] shrink-0 items-center justify-between gap-3 border-b border-[#E4E1E0] px-5">
          <div className="min-w-0">
            <h2 className="text-[17px] font-semibold text-[#292929]">
              {editingTask ? `Edit ${editingTask.id}` : 'Create New Task'}
            </h2>
            <p className="text-[11px] text-[#666662]">
              Assign department &amp; Team Lead (Team Lead assigns to employee)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close form"
            className="flex h-9 w-9 items-center justify-center rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] text-[#292929] hover:bg-[#E4E1E0] cursor-pointer"
          >
            <IconClose />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} noValidate className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {/* Title */}
            <div>
              <label htmlFor="task-title" className="block text-[12px] font-medium text-[#292929]">
                Task Title <span className="text-[#8E2A2A]">*</span>
              </label>
              <input
                id="task-title"
                type="text"
                value={form.title}
                onChange={(e) => {
                  setForm((p) => ({ ...p, title: e.target.value }));
                  if (errors.title) setErrors((p) => ({ ...p, title: undefined }));
                }}
                placeholder="e.g., Prepare Q1 campaign asset deck"
                className="mt-1.5 h-[38px] w-full rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3.5 text-[13px] text-[#292929] focus:border-[#292929] focus:bg-white focus:outline-none"
              />
              {errors.title && (
                <p className="mt-1 text-[11px] font-medium text-[#8E2A2A]">{errors.title}</p>
              )}
            </div>

            {/* Description */}
            <div>
              <label htmlFor="task-desc" className="block text-[12px] font-medium text-[#292929]">
                Description <span className="text-[#8E2A2A]">*</span>
              </label>
              <textarea
                id="task-desc"
                rows={3}
                value={form.description}
                onChange={(e) => {
                  setForm((p) => ({ ...p, description: e.target.value }));
                  if (errors.description) setErrors((p) => ({ ...p, description: undefined }));
                }}
                placeholder="Outline deliverables, scope, and review expectations..."
                className="mt-1.5 w-full rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] p-3 text-[13px] text-[#292929] focus:border-[#292929] focus:bg-white focus:outline-none"
              />
              {errors.description && (
                <p className="mt-1 text-[11px] font-medium text-[#8E2A2A]">{errors.description}</p>
              )}
            </div>

            {/* Client & Project */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="task-client" className="block text-[12px] font-medium text-[#292929]">
                  Client
                </label>
                <select
                  id="task-client"
                  value={form.clientId}
                  onChange={(e) => handleClientChange(e.target.value)}
                  className="mt-1.5 h-[38px] w-full rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[13px] text-[#292929] focus:border-[#292929] focus:bg-white focus:outline-none cursor-pointer"
                >
                  <option value="">Internal / No Client</option>
                  {resolvedClients.map((client) => (
                    <option key={client.id} value={client.id}>
                      {client.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="task-project" className="block text-[12px] font-medium text-[#292929]">
                  Project
                </label>
                <select
                  id="task-project"
                  value={form.projectId}
                  onChange={(e) => setForm((p) => ({ ...p, projectId: e.target.value }))}
                  className="mt-1.5 h-[38px] w-full rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[13px] text-[#292929] focus:border-[#292929] focus:bg-white focus:outline-none cursor-pointer"
                >
                  <option value="">Select project (optional)</option>
                  {availableProjects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Department & Team Lead or scoped employee assignment */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="task-dept" className="block text-[12px] font-medium text-[#292929]">
                  Department <span className="text-[#8E2A2A]">*</span>
                </label>
                <select
                  id="task-dept"
                  value={form.department}
                  onChange={(e) => handleDepartmentChange(e.target.value)}
                  className="mt-1.5 h-[38px] w-full rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[13px] text-[#292929] focus:border-[#292929] focus:bg-white focus:outline-none cursor-pointer"
                >
                  {DEPARTMENTS.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept}
                    </option>
                  ))}
                </select>
                {errors.department && (
                  <p className="mt-1 text-[11px] font-medium text-[#8E2A2A]">{errors.department}</p>
                )}
              </div>

              {teamMembers ? <div>
                <label htmlFor="task-assignee" className="block text-[12px] font-medium text-[#292929]">
                  Assign to Employee <span className="text-[#8E2A2A]">*</span>
                </label>
                <select
                  id="task-assignee"
                  value={form.assignedEmployee || ''}
                  onChange={(e) => {
                    setForm((p) => ({ ...p, assignedEmployee: e.target.value }));
                    if (errors.assignedEmployee) setErrors((p) => ({ ...p, assignedEmployee: undefined }));
                  }}
                  className="mt-1.5 h-[38px] w-full rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[13px] text-[#292929] focus:border-[#292929] focus:bg-white focus:outline-none cursor-pointer"
                >
                  <option value="">Select team employee</option>
                  {teamMembers.map((member) => <option key={member.id} value={member.fullName}>{member.fullName}</option>)}
                </select>
                {errors.assignedEmployee && <p className="mt-1 text-[11px] font-medium text-[#8E2A2A]">{errors.assignedEmployee}</p>}
              </div> : <div>
                <label htmlFor="task-lead" className="block text-[12px] font-medium text-[#292929]">
                  Assigned Team Lead <span className="text-[#8E2A2A]">*</span>
                </label>
                <select
                  id="task-lead"
                  value={form.teamLeadId}
                  onChange={(e) => {
                    setForm((p) => ({ ...p, teamLeadId: e.target.value }));
                    if (errors.teamLeadId) setErrors((p) => ({ ...p, teamLeadId: undefined }));
                  }}
                  className="mt-1.5 h-[38px] w-full rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[13px] text-[#292929] focus:border-[#292929] focus:bg-white focus:outline-none cursor-pointer"
                >
                  <option value="">Select Team Lead</option>
                  {availableTeamLeads.map((lead) => (
                    <option key={lead.id} value={lead.id}>
                      {lead.name}
                    </option>
                  ))}
                </select>
                {errors.teamLeadId && (
                  <p className="mt-1 text-[11px] font-medium text-[#8E2A2A]">{errors.teamLeadId}</p>
                )}
              </div>
              }
            </div>

            {/* Priority & Dates */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label htmlFor="task-priority" className="block text-[12px] font-medium text-[#292929]">
                  Priority
                </label>
                <select
                  id="task-priority"
                  value={form.priority}
                  onChange={(e) => setForm((p) => ({ ...p, priority: e.target.value }))}
                  className="mt-1.5 h-[38px] w-full rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[13px] text-[#292929] focus:border-[#292929] focus:bg-white focus:outline-none cursor-pointer"
                >
                  {TASK_PRIORITIES.map((pri) => (
                    <option key={pri} value={pri}>
                      {pri}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="task-start" className="block text-[12px] font-medium text-[#292929]">
                  Start Date <span className="text-[#8E2A2A]">*</span>
                </label>
                <input
                  id="task-start"
                  type="date"
                  value={form.startDate}
                  min={editingTask && originalStartDate && originalStartDate < getLocalToday() ? originalStartDate : getLocalToday()}
                  onChange={(e) => {
                    if (e.target.value && e.target.value < getLocalToday() && e.target.value !== originalStartDate) {
                      setErrors((p) => ({ ...p, startDate: 'Start date cannot be in the past. Choose today or a future date.' }));
                      return;
                    }
                    setForm((p) => ({ ...p, startDate: e.target.value }));
                    if (errors.startDate || errors.dueDate) {
                      setErrors((p) => ({ ...p, startDate: undefined, dueDate: undefined }));
                    }
                  }}
                  className="mt-1.5 h-[38px] w-full rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[13px] text-[#292929] focus:border-[#292929] focus:bg-white focus:outline-none"
                />
                {errors.startDate && (
                  <p className="mt-1 text-[11px] font-medium text-[#8E2A2A]">{errors.startDate}</p>
                )}
              </div>

              <div>
                <label htmlFor="task-due" className="block text-[12px] font-medium text-[#292929]">
                  Due Date <span className="text-[#8E2A2A]">*</span>
                </label>
                <input
                  id="task-due"
                  type="date"
                  value={form.dueDate}
                  min={form.startDate > getLocalToday() ? form.startDate : getLocalToday()}
                  onChange={(e) => {
                    if (e.target.value && e.target.value < getLocalToday()) {
                      setErrors((p) => ({ ...p, dueDate: 'Due date cannot be in the past. Choose today or a future date.' }));
                      return;
                    }
                    setForm((p) => ({ ...p, dueDate: e.target.value }));
                    if (errors.dueDate) setErrors((p) => ({ ...p, dueDate: undefined }));
                  }}
                  className="mt-1.5 h-[38px] w-full rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[13px] text-[#292929] focus:border-[#292929] focus:bg-white focus:outline-none"
                />
                {errors.dueDate && (
                  <p className="mt-1 text-[11px] font-medium text-[#8E2A2A]">{errors.dueDate}</p>
                )}
              </div>
            </div>

            {/* Client Approval Checkbox */}
            <div className="rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] p-3.5">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.clientApprovalRequired}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, clientApprovalRequired: e.target.checked }))
                  }
                  className="mt-0.5 h-4 w-4 rounded border-[#292929] accent-[#292929] cursor-pointer"
                />
                <div>
                  <span className="block text-[13px] font-semibold text-[#292929]">
                    Client approval required
                  </span>
                  <span className="block text-[11px] text-[#666662]">
                    After Team Lead internal approval, task routes to Client Review before completion.
                  </span>
                </div>
              </label>
            </div>

            {/* Attachments */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-[#292929]">Attachments</span>
                <label className="inline-flex h-[32px] items-center gap-1.5 rounded-[24px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[11px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer">
                  <IconPaperclip />
                  <span>Add Files</span>
                  <input
                    type="file"
                    multiple
                    onChange={handleFilesAdded}
                    className="sr-only"
                  />
                </label>
              </div>

              {form.attachments.length > 0 ? (
                <ul className="mt-2 space-y-1.5">
                  {form.attachments.map((file) => (
                    <li
                      key={file.id}
                      className="flex items-center justify-between gap-2 rounded-[10px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 py-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <IconPaperclip className="w-[13px] h-[13px] shrink-0 text-[#52524E]" />
                        <span className="truncate text-[12px] font-medium text-[#292929]">
                          {file.name}
                        </span>
                        <span className="shrink-0 text-[11px] text-[#7A7A76]">
                          ({file.size})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveAttachment(file.id)}
                        aria-label={`Remove ${file.name}`}
                        className="text-[#8E2A2A] hover:opacity-75 cursor-pointer"
                      >
                        <IconTrash className="w-[14px] h-[14px]" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1.5 text-[11px] text-[#8A8A85]">
                  No reference files attached.
                </p>
              )}
            </div>
          </div>

          {/* Footer Actions */}
          <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-[#E4E1E0] bg-white px-5 py-3.5">
            <button
              type="button"
              onClick={onClose}
              className="h-[38px] rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] px-4 text-[12px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="h-[38px] rounded-[8px] bg-[#292929] px-5 text-[12px] font-medium text-white hover:bg-[#3A3A3A] cursor-pointer"
            >
              {editingTask ? 'Save Changes' : 'Create Task'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

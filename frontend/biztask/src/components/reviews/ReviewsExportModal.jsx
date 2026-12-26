import { useEffect, useMemo, useState } from 'react';
import { addDaysToDateStr, getMonthRange, getTodayDateStr } from '../../utils/dateTime';
import { EMPLOYEE_DEPARTMENTS } from '../../data/employeeManagementData';
import { IconClose, IconUpload } from '../icons/NavIcons';

const REPORT_CATEGORIES = [
  { id: 'task-reviews', label: 'Task Review Reports' },
  { id: 'daily-reports', label: 'Daily Employee Work Reports' },
  { id: 'client-feedback', label: 'Client Feedback Reports' },
];

/**
 * Export modal for Reviews & Reports prepared for backend ExcelJS and PDFKit endpoints.
 * No frontend Excel/PDF generation libraries installed.
 */
export default function ReviewsExportModal({
  isOpen,
  initialCategory = 'task-reviews',
  employees,
  teams,
  onClose,
  onExport,
}) {
  if (!isOpen) return null;
  return (
    <ReviewsExportModalContent
      key={initialCategory}
      initialCategory={initialCategory}
      employees={employees}
      teams={teams}
      onClose={onClose}
      onExport={onExport}
    />
  );
}

function ReviewsExportModalContent({
  initialCategory,
  employees,
  teams,
  onClose,
  onExport,
}) {
  const today = getTodayDateStr();
  const [reportCategory, setReportCategory] = useState(initialCategory);
  const [period, setPeriod] = useState('weekly');
  const [startDate, setStartDate] = useState(() => addDaysToDateStr(today, -6));
  const [endDate, setEndDate] = useState(today);
  const [department, setDepartment] = useState('all');
  const [teamId, setTeamId] = useState('all');
  const [employeeId, setEmployeeId] = useState('all');
  const [format, setFormat] = useState(initialCategory === 'task-reviews' ? 'pdf' : 'xlsx');
  const [error, setError] = useState('');
  const [isExporting, setIsExporting] = useState(false);

  useEffect(() => {
    const handleEsc = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [onClose]);

  const filteredTeams = useMemo(() => {
    if (department === 'all') return teams;
    return teams.filter((t) => t.department === department);
  }, [teams, department]);

  const filteredEmployees = useMemo(() => {
    return employees.filter((emp) => {
      if (department !== 'all' && emp.department !== department) return false;
      if (teamId !== 'all' && emp.teamId !== teamId) return false;
      return true;
    });
  }, [employees, department, teamId]);

  const handlePeriodChange = (nextPeriod) => {
    setPeriod(nextPeriod);
    const currentToday = getTodayDateStr();
    if (nextPeriod === 'weekly') {
      setStartDate(addDaysToDateStr(currentToday, -6));
      setEndDate(currentToday);
    } else {
      setStartDate(getMonthRange(currentToday).startDate);
      setEndDate(currentToday);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!startDate || !endDate || endDate < startDate) {
      setError('Select a valid date range.');
      return;
    }
    const categoryObj =
      REPORT_CATEGORIES.find((c) => c.id === reportCategory) || REPORT_CATEGORIES[0];

    setIsExporting(true);
    setError('');
    try {
      await onExport({ category: reportCategory, reportLabel: categoryObj.label, period, startDate, endDate, department, teamId, employeeId, format });
      onClose();
    } catch (exportError) {
      setError(exportError.message || 'Failed to download report.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Export Reviews and Reports"
    >
      <div
        className="fixed inset-0 bg-[#292929]/40"
        onClick={onClose}
        aria-hidden="true"
      />

      <form
        onSubmit={handleSubmit}
        className="relative z-10 w-full max-w-[500px] rounded-[16px] border border-[#E4E1E0] bg-white p-5 space-y-4"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#E4E1E0] pb-3">
          <div>
            <h3 className="text-[17px] font-semibold text-[#292929]">Export Reviews & Reports</h3>
            <p className="mt-0.5 text-[12px] text-[#666662]">
              Download a report generated from saved review records.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export modal"
            className="flex h-8 w-8 items-center justify-center rounded-[6px] border border-[#E4E1E0] text-[#52524E] hover:bg-[#F8F8F6] cursor-pointer"
          >
            <IconClose className="w-[15px] h-[15px]" />
          </button>
        </div>

        <div>
          <label htmlFor="rev-exp-cat" className="block text-[12px] font-medium text-[#292929] mb-1">
            Report Type
          </label>
          <select
            id="rev-exp-cat"
            value={reportCategory}
            onChange={(e) => {
              const nextCategory = e.target.value;
              setReportCategory(nextCategory);
              if (nextCategory === 'task-reviews') setFormat('pdf');
            }}
            className="h-[38px] w-full rounded-[12px] border border-[#E4E1E0] bg-white px-3 text-[12px] text-[#292929] focus:border-[#292929] focus:outline-none"
          >
            {REPORT_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <span className="block text-[12px] font-medium text-[#292929] mb-1.5">Date Range</span>
          <div className="grid grid-cols-2 rounded-[12px] border border-[#E4E1E0] bg-[#F8F8F6] p-1 mb-2.5">
            {[
              { id: 'weekly', label: 'Weekly' },
              { id: 'monthly', label: 'Monthly' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handlePeriodChange(opt.id)}
                className={[
                  'h-[30px] rounded-[8px] text-[12px] font-medium cursor-pointer',
                  period === opt.id ? 'bg-[#292929] text-white' : 'text-[#52524E]',
                ].join(' ')}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="date"
              aria-label="Export start date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setError('');
              }}
              className="h-[38px] w-full rounded-[12px] border border-[#E4E1E0] bg-white px-3 text-[12px] text-[#292929]"
            />
            <input
              type="date"
              aria-label="Export end date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setError('');
              }}
              className="h-[38px] w-full rounded-[12px] border border-[#E4E1E0] bg-white px-3 text-[12px] text-[#292929]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <select
            aria-label="Export department"
            value={department}
            onChange={(e) => {
              setDepartment(e.target.value);
              setTeamId('all');
              setEmployeeId('all');
            }}
            className="h-[38px] rounded-[12px] border border-[#E4E1E0] bg-white px-2.5 text-[12px] text-[#292929]"
          >
            <option value="all">All Depts</option>
            {EMPLOYEE_DEPARTMENTS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            aria-label="Export team"
            value={teamId}
            onChange={(e) => {
              setTeamId(e.target.value);
              setEmployeeId('all');
            }}
            className="h-[38px] rounded-[12px] border border-[#E4E1E0] bg-white px-2.5 text-[12px] text-[#292929]"
          >
            <option value="all">All Teams</option>
            {filteredTeams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Export employee"
            value={employeeId}
            onChange={(e) => setEmployeeId(e.target.value)}
            className="h-[38px] rounded-[12px] border border-[#E4E1E0] bg-white px-2.5 text-[12px] text-[#292929]"
          >
            <option value="all">All Staff</option>
            {filteredEmployees.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.fullName}
              </option>
            ))}
          </select>
        </div>

        {reportCategory === 'task-reviews' ? (
          <div className="rounded-[12px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 py-2 text-[12px] text-[#52524E]">
            Task Reviews exports use the standard PDF report template.
          </div>
        ) : <div className="grid grid-cols-2 gap-2.5">
          {[
            { id: 'xlsx', title: 'Excel (.xlsx)', subtitle: 'Spreadsheet workbook' },
            { id: 'pdf', title: 'PDF (.pdf)', subtitle: 'Printable report' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFormat(opt.id)}
              aria-pressed={format === opt.id}
              className={[
                'rounded-[8px] border p-2.5 text-left cursor-pointer',
                format === opt.id
                  ? 'border-[#292929] bg-[#F5D66F]/30'
                  : 'border-[#E4E1E0] bg-[#F8F8F6]',
              ].join(' ')}
            >
              <p className="text-[12px] font-semibold text-[#292929]">{opt.title}</p>
              <p className="text-[10px] text-[#52524E]">{opt.subtitle}</p>
            </button>
          ))}
        </div>}

        {error && <p className="text-[11px] text-[#8E2A2A]">{error}</p>}

        <p className="rounded-[12px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 py-2 text-[11px] text-[#52524E]">
          Your selected date range and staff filters are included in the downloaded report.
        </p>

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-[36px] rounded-[8px] border border-[#E4E1E0] bg-white px-4 text-[12px] font-medium text-[#292929] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isExporting}
            className="inline-flex h-[36px] items-center gap-1.5 rounded-[8px] bg-[#292929] px-5 text-[12px] font-medium text-white hover:bg-[#3A3A3A] cursor-pointer"
          >
            <IconUpload className="w-[13px] h-[13px] text-[#F5D66F]" />
            <span>{isExporting ? 'Generating…' : `Download ${format.toUpperCase()} Report`}</span>
          </button>
        </div>
      </form>
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { getCurrentYearMonth } from '../../utils/dateTime';
import {
  ATTENDANCE_MATRIX_CODES,
  getSyncedEmployeeMonthData,
} from '../../data/attendanceData';
import AttendanceCalendarPopover from '../employees/AttendanceCalendarPopover';
import EmployeeAvatar from '../employees/EmployeeAvatar';
import { IconChevronLeft, IconChevronRight, IconContentCalendar } from '../icons/NavIcons';

const LEGEND_ORDER = [
  { key: 'Present', short: 'P' },
  { key: 'Late', short: 'LT' },
  { key: 'Absent', short: 'A' },
  { key: 'Leave', short: 'L' },
  { key: 'WFH', short: 'W' },
  { key: 'Half-Day', short: 'HD' },
  { key: 'Holiday', short: 'H' },
  { key: 'Weekly Off', short: 'WO' },
  { key: 'Not Checked In', short: 'NC' },
];

const WEEKDAY_SINGLE = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

/**
 * Scrollable monthly attendance matrix with sticky employee column, color-coded cells,
 * monthly totals per employee, legend, click-to-inspect cell records, and reused popovers.
 */
export default function MonthlyAttendanceMatrix({
  employees,
  attendanceRecords,
  onSelectDateCell,
}) {
  const [monthState, setMonthState] = useState(() => getCurrentYearMonth());
  const [activeCalEmpId, setActiveCalEmpId] = useState(null);
  const [activeAnchorEl, setActiveAnchorEl] = useState(null);

  useEffect(() => {
    if (!activeCalEmpId) return undefined;
    const handleOutside = (e) => {
      if (
        activeAnchorEl &&
        !activeAnchorEl.contains(e.target) &&
        !e.target.closest?.('[data-attendance-popover="true"]')
      ) {
        setActiveCalEmpId(null);
        setActiveAnchorEl(null);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') {
        setActiveCalEmpId(null);
        setActiveAnchorEl(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [activeCalEmpId, activeAnchorEl]);

  const { year, monthIndex } = monthState;
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();

  const dayColumns = useMemo(() => {
    const cols = [];
    for (let d = 1; d <= daysInMonth; d += 1) {
      const dow = new Date(Date.UTC(year, monthIndex, d)).getUTCDay();
      cols.push({
        day: d,
        weekday: WEEKDAY_SINGLE[dow],
        isWeekend: dow === 0,
        dateStr: `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      });
    }
    return cols;
  }, [year, monthIndex, daysInMonth]);

  const matrixRows = useMemo(
    () =>
      employees.map((emp) => ({
        employee: emp,
        monthData: getSyncedEmployeeMonthData(emp, year, monthIndex, attendanceRecords),
      })),
    [employees, year, monthIndex, attendanceRecords],
  );

  const canPrev = year > 2020 || monthIndex > 0;
  const canNext = year < 2100 || monthIndex < 11;

  const monthHeading =
    matrixRows[0]?.monthData?.monthLabel ||
    new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
      new Date(Date.UTC(year, monthIndex, 1)),
    );

  return (
    <section
      aria-label="Monthly attendance matrix"
      className="rounded-[14px] border border-[#E4E1E0] bg-white p-4 space-y-3"
    >
      {/* Matrix Header & Month Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E1E0] pb-3">
        <div>
          <h3 className="text-[15px] font-semibold text-[#292929]">
            Monthly Attendance Matrix — {monthHeading}
          </h3>
          <p className="text-[11px] text-[#666662]">
            Click any date cell to inspect attendance timestamps, photo retention state, and report status.
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!canPrev}
            onClick={() =>
              canPrev &&
              setMonthState((p) =>
                p.monthIndex === 0
                  ? { year: p.year - 1, monthIndex: 11 }
                  : { year: p.year, monthIndex: p.monthIndex - 1 },
              )
            }
            aria-label="Previous month"
            className="flex h-[32px] w-[32px] items-center justify-center rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] text-[#292929] hover:border-[#292929] disabled:opacity-40 cursor-pointer"
          >
            <IconChevronLeft className="w-[14px] h-[14px]" />
          </button>
          <span className="min-w-[118px] text-center text-[12px] font-semibold text-[#292929]">
            {monthHeading}
          </span>
          <button
            type="button"
            disabled={!canNext}
            onClick={() =>
              canNext &&
              setMonthState((p) =>
                p.monthIndex === 11
                  ? { year: p.year + 1, monthIndex: 0 }
                  : { year: p.year, monthIndex: p.monthIndex + 1 },
              )
            }
            aria-label="Next month"
            className="flex h-[32px] w-[32px] items-center justify-center rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] text-[#292929] hover:border-[#292929] disabled:opacity-40 cursor-pointer"
          >
            <IconChevronRight className="w-[14px] h-[14px]" />
          </button>
        </div>
      </div>

      {/* Clear Legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-[#52524E]">
        {LEGEND_ORDER.map(({ key, short }) => {
          const meta = ATTENDANCE_MATRIX_CODES[key];
          return (
            <span key={key} className="inline-flex items-center gap-1.5">
              <span
                className={`inline-flex h-5 min-w-[22px] items-center justify-center rounded-[5px] px-1 text-[10px] font-semibold ${meta.cellClass}`}
              >
                {short}
              </span>
              <span>{key}</span>
            </span>
          );
        })}
      </div>

      {matrixRows.length === 0 ? (
        <p className="py-8 text-center text-[12px] text-[#666662]">
          No employees match your active department or search filters.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-[12px] border border-[#E4E1E0]">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-[#E4E1E0] bg-[#F8F8F6]">
                <th className="sticky left-0 z-20 min-w-[190px] sm:min-w-[220px] bg-[#F8F8F6] py-2.5 px-3 text-[11px] font-semibold text-[#292929] border-r border-[#E4E1E0]">
                  Employee
                </th>
                {dayColumns.map((col) => (
                  <th
                    key={col.day}
                    className={[
                      'min-w-[34px] py-2 px-1 text-center text-[10px] font-medium',
                      col.isWeekend ? 'bg-[#E4E1E0]/45 text-[#6E6E6B]' : 'text-[#52524E]',
                    ].join(' ')}
                  >
                    <div className="leading-tight font-semibold text-[#292929]">{col.day}</div>
                    <div className="text-[9px] text-[#7A7A76]">{col.weekday}</div>
                  </th>
                ))}
                <th className="min-w-[138px] bg-[#F8F8F6] py-2.5 px-3 text-right text-[11px] font-semibold text-[#292929] border-l border-[#E4E1E0]">
                  Totals (P / W / HD / L / A)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E1E0]/80">
              {matrixRows.map(({ employee, monthData }) => {
                const isCalOpen = activeCalEmpId === employee.id;
                return (
                  <tr key={employee.id} className="hover:bg-[#F8F8F6]/60">
                    <td className="sticky left-0 z-10 bg-white py-2 px-3 border-r border-[#E4E1E0]">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <EmployeeAvatar
                            name={employee.fullName}
                            initials={employee.initials}
                            avatarUrl={employee.avatarUrl}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="truncate text-[12px] font-semibold text-[#292929]">
                              {employee.fullName}
                            </p>
                            <p className="truncate text-[10px] text-[#666662]">
                              {employee.department}
                            </p>
                          </div>
                        </div>

                        <div className="relative shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              if (isCalOpen) {
                                setActiveCalEmpId(null);
                                setActiveAnchorEl(null);
                              } else {
                                setActiveCalEmpId(employee.id);
                                setActiveAnchorEl(e.currentTarget);
                              }
                            }}
                            aria-label={`Open calendar popover for ${employee.fullName}`}
                            aria-expanded={isCalOpen}
                            aria-haspopup="dialog"
                            className={[
                              'flex h-7 w-7 items-center justify-center rounded-[8px] border cursor-pointer',
                              isCalOpen
                                ? 'border-[#292929] bg-[#292929] text-[#F5D66F]'
                                : 'border-[#E4E1E0] bg-[#F8F8F6] text-[#292929] hover:border-[#292929]',
                            ].join(' ')}
                          >
                            <IconContentCalendar className="w-[13px] h-[13px]" />
                          </button>

                          {isCalOpen && (
                            <AttendanceCalendarPopover
                              year={year}
                              monthIndex={monthIndex}
                              monthData={monthData}
                              canPrev={canPrev}
                              canNext={canNext}
                              anchorEl={activeAnchorEl}
                              onPrevMonth={() =>
                                canPrev &&
                                setMonthState((p) =>
                                  p.monthIndex === 0
                                    ? { year: p.year - 1, monthIndex: 11 }
                                    : { year: p.year, monthIndex: p.monthIndex - 1 },
                                )
                              }
                              onNextMonth={() =>
                                canNext &&
                                setMonthState((p) =>
                                  p.monthIndex === 11
                                    ? { year: p.year + 1, monthIndex: 0 }
                                    : { year: p.year, monthIndex: p.monthIndex + 1 },
                                )
                              }
                            />
                          )}
                        </div>
                      </div>
                    </td>

                    {monthData.days.map(({ day, recordStatus }) => {
                      const colMeta = dayColumns[day - 1];
                      const codeInfo =
                        ATTENDANCE_MATRIX_CODES[recordStatus] ||
                        ATTENDANCE_MATRIX_CODES.Unrecorded;

                      return (
                        <td key={day} className="p-1 text-center">
                          <button
                            type="button"
                            onClick={() => onSelectDateCell(employee, colMeta.dateStr)}
                            title={`${employee.fullName} · ${colMeta.dateStr}: ${recordStatus}`}
                            className={`h-[26px] w-[28px] rounded-[6px] text-[10px] font-semibold transition-transform hover:scale-105 cursor-pointer ${codeInfo.cellClass}`}
                          >
                            {codeInfo.code}
                          </button>
                        </td>
                      );
                    })}

                    <td className="py-2 px-3 text-right text-[11px] font-semibold text-[#292929] whitespace-nowrap border-l border-[#E4E1E0]">
                      {monthData.present} / {monthData.wfh} / {monthData.halfDay} / {monthData.leave}{' '}
                      / <span className={monthData.absent > 0 ? 'text-[#8E2A2A]' : ''}>{monthData.absent}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

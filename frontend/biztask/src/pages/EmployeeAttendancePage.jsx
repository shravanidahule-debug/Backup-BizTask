import { useEffect, useMemo, useState } from 'react';
import EmployeeCheckInModal from '../components/attendance/EmployeeCheckInModal';
import AttendanceDetailsDrawer from '../components/attendance/AttendanceDetailsDrawer';
import KpiCard from '../components/dashboard/KpiCard';
import StatusBadge from '../components/dashboard/StatusBadge';
import {
  IconArrowRight,
  IconAttendance,
  IconCheckCircle,
  IconClose,
  IconLock,
  IconReviews,
} from '../components/icons/NavIcons';
import {
  calculateWorkingDuration,
  formatAttendanceDate,
  formatTime12hSimple,
  resolveAttendanceRecord,
} from '../data/attendanceData';
import { getTodayDateStr } from '../utils/dateTime';
import { timeToMinutes } from '../data/meetingsData';
import {
  checkInAttendance,
  checkOutAttendance,
} from '../services/attendanceService';
import EmployeeAttendanceHistoryPage from './EmployeeAttendanceHistoryPage';
import EmployeeLeaveWfhPage from './EmployeeLeaveWfhPage';

const ATTENDANCE_TABS = [
  { id: 'today', label: "Today's Attendance" },
  { id: 'history', label: 'Attendance History' },
  { id: 'leave-wfh', label: 'Leave & WFH' },
];

function formatElapsedSeconds(totalSeconds) {
  const safe = Math.max(0, totalSeconds);
  const h = String(Math.floor(safe / 3600)).padStart(2, '0');
  const m = String(Math.floor((safe % 3600) / 60)).padStart(2, '0');
  const s = String(safe % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

function getCurrentTimeHHMM() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

/**
 * Portal 04 — Employee Attendance Module (Phase 4.2).
 * Enforces photo+GPS check-in verification, prevents duplicate check-ins/checkouts,
 * blocks manual checkout until Daily Work Report is submitted, and tracks live session elapsed time.
 */
export default function EmployeeAttendancePage({
  user,
  authToken = '',
  serverToday = null,
  employees = [],
  attendanceRecords = {},
  leaveRequests = [],
  onAttendanceRecordsChange,
  onLeaveRequestsChange,
  onNavigate,
  onLogActivity,
  onNotifyApprover,
  initialTab = 'today',
}) {
  const effectiveToday = serverToday || getTodayDateStr();
  const isWeeklyOff = new Date(`${effectiveToday}T00:00:00Z`).getUTCDay() === 0;
  const [activeTab, setActiveTab] = useState(initialTab);
  const employeeId = user?.linkedEmployeeId || '';
  const employeeName = user?.name || 'Employee';

  const employeeObj = useMemo(
    () =>
      employees.find((e) => e.id === employeeId) || {
        id: employeeId,
        fullName: employeeName,
        department: user?.department || 'Creative & Content',
        teamName: user?.teamName || 'Brand Studio',
      },
    [employees, employeeId, employeeName, user],
  );

  const todayRecord = useMemo(
    () =>
      resolveAttendanceRecord(
        employeeObj,
        effectiveToday,
        attendanceRecords,
      ),
    [employeeObj, effectiveToday, attendanceRecords],
  );

  const [isCheckInOpen, setIsCheckInOpen] = useState(false);
  const [selectedTodayDetail, setSelectedTodayDetail] = useState(null);
  const [notice, setNotice] = useState(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const isCheckedIn = Boolean(todayRecord.checkIn);
  const isCheckedOut = Boolean(todayRecord.checkOut);
  const isReportSubmitted = todayRecord.reportStatus === 'Submitted';

  // Live session timer while checked in and not yet checked out
  useEffect(() => {
    if (!isCheckedIn || isCheckedOut) return undefined;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isCheckedIn, isCheckedOut]);

  const elapsedDisplay = useMemo(() => {
    if (!todayRecord.checkIn) return '00:00:00';
    const inMins = timeToMinutes(todayRecord.checkIn);
    if (inMins === null) return '00:00:00';
    if (todayRecord.checkOut) {
      const outMins = timeToMinutes(todayRecord.checkOut);
      return outMins !== null && outMins > inMins
        ? formatElapsedSeconds((outMins - inMins) * 60)
        : '00:00:00';
    }
    const now = new Date(nowMs);
    const nowMins = now.getHours() * 60 + now.getMinutes();
    const diffMins = nowMins >= inMins ? nowMins - inMins : Math.max(15, 18 * 60 - inMins);
    return formatElapsedSeconds(diffMins * 60 + now.getSeconds());
  }, [todayRecord.checkIn, todayRecord.checkOut, nowMs]);

  const canCheckIn =
    !isCheckedIn &&
    (todayRecord.status === 'Not Checked In' || todayRecord.status === 'Unrecorded');

  const canCheckOut = isCheckedIn && !isCheckedOut && isReportSubmitted;

  const handleConfirmCheckIn = async ({ workMode, lat, lng, accuracyMeters, selfieDataUrl }) => {
    if (isCheckedIn) return;
    const key = `${employeeId}_${effectiveToday}`;

    if (authToken) {
      const res = await checkInAttendance(authToken, {
        workMode,
        lat,
        lng,
        accuracy: accuracyMeters,
        selfieDataUrl,
      });
      const rec = res.record;
      onAttendanceRecordsChange((prev) => ({
        ...prev,
        [`${rec.employeeId}_${rec.date}`]: {
          ...rec,
          key: `${rec.employeeId}_${rec.date}`,
          photoStatus: rec.photoVerified ? 'available' : 'none',
          photoNote: 'Selfie captured and scheduled for 24-hour automatic deletion.',
          gpsZone: rec.gps?.distanceMeters != null
            ? `${rec.workMode} (${rec.gps.distanceMeters}m from office)`
            : `${rec.workMode} GPS verified (±${accuracyMeters}m)`,
          sourceNote: rec.networkNote || 'Verified by server.',
        },
      }));
      setIsCheckInOpen(false);
      setNotice(res.message || `Check-in recorded at ${formatTime12hSimple(rec.checkIn)}.`);
      return;
    }

    const checkInTime = getCurrentTimeHHMM();
    onAttendanceRecordsChange((prev) => ({
      ...prev,
      [key]: {
        ...(prev[key] || todayRecord),
        key,
        employeeId,
        date: effectiveToday,
        status: workMode,
        checkIn: checkInTime,
        checkOut: '',
        photoStatus: 'available',
        photoNote:
          'Verification snapshot captured (24-hour auto-deletion applies).',
        gpsZone:
          workMode === 'WFH'
            ? `Remote WFH verification (±${accuracyMeters}m)`
            : `Office Geofence verification (±${accuracyMeters}m)`,
        reportStatus: 'Pending',
        confirmedPolicy: false,
      },
    }));

    setIsCheckInOpen(false);
    setNotice(
      `Check-in recorded (${workMode} at ${formatTime12hSimple(checkInTime)}).`,
    );
  };

  const handleCheckOut = async () => {
    if (!isCheckedIn || isCheckedOut) return;
    if (!isReportSubmitted) {
      onNavigate?.('daily-reports', { checkoutPrompt: true });
      return;
    }

    const key = `${employeeId}_${effectiveToday}`;

    if (authToken) {
      try {
        const res = await checkOutAttendance(authToken);
        const rec = res.record;
        onAttendanceRecordsChange((prev) => ({
          ...prev,
          [`${rec.employeeId}_${rec.date}`]: {
            ...(prev[`${rec.employeeId}_${rec.date}`] || {}),
            ...rec,
            key: `${rec.employeeId}_${rec.date}`,
          },
        }));
        setNotice(res.message || `Checked out at ${formatTime12hSimple(rec.checkOut)}.`);
      } catch (err) {
        if (err.code === 'DAILY_REPORT_REQUIRED') {
          onNavigate?.('daily-reports', { checkoutPrompt: true });
          return;
        }
        setNotice(err.message || 'Check-out failed.');
      }
      return;
    }

    const checkOutTime = getCurrentTimeHHMM();
    onAttendanceRecordsChange((prev) => ({
      ...prev,
      [key]: {
        ...(prev[key] || todayRecord),
        key,
        employeeId,
        date: effectiveToday,
        checkOut: checkOutTime,
      },
    }));

    setNotice(
      `Checked out at ${formatTime12hSimple(checkOutTime)}.`,
    );
  };

  const recordedDuration = calculateWorkingDuration(
    todayRecord.checkIn,
    todayRecord.checkOut,
    todayRecord.status,
  );

  return (
    <div className="flex flex-col gap-[16px] min-w-0">
      {/* Header */}
      <section
        aria-label="Employee Attendance header"
        className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0">
          <h2 className="text-[22px] sm:text-[24px] font-semibold leading-tight tracking-[-0.015em] text-[#292929]">
            Attendance
          </h2>
          <p className="mt-1 text-[12px] text-[#666662]">
            {formatAttendanceDate(effectiveToday)} · {employeeObj.teamName} ·{' '}
            {employeeObj.department}
          </p>
        </div>
      </section>

      {/* Consolidated Attendance Tabs */}
      <div
        role="tablist"
        aria-label="Employee attendance sections"
        className="flex flex-wrap items-center gap-1.5 rounded-[14px] border border-[#E4E1E0] bg-white p-2.5"
      >
        {ATTENDANCE_TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={[
                'inline-flex h-[34px] items-center rounded-[8px] border px-4 text-[12px] font-medium transition-colors cursor-pointer',
                active
                  ? 'border-[#292929] bg-[#292929] text-white'
                  : 'border-[#E4E1E0] bg-[#F8F8F6] text-[#52524E] hover:border-[#292929] hover:text-[#292929]',
              ].join(' ')}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === 'today' && (
        <>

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

      {/* Summary Cards */}
      <section
        aria-label="Today's attendance summary"
        className="grid grid-cols-1 min-[360px]:grid-cols-2 xl:grid-cols-4 gap-[16px]"
      >
        <KpiCard
          title="Today's Status"
          value={todayRecord.status}
          subtitle={formatAttendanceDate(effectiveToday)}
          tone="green"
          icon={<IconCheckCircle className="w-[18px] h-[18px]" />}
        />
        <KpiCard
          title="Check-In Time"
          value={todayRecord.checkIn ? formatTime12hSimple(todayRecord.checkIn) : '—'}
          subtitle={
            todayRecord.checkOut
              ? `Checked out ${formatTime12hSimple(todayRecord.checkOut)}`
              : 'Shift open'
          }
          tone="blue"
          icon={<IconAttendance className="w-[18px] h-[18px]" />}
        />
        <KpiCard
          title="Elapsed Session"
          value={elapsedDisplay}
          subtitle={recordedDuration}
          tone="yellow"
          icon={<IconAttendance className="w-[18px] h-[18px]" />}
        />
        <KpiCard
          title="Daily Report"
          value={todayRecord.reportStatus}
          subtitle={
            isReportSubmitted
              ? 'Checkout unlocked'
              : 'Required before manual checkout'
          }
          tone={isReportSubmitted ? 'green' : 'orange'}
          icon={<IconReviews className="w-[18px] h-[18px]" />}
          onClick={() => onNavigate('daily-reports')}
        />
      </section>

      {/* Main Session Card + Checkout Rule */}
      <section className="rounded-[16px] border border-[#E4E1E0] bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E4E1E0] pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[16px] font-semibold text-[#292929]">
                Today&apos;s Work Session
              </h3>
              <StatusBadge label={todayRecord.status} />
            </div>
            <p className="mt-1 text-[12px] text-[#666662]">
              {todayRecord.gpsZone}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => !isWeeklyOff && setIsCheckInOpen(true)}
              disabled={!canCheckIn || isWeeklyOff}
              className="h-[38px] rounded-[8px] bg-[#292929] px-5 text-[12px] font-medium text-white hover:bg-[#3A3A3A] disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed"
            >
              {isCheckedIn ? 'Already Checked In' : isWeeklyOff ? 'Sunday Weekly Off' : 'Check In (Photo + GPS)'}
            </button>

            <button
              type="button"
              disabled={!canCheckOut || isWeeklyOff}
              onClick={handleCheckOut}
              className="h-[38px] rounded-[8px] border border-[#292929] bg-[#F5D66F] px-5 text-[12px] font-semibold text-[#292929] hover:bg-[#eccb5f] disabled:border-[#E4E1E0] disabled:bg-[#F8F8F6] disabled:text-[#8A8A85] cursor-pointer disabled:cursor-not-allowed"
            >
              {isCheckedOut ? 'Checked Out' : 'Check Out'}
            </button>

            {isCheckedIn && todayRecord.selfieId && (
              <button
                type="button"
                onClick={() =>
                  setSelectedTodayDetail({ employee: employeeObj, record: todayRecord })
                }
                className="h-[38px] rounded-[8px] border border-[#E4E1E0] bg-white px-4 text-[12px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
              >
                {todayRecord.photoStatus === 'expired' ? 'Selfie Expired' : 'View Check-In Selfie'}
              </button>
            )}
          </div>
        </div>

        {/* Checkout Enforcement Notice */}
        {isCheckedIn && !isCheckedOut && !isReportSubmitted && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-[14px] border border-[#E7C658] bg-[#F5D66F]/25 px-4 py-3 text-[12px]">
            <div className="flex items-start gap-2.5 text-[#292929]">
              <IconLock className="w-[15px] h-[15px] mt-0.5 shrink-0" />
              <div>
                <p className="font-semibold">Checkout Locked Until Daily Work Report Is Submitted</p>
                <p className="mt-0.5 text-[11px] text-[#52524E]">
                  Per attendance policy, submit today&apos;s Daily Work Report first. Manual checkout does not require a second photo or GPS capture.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('daily-reports')}
              className="inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-[8px] bg-[#292929] px-4 text-[12px] font-medium text-white hover:bg-[#3A3A3A] cursor-pointer self-start sm:self-center"
            >
              <span>Submit Report</span>
              <IconArrowRight className="w-[13px] h-[13px] text-[#F5D66F]" />
            </button>
          </div>
        )}

        {isCheckedIn && !isCheckedOut && isReportSubmitted && (
          <div className="rounded-[14px] border border-[#C3DEC9] bg-[#D7E8DC]/45 px-4 py-3 text-[12px] text-[#1F4A2E]">
            Daily Work Report submitted. You may now complete manual checkout without another photo or GPS capture.
          </div>
        )}

        {/* Privacy & Retention Policy Note */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[12px]">
          <div className="rounded-[12px] border border-[#E4E1E0] bg-[#F8F8F6] p-3.5 space-y-1">
            <p className="font-semibold text-[#292929]">24-Hour Photo Retention Policy</p>
            <p className="text-[11px] text-[#52524E]">{todayRecord.photoNote}</p>
          </div>
          <div className="rounded-[12px] border border-[#E4E1E0] bg-[#F8F8F6] p-3.5 space-y-1">
            <p className="font-semibold text-[#292929]">7:00 PM Reminder Policy</p>
            <p className="text-[11px] text-[#52524E]">
              An automated in-app and email reminder is sent every day at 7:00 PM IST.
            </p>
          </div>
        </div>
      </section>

      <EmployeeCheckInModal
        isOpen={isCheckInOpen}
        authToken={authToken}
        employee={employeeObj}
        dateLabel={formatAttendanceDate(effectiveToday)}
        onClose={() => setIsCheckInOpen(false)}
        onSubmitCheckIn={handleConfirmCheckIn}
      />

      <AttendanceDetailsDrawer
        detail={selectedTodayDetail}
        authToken={authToken}
        onClose={() => setSelectedTodayDetail(null)}
      />
        </>
      )}

      {activeTab === 'history' && (
        <EmployeeAttendanceHistoryPage
          user={user}
          authToken={authToken}
          serverToday={effectiveToday}
          employees={employees}
          attendanceRecords={attendanceRecords}
          embedded
        />
      )}

      {activeTab === 'leave-wfh' && (
        <EmployeeLeaveWfhPage
          user={user}
          authToken={authToken}
          serverToday={effectiveToday}
          leaveRequests={leaveRequests}
          onLeaveRequestsChange={onLeaveRequestsChange}
          onLogActivity={onLogActivity}
          onNotifyApprover={onNotifyApprover}
          embedded
        />
      )}
    </div>
  );
}

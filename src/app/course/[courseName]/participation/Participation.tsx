"use client";
import { ReactNode, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTRPC } from "@/services/serverFunctions/trpcClient";
import { Spinner } from "@/components/Spinner";
import { ReloadIcon } from "@/components/icons/ActionIcons";
import {
  arranged,
  AttendancePoint,
  attendanceLine,
  DayAttendance,
  isoDay,
  plotted,
  StudentDay,
  StudentLine,
  studentLines,
} from "@/features/canvas/participation/attendance";

const dayName = (day: string) => new Date(`${day}T12:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
const said = ({ day, present, late, absent }: AttendancePoint) =>
  `${dayName(day)}: ${present + late} of ${present + late + absent} here${late ? `, ${late} late` : ""}`;

// the plot's box, inside room for the scale on the left and the months below
const width = 600;
const height = 160;
const left = 34;
const below = 18;
const right = 26;

function AttendanceChart({ line }: { line: AttendancePoint[] }) {
  const marks = plotted(line, width, height);
  const step = line.length > 1 ? width / (line.length - 1) : 0;
  // each month named under its first class day
  const months = line.flatMap(({ day }, i) => (i === 0 || day.slice(0, 7) !== line[i - 1].day.slice(0, 7) ? [{ i, day }] : []));
  return (
    <svg viewBox={`${-left} -8 ${width + left + right} ${height + below + 8}`} className="w-full text-slate-400" role="img" aria-label="Class attendance by class day">
      {[1, 0.5, 0].map((rate) => (
        <g key={rate}>
          <line x1={0} x2={width} y1={(1 - rate) * height} y2={(1 - rate) * height} stroke="currentColor" strokeOpacity={0.25} />
          <text x={-6} y={(1 - rate) * height + 4} textAnchor="end" fontSize={11} fill="currentColor">
            {rate * 100}%
          </text>
        </g>
      ))}
      {months.map(({ i, day }) => (
        <text key={day} x={i * step} y={height + 14} fontSize={11} fill="currentColor">
          {new Date(`${day}T12:00`).toLocaleDateString(undefined, { month: "short" })}
        </text>
      ))}
      <polyline points={marks.map(({ x, y }) => `${x},${y}`).join(" ")} fill="none" strokeWidth={2} strokeLinejoin="round" className="stroke-sky-400" />
      {marks.map(({ point, x, y }) => (
        <g key={point.day}>
          <circle cx={x} cy={y} r={4} strokeWidth={2} className="fill-sky-400 stroke-slate-900" />
          {/* a wider target than the dot, for the pointer */}
          <circle cx={x} cy={y} r={9} fill="transparent">
            <title>{said(point)}</title>
          </circle>
        </g>
      ))}
    </svg>
  );
}

// a student's days: the running average as a line, and a dot where the student was late, absent, or absent by arrangement
const rowHeight = 40;
const dotClass = (day: StudentDay) => (arranged(day) ? "fill-violet-400" : day.mark === "late" ? "fill-amber-400" : "fill-rose-400");
const dayNote = (day: StudentDay) => `${dayName(day.day)}: ${arranged(day) ? "absent, arranged" : day.mark}${day.badges.length ? ` (${day.badges.join(", ")})` : ""}`;

function StudentRow({ line, name }: { line: StudentLine; name: string }) {
  const marks = plotted(line.days, width, rowHeight);
  return (
    <div className="border-t border-slate-800 py-1">
      <div className="flex justify-between gap-3 text-slate-300">
        <span className="truncate">{name}</span>
        <span className="shrink-0 text-slate-500">
          {line.late} late · {line.absent - line.arranged} absent · {line.arranged} arranged
        </span>
      </div>
      <svg viewBox={`${-left} -6 ${width + left + right} ${rowHeight + 12}`} className="w-full text-slate-400" role="img" aria-label={`${name}: attendance, running average`}>
        <line x1={0} x2={width} y1={0} y2={0} stroke="currentColor" strokeOpacity={0.15} />
        <line x1={0} x2={width} y1={rowHeight} y2={rowHeight} stroke="currentColor" strokeOpacity={0.15} />
        <polyline points={marks.map(({ x, y }) => `${x},${y}`).join(" ")} fill="none" strokeWidth={2} strokeLinejoin="round" className="stroke-sky-400" />
        {marks.map(({ point, x, y }) =>
          point.mark === "present" ? null : (
            <g key={point.day}>
              <circle cx={x} cy={y} r={4} strokeWidth={2} className={`${dotClass(point)} stroke-slate-900`} />
              <circle cx={x} cy={y} r={9} fill="transparent">
                <title>{dayNote(point)}</title>
              </circle>
            </g>
          ),
        )}
      </svg>
    </div>
  );
}

const Key = ({ dot, children }: { dot: string; children: ReactNode }) => (
  <span className="inline-flex items-center gap-1">
    <span className={`inline-block size-2 rounded-full ${dot}`} />
    {children}
  </span>
);

/** Each student's running average, under the class's line; names from the roster, shown when asked for. */
function Students({ courseName, days }: { courseName: string; days: DayAttendance[] }) {
  const trpc = useTRPC();
  const roster = useQuery(trpc.roster.students.queryOptions(courseName, { staleTime: Infinity, retry: false }));
  const [named, setNamed] = useState(false);
  const [span, setSpan] = useState(5);
  const sortableNames = new Map(roster.data?.students.map((s) => [String(s.id), s.sortableName]));
  // in the roster's order (by name), whether or not the names show; a student no longer on it last
  const lines = studentLines(days, span).sort((a, b) => (sortableNames.get(a.id) ?? "\uffff").localeCompare(sortableNames.get(b.id) ?? "\uffff"));
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-slate-300">Students ({lines.length})</summary>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-slate-400">
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={named} onChange={(e) => setNamed(e.target.checked)} /> Names
        </label>
        <label className="flex items-center gap-1">
          Average over
          <input type="number" min={1} max={99} value={span} onChange={(e) => setSpan(Math.max(1, Number(e.target.value) || 1))} className="w-14 px-1 py-0" />
          class days
        </label>
        <Key dot="bg-amber-400">late</Key>
        <Key dot="bg-rose-400">absent</Key>
        <Key dot="bg-violet-400">absent, arranged</Key>
      </div>
      <div>
        {lines.map((line, i) => (
          <StudentRow key={line.id} line={line} name={named ? (sortableNames.get(line.id) ?? "Not on the roster") : `Student ${i + 1}`} />
        ))}
      </div>
    </details>
  );
}

/** The course's attendance over its class days, read from Roll Call through the server. */
export default function Participation({ courseName }: { courseName: string }) {
  const trpc = useTRPC();
  // asked for when the pane opens and when ↻ is pressed: each asking reads every class day from Roll Call
  const { data, error, isFetching, refetch } = useQuery(trpc.participation.attendance.queryOptions({ courseName, today: isoDay(new Date()) }, { staleTime: Infinity, retry: false }));
  const line = data && attendanceLine(data.days);
  const marked = line?.filter((point) => point.rate !== undefined).length;
  return (
    <div className="px-3 py-2 text-sm">
      <div className="flex items-center gap-2">
        <div className="font-semibold text-slate-200">Attendance</div>
        <button className="unstyled p-1 text-slate-400 hover:text-slate-200" onClick={() => refetch()} disabled={isFetching} title="Read again from Roll Call" aria-label="Read again from Roll Call">
          {isFetching ? <Spinner /> : <ReloadIcon />}
        </button>
        {isFetching && <span className="text-slate-500">Reading Roll Call…</span>}
      </div>
      {error && <p className="text-rose-300">{error.message}</p>}
      {data && !data.rollCall && <p className="text-slate-500">This course has no Roll Call Attendance assignment in Canvas.</p>}
      {line && data.rollCall && (
        <>
          <AttendanceChart line={line} />
          <p className="text-slate-500">
            Attendance taken on {marked} of {line.length} class days so far. A student marked late counts as here; days with no attendance taken are left out.
          </p>
          <Students courseName={courseName} days={data.days} />
        </>
      )}
    </div>
  );
}

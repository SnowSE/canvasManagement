"use client";
import { useQuery } from "@tanstack/react-query";
import { useTRPC } from "@/services/serverFunctions/trpcClient";
import { Spinner } from "@/components/Spinner";
import { ReloadIcon } from "@/components/icons/ActionIcons";
import { AttendancePoint, attendanceLine, plotted } from "@/features/canvas/participation/attendance";

const dayName = (day: string) => new Date(`${day}T12:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
const said = ({ day, present, late, absent }: AttendancePoint) =>
  `${dayName(day)}: ${present + late} of ${present + late + absent} here${late ? `, ${late} late` : ""}`;

// the plot's box, inside room for the scale on the left and the months below
const width = 600;
const height = 160;
const left = 34;
const below = 18;

function AttendanceChart({ line }: { line: AttendancePoint[] }) {
  const marks = plotted(line, width, height);
  const step = line.length > 1 ? width / (line.length - 1) : 0;
  // each month named under its first class day
  const months = line.flatMap(({ day }, i) => (i === 0 || day.slice(0, 7) !== line[i - 1].day.slice(0, 7) ? [{ i, day }] : []));
  return (
    <svg viewBox={`${-left} -8 ${width + left + 8} ${height + below + 8}`} className="w-full text-slate-400" role="img" aria-label="Class attendance by class day">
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

/** The course's attendance over its class days, read from Roll Call through the server. */
export default function Participation({ courseName }: { courseName: string }) {
  const trpc = useTRPC();
  // asked for when the pane opens and when ↻ is pressed: each asking reads every class day from Roll Call
  const { data, error, isFetching, refetch } = useQuery(trpc.participation.attendance.queryOptions(courseName, { staleTime: Infinity, retry: false }));
  const line = data && attendanceLine(data.days);
  const marked = line?.filter((point) => point.rate !== undefined).length;
  return (
    <div className="px-3 py-2 text-sm">
      <div className="flex items-center gap-2">
        <h2 className="font-semibold text-slate-200">Attendance</h2>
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
        </>
      )}
    </div>
  );
}

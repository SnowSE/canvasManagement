"use client";
import { Fragment, MouseEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { useTRPC } from "@/services/serverFunctions/trpcClient";
import { Spinner } from "@/components/Spinner";
import { ReloadIcon } from "@/components/icons/ActionIcons";
import { useLocalCourseSettingsQuery } from "@/features/local/course/localCoursesHooks";
import { canvasAssignmentKeys, useCanvasAssignmentsQuery } from "@/features/canvas/hooks/canvasAssignmentHooks";
import { CanvasAssignment } from "@/features/canvas/models/assignments/canvasAssignment";
import {
  arranged,
  asksAgainIn,
  asksPastDay,
  AttendancePoint,
  Cell,
  chosenAfterMark,
  attendanceLine,
  DayAttendance,
  isoDay,
  marksOverwritten,
  Mix,
  nearestLine,
  plotted,
  prearrangedBadge,
  picked as pickedOf,
  rollCallAmong,
  pickAt,
  Picking,
  pointAt,
  smoothed,
  stretches,
  StudentDay,
  StudentLine,
  studentIn,
  studentLines,
  together,
} from "@/features/canvas/participation/attendance";

const dateOf = (day: string) => new Date(`${day}T12:00`);
const dayName = (day: string) => dateOf(day).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
const monthName = (day: string) => dateOf(day).toLocaleDateString(undefined, { month: "short" });
const startsMonth = (days: { day: string }[], i: number) => i === 0 || days[i].day.slice(0, 7) !== days[i - 1].day.slice(0, 7);
const said = ({ day, present, late, absent }: AttendancePoint) =>
  `${dayName(day)}: ${present + late} of ${present + late + absent} here${late ? `, ${late} late` : ""}`;

// how a student's day shows, in the chart's dots and the table's cells: a letter as well as a colour
const kinds = {
  present: { letter: "·", text: "text-slate-600", stroke: "", label: "here" },
  late: { letter: "L", text: "text-amber-400", stroke: "stroke-amber-400", label: "late" },
  // Roll Call's "absent" is said as missing here, and its ABSENT - PREARRANGED badge as communicated before missing
  absent: { letter: "M", text: "text-rose-400", stroke: "stroke-rose-400", label: "missing" },
  arranged: { letter: "C", text: "text-violet-400", stroke: "stroke-violet-400", label: "communicated before missing" },
};
const kindOf = (day: StudentDay) => (day.mark ? kinds[arranged(day) ? "arranged" : day.mark] : undefined);
const dayNote = (day: StudentDay) => `${dayName(day.day)}: ${kindOf(day)?.label ?? "not marked"}${day.badges.length ? ` (${day.badges.join(", ")})` : ""}`;

// the plot's box, inside room for the scale on the left, the months below and the last month's name on the right
const width = 600;
const height = 180;
const left = 34;
const below = 18;
const right = 26;
const view = { x: -left, y: -8, width: width + left + right, height: height + below + 8 };
const path = (marks: { x: number; y: number }[]) => marks.map(({ x, y }) => `${x},${y}`).join(" ");

/**
 * A line coloured by what its days were: each day's stretch (see stretches) is
 * drawn once for each kind of day in its mix, as a dash that long, so that a
 * stretch over days half here and half absent is half one colour, half the other.
 * `here` is the colour for the days come to; `said` is what pointing at a day says.
 */
function ColouredLine<P extends { day: string; mix?: Mix }>({ marks, here, said }: { marks: { point: P; x: number; y: number }[]; here: string; said: (point: P) => string }) {
  return (
    <g fill="none" strokeWidth={2} strokeLinejoin="round">
      {stretches(marks).map(({ point, path: stretch, parts }) =>
        parts.map(({ kind, start, share }) => (
          // the stretch counts as 1 long: the dash is this kind's share of it, starting where the kinds before end
          <polyline key={`${point.day} ${kind}`} points={path(stretch)} pathLength={1} strokeDasharray={`${share} 1`} strokeDashoffset={-start} className={kind === "present" ? here : kinds[kind].stroke} />
        )),
      )}
      {marks.map(({ point, x, y }) => (
        // a target for the pointer at each day
        <circle key={point.day} cx={x} cy={y} r={8} fill="transparent" stroke="none">
          <title>{said(point)}</title>
        </circle>
      ))}
    </g>
  );
}

/** The class's line over every student's, all running averages; the picked student's line stands out. Lines are coloured by their late and absent days (see ColouredLine). */
function AttendanceChart({ line, students, picked, onPoint, onPick }: { line: AttendancePoint[]; students: StudentLine[]; picked?: StudentLine; onPoint: (id?: string) => void; onPick: (id?: string) => void }) {
  const step = line.length > 1 ? width / (line.length - 1) : 0;
  const classMarks = plotted(line, width, height);
  const lines = students.map((student) => ({ id: student.id, marks: plotted(student.days, width, height) }));
  // the student whose line the pointer is nearest (within a few pixels), wherever in the drawing it is and whatever is drawn over the line
  const under = (e: MouseEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const scale = view.width / box.width;
    return nearestLine(lines, { x: view.x + (e.clientX - box.left) * scale, y: view.y + (e.clientY - box.top) * scale }, 8, picked?.id);
  };
  return (
    <svg
      viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
      className="w-full text-slate-400"
      role="img"
      aria-label="Attendance by class day: the class and each student, as running averages"
      onMouseMove={(e) => onPoint(under(e))}
      onMouseLeave={() => onPoint(undefined)}
      onClick={(e) => onPick(under(e))}
    >
      {[1, 0.5, 0].map((rate) => (
        <g key={rate}>
          <line x1={0} x2={width} y1={(1 - rate) * height} y2={(1 - rate) * height} stroke="currentColor" strokeOpacity={0.25} />
          <text x={-6} y={(1 - rate) * height + 4} textAnchor="end" fontSize={11} fill="currentColor">
            {rate * 100}%
          </text>
        </g>
      ))}
      {line.map(({ day }, i) =>
        startsMonth(line, i) ? (
          <text key={day} x={i * step} y={height + 14} fontSize={11} fill="currentColor">
            {monthName(day)}
          </text>
        ) : null,
      )}
      {lines.map(({ id, marks }) => (
        <polyline key={id} points={path(marks)} fill="none" strokeWidth={1} strokeLinejoin="round" stroke="currentColor" strokeOpacity={picked ? 0.2 : 0.45} />
      ))}
      <g opacity={picked ? 0.4 : 1}>
        <ColouredLine marks={classMarks} here="stroke-sky-400" said={said} />
      </g>
      {picked && <ColouredLine marks={plotted(picked.days, width, height)} here="stroke-slate-100" said={dayNote} />}
    </svg>
  );
}

/** Every student's every class day, a letter a cell; pointing at a row (or clicking, to keep it) picks the student in the chart. */
/** A mark to change: a student's for a day, or (studentId null) every student's. */
type TableProps = {
  students: StudentLine[];
  name: (student: StudentLine, i: number) => string;
  /** The student's address, where the name may be a link for writing to them (not while names are hidden: a link shows its address). */
  email: (student: StudentLine) => string | undefined;
  pickedId?: string;
  onPoint: (id?: string) => void;
  onPick: (id: string) => void;
  /** The days whose marks can be changed just now (none unless editing is on), the cell chosen for changing, and choosing one. */
  editable: (day: string) => boolean;
  /** Today, whose column is lit. */
  today: string;
  chosen?: Cell;
  onChoose: (cell: Cell) => void;
};

function AttendanceTable({ students, name, email, pickedId, onPoint, onPick, editable, today, chosen, onChoose }: TableProps) {
  const days = students[0]?.days ?? [];
  // the name stays put while the days scroll under it, so it carries its own background: the row's, when the row is lit
  const sticky = (lit: boolean) => `sticky left-0 ${lit ? "bg-slate-800 text-slate-100" : "bg-slate-900 text-slate-300"}`;
  const cell = "border-0! py-0.5!";
  // opened on the most recent days, where attendance is taken; and again only when a class day is added,
  // not when a mark or an option changes
  const table = useRef<HTMLTableElement>(null);
  useLayoutEffect(() => {
    if (table.current) table.current.scrollLeft = table.current.scrollWidth;
  }, [days.length]);
  return (
    // the app's tables (globals.css) scroll sideways themselves, and are roomier and ruled: undone here, cell by cell
    <table ref={table} className="border-0! text-xs whitespace-nowrap" onMouseLeave={() => onPoint(undefined)}>
        <thead className="text-xs!">
          <tr className="text-slate-500">
            <th className={`${sticky(false)} ${cell} px-2! text-left font-normal text-slate-500!`}>Student</th>
            {(["late", "absent", "arranged"] as const).map((kind) => (
              <th key={kind} className={`${cell} px-1! font-normal ${kinds[kind].text}`} title={`Days ${kinds[kind].label}`}>
                {kinds[kind].letter}
              </th>
            ))}
            {days.map(({ day }, i) => (
              <th key={day} className={`${cell} w-5 min-w-5 px-0! text-center align-bottom font-normal ${day === today ? "bg-slate-800 text-slate-200" : ""}`} title={dayName(day)}>
                {startsMonth(days, i) && <div className="text-left">{monthName(day)}</div>}
                {dateOf(day).getDate()}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {/* everyone: how many came each day, and when marks can be changed, the cell that changes the whole day's */}
          <tr className={chosen?.studentId === null ? "bg-slate-800" : ""} onMouseEnter={() => onPoint(undefined)}>
            <td className={`${sticky(chosen?.studentId === null)} ${cell} px-2! italic`}>All students</td>
            <td className={cell} colSpan={3} />
            {days.map(({ day }) => {
              const marked = students.filter((s) => s.days.find((d) => d.day === day)?.mark).length;
              const here = students.filter((s) => ["present", "late"].includes(s.days.find((d) => d.day === day)?.mark ?? "")).length;
              const canChange = editable(day);
              const isChosen = chosen?.studentId === null && chosen.day === day;
              return (
                <td
                  key={day}
                  className={`${cell} px-0! text-center text-slate-400 ${canChange ? "cursor-pointer hover:outline hover:outline-sky-400" : ""} ${day === today ? "bg-slate-800" : ""} ${isChosen ? "outline outline-2 outline-sky-400" : ""}`}
                  title={marked ? `${dayName(day)}: ${here} of ${marked} here` : `${dayName(day)}: not marked`}
                  onClick={canChange ? () => onChoose({ studentId: null, day }) : undefined}
                >
                  {marked ? here : canChange ? "–" : ""}
                </td>
              );
            })}
          </tr>
          {students.map((student, i) => {
            // lit: the student pointed at or picked for the chart, or the one whose mark is being changed
            const lit = student.id === pickedId || student.id === chosen?.studentId;
            return (
            <tr key={student.id} className={`cursor-pointer ${lit ? "bg-slate-800" : ""}`} onMouseEnter={() => onPoint(student.id)} onClick={() => onPick(student.id)}>
              <td className={`${sticky(lit)} ${cell} max-w-48 truncate px-2!`}>
                {email(student) ? (
                  // the link, not the row: writing to a student does not pick them
                  <a href={`mailto:${email(student)}`} title="Write an email to this student" className="hover:underline" onClick={(e) => e.stopPropagation()}>
                    {name(student, i)}
                  </a>
                ) : (
                  name(student, i)
                )}
              </td>
              <td className={`${cell} px-1! text-center text-slate-400`}>{student.late}</td>
              <td className={`${cell} px-1! text-center text-slate-400`}>{student.absent - student.arranged}</td>
              <td className={`${cell} px-1! text-center text-slate-400`}>{student.arranged}</td>
              {student.days.map((day) => {
                const isChosen = chosen?.studentId === student.id && chosen.day === day.day;
                const canChange = editable(day.day);
                return (
                  <td
                    key={day.day}
                    className={`${cell} px-0! text-center ${kindOf(day)?.text ?? ""} ${canChange ? "hover:outline hover:outline-sky-400" : ""} ${day.day === today ? "bg-slate-800" : ""} ${isChosen ? "outline outline-2 outline-sky-400" : ""}`}
                    title={dayNote(day)}
                    onClick={
                      canChange
                        ? (e) => {
                            // the cell, not the row: choosing a mark to change does not pick the student
                            e.stopPropagation();
                            onChoose({ studentId: student.id, day: day.day });
                          }
                        : undefined
                    }
                  >
                    {kindOf(day)?.letter ?? (canChange ? "–" : "")}
                  </td>
                );
              })}
            </tr>
            );
          })}
        </tbody>
      </table>
  );
}

const choices = [
  { attendance: "present", prearranged: false, label: "Here" },
  { attendance: "late", prearranged: false, label: "Late" },
  { attendance: "absent", prearranged: false, label: "Missing" },
  // absent, with Roll Call's badge that says it was arranged beforehand
  { attendance: "absent", prearranged: true, label: "Communicated Before Missing" },
  { attendance: null, prearranged: false, label: "Not marked" },
] as const;

/** One course's attendance, where marks can be changed, or several courses' as one (see together), which only shows. */
function Attendance({ courses, today, days, rollCallPage, setUp, onDeleted, ...wanting }: { courses: string[]; today: string; days: DayAttendance[]; rollCallPage?: string; setUp?: boolean; onDeleted: () => void } & Wanting) {
  const [courseName, ...others] = courses;
  const several = others.length > 0;
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const canvasId = useLocalCourseSettingsQuery().data.canvasId;
  // Changing marks: a cell chosen and then a mark chosen for it, two clicks, on any class day so far
  // (a past day says that it is one). Nothing shows as changed until Roll Call has answered with the
  // day as it then is. Several courses shown as one only show.
  const [chosen, setChosen] = useState<Cell>();
  // taking a day's attendance down the column: a saved mark moves on to the next student
  const [movesOn, setMovesOn] = useState(true);
  // a mark for everyone that would change marks already taken is asked for twice: the button, then the button again
  const [confirming, setConfirming] = useState<string>();
  const editable = () => !several;
  const attendanceKey = trpc.participation.attendance.queryKey({ courseName, today, ...(setUp && { setUp }) });
  const mark = useMutation(
    trpc.participation.mark.mutationOptions({
      onSuccess: async (day, sent) => {
        // a reading under way began before the mark: it must not land over the day as it now is
        await queryClient.cancelQueries({ queryKey: attendanceKey });
        queryClient.setQueryData(attendanceKey, (was) => was && { ...was, days: was.days.map((d) => (d.day === day.day ? day : d)) });
        setConfirming(undefined);
        // no assignment known yet: Roll Call makes it a few seconds after the first mark, and Canvas's list is read again for it
        const listed = canvasAssignmentKeys.assignments(canvasId);
        const unknown = () => !rollCallAmong(queryClient.getQueryData<CanvasAssignment[]>(listed) ?? []);
        // usually within seconds; after its assignment was deleted, a couple of minutes
        if (unknown()) for (const seconds of [6, 30, 90, 180]) setTimeout(() => unknown() && queryClient.invalidateQueries({ queryKey: listed }), seconds * 1000);
        setChosen((was) => chosenAfterMark(was, sent, students.map((s) => s.id), movesOn));
      },
      // the change may or may not have reached Roll Call: read again what it has
      onError: () => queryClient.invalidateQueries({ queryKey: attendanceKey }),
    }),
  );
  const rosters = useQueries({ queries: courses.map((course) => trpc.roster.students.queryOptions(course, { staleTime: Infinity, retry: false })) });
  const onRoster = rosters.flatMap((roster, i) => (roster.data?.students ?? []).map((s) => ({ ...s, key: several ? studentIn(courses[i], s.id) : String(s.id) })));
  const [named, setNamed] = useState(false);
  // how many class days the lines average over, and how much less than a full day a late one counts
  const [span, setSpan] = useState(5);
  const [lateDiscount, setLateDiscount] = useState(20);
  // the student the pointer is on, else the one clicked
  const [picking, setPicking] = useState<Picking>({});
  const setPointed = (id?: string) => setPicking((was) => pointAt(was, id));
  const keep = (id?: string) => setPicking((was) => pickAt(was, id));
  const sortableNames = new Map(onRoster.map((s) => [s.key, s.sortableName]));
  const emails = new Map(onRoster.map((s) => [s.key, s.email]));
  // in the roster's order (by name), whether or not the names show; a student no longer on it last
  const students = studentLines(days, span, lateDiscount / 100).sort((a, b) => (sortableNames.get(a.id) ?? "￿").localeCompare(sortableNames.get(b.id) ?? "￿"));
  const daily = attendanceLine(days, lateDiscount / 100);
  const marked = daily.filter((point) => point.rate !== undefined).length;
  const pickedId = pickedOf(picking);
  const courseOf = (student: StudentLine) => (several ? ` · ${courses.find((course) => student.id.startsWith(studentIn(course, "")))}` : "");
  const nameOf = (student: StudentLine, i: number) => (named ? (sortableNames.get(student.id) ?? "Not on the roster") : `Student ${i + 1}`) + courseOf(student);
  // the days the chosen cell stands for: the one student's, or every student's
  const chosenStudent = students.find((s) => s.id === chosen?.studentId);
  const chosenDays = chosen ? (chosen.studentId === null ? students : chosenStudent ? [chosenStudent] : []).flatMap((s) => s.days.filter((d) => d.day === chosen.day)) : [];
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1 text-slate-400">
        <label className="flex items-center gap-2" title="Each line is the average of this many class days up to that day: the student's own marked days, and for the class the days attendance was taken. At 1, each day's own figure.">
          Averaged over
          <input type="range" min={1} max={15} value={span} onChange={(e) => setSpan(Number(e.target.value))} />
          <span className="w-24 text-slate-300">{span === 1 ? "1 class day" : `${span} class days`}</span>
        </label>
        <label className="flex items-center gap-2" title="How much less than a full day a late day counts: at 20%, a late day is four fifths of a day here.">
          Late counts
          <input type="range" min={0} max={100} step={5} value={lateDiscount} onChange={(e) => setLateDiscount(Number(e.target.value))} />
          <span className="w-16 text-slate-300">{lateDiscount}% less</span>
        </label>
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={named} onChange={(e) => setNamed(e.target.checked)} /> Names
        </label>
      </div>
      <AttendanceChart line={smoothed(daily, span, lateDiscount / 100)} students={students} picked={students.find((s) => s.id === (pickedId ?? chosen?.studentId))} onPoint={setPointed} onPick={keep} />
      <p className="text-slate-500">
        The class in blue, each student in grey; a line turns amber, red or violet for as much of each stretch as its days were late, missing or communicated before missing. Attendance taken on {marked} of {daily.length} class days so far. Days with no attendance taken are left out.
      </p>
      <details className="mt-3" open>
        <summary className="cursor-pointer text-slate-300">Students ({students.length})</summary>
        <div className="flex flex-wrap gap-x-4 py-1 text-slate-500">
          {(["late", "absent", "arranged"] as const).map((kind) => (
            <span key={kind}>
              <span className={kinds[kind].text}>{kinds[kind].letter}</span> {kinds[kind].label}
            </span>
          ))}
          {/* Roll Call's own page opens on today; it has no address for another day, so this is one link, not one a day */}
          {rollCallPage && (
            <a href={rollCallPage} target="_blank" rel="noreferrer" className="ml-auto text-sky-400 underline">
              Open Roll Call in Canvas
            </a>
          )}
        </div>
        <AttendanceTable
          students={students}
          name={nameOf}
          email={(student) => (named ? emails.get(student.id) || undefined : undefined)}
          pickedId={pickedId}
          onPoint={setPointed}
          onPick={keep}
          editable={editable}
          today={today}
          chosen={chosen}
          onChoose={(cell) => {
            // not while a mark is saving: its cell stays chosen until Roll Call has answered
            if (mark.isPending) return;
            mark.reset();
            setConfirming(undefined);
            setChosen(cell);
          }}
        />
        {!several && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 text-slate-400">
            <span className="text-slate-500">Click a cell, then the mark. Changes go to Roll Call and the Canvas grade.</span>
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={movesOn} onChange={(e) => setMovesOn(e.target.checked)} /> Go to the next student after each mark
            </label>
            <RollCallAssignment courseName={courseName} onDeleted={onDeleted} {...wanting} />
          </div>
        )}
        {chosen && chosenDays.length > 0 && editable() && (
          <div className="mt-2 flex flex-wrap items-center gap-2 rounded border border-sky-800 px-2 py-1">
            {choices.map(({ attendance, prearranged, label }) => {
              const one = chosen.studentId === null ? undefined : chosenDays[0];
              const overwritten = one ? 0 : marksOverwritten(chosenDays, attendance, prearranged);
              // the mark the student has already: nothing to send, but going down the column it still moves on
              const already = !!one && (one.mark ?? null) === attendance && one.badges.includes(prearrangedBadge) === prearranged;
              return (
                <button
                  key={label}
                  className={"px-2 py-0.5 text-sm " + (already ? "ring-1 ring-sky-400" : "")}
                  title={already ? "The mark as it is" + (movesOn ? ": click to leave it and go to the next student" : "") : undefined}
                  disabled={mark.isPending || (already && !movesOn)}
                  onClick={() => {
                    if (already) return setChosen((was) => chosenAfterMark(was, chosen, students.map((s) => s.id), movesOn));
                    if (overwritten && confirming !== label) return setConfirming(label);
                    const now = isoDay(new Date());
                    mark.mutate({ courseName, today: now, day: chosen.day, pastDay: asksPastDay(chosen.day, now), ...(setUp && { setUp }), studentId: chosen.studentId, attendance, prearranged });
                  }}
                >
                  {confirming === label ? `${label}: change ${overwritten} marks already taken` : label}
                </button>
              );
            })}
            {confirming && (
              <button className="unstyled px-1 text-slate-400 underline" onClick={() => setConfirming(undefined)}>
                Cancel
              </button>
            )}
            {/* after the buttons, so that they stay put from one student to the next */}
            <span className="text-slate-200">
              {chosenStudent ? nameOf(chosenStudent, students.indexOf(chosenStudent)) : `All ${students.length} students`} · {dayName(chosen.day)}
              {chosen.day !== isoDay(new Date()) && <span className="text-amber-400"> (a past day)</span>}
            </span>
            {mark.isPending && <span className="text-slate-500">Saving to Roll Call…</span>}
            {mark.error && <span className="text-rose-300">Not confirmed ({mark.error.message}). The table now shows what Roll Call has.</span>}
          </div>
        )}
      </details>
    </>
  );
}

/**
 * Roll Call's assignment in Canvas: the category (assignment group) it counts in, what it is worth, and deleting it.
 * Roll Call makes the assignment when the first mark is saved, in the course's first category and worth 100:
 * a category or points chosen before then are kept by the pane (`wanted`) and sent once the assignment is there.
 */
type Wanted = { groupName?: string; points?: number };
type Wanting = { wanted: Wanted; setWanted: (change: (was: Wanted) => Wanted) => void };

function RollCallAssignment({ courseName, onDeleted, wanted, setWanted }: { courseName: string; onDeleted: () => void } & Wanting) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data: settings } = useLocalCourseSettingsQuery();
  const assignments = useCanvasAssignmentsQuery();
  const its = rollCallAmong(assignments.data ?? []);
  const groups = settings.assignmentGroups.filter((group) => group.canvasId !== undefined);
  const now = groups.find((group) => group.canvasId === its?.assignment_group_id);
  // the list of Canvas's assignments is read again: it says how the assignment now is
  const reread = { onSettled: () => queryClient.invalidateQueries({ queryKey: canvasAssignmentKeys.assignments(settings.canvasId) }) };
  const move = useMutation(trpc.participation.setCategory.mutationOptions(reread));
  const worth = useMutation(trpc.participation.setPoints.mutationOptions(reread));
  const remove = useMutation(trpc.participation.removeAssignment.mutationOptions({
      ...reread,
      onSuccess: () => {
        // gone from the list at once: the list read again (reread) then agrees
        queryClient.setQueryData<CanvasAssignment[]>(canvasAssignmentKeys.assignments(settings.canvasId), (was) => was?.filter((a) => a.id !== its?.id));
        setDeleting(false);
        onDeleted();
      },
    }),
  );
  // deleting takes the grades with it: asked for twice
  const [deleting, setDeleting] = useState(false);
  const made = its?.id;
  useEffect(() => {
    if (made === undefined) return;
    if (wanted.groupName !== undefined) move.mutate({ courseName, groupName: wanted.groupName }, { onSettled: () => setWanted((was) => ({ ...was, groupName: undefined })) });
    if (wanted.points !== undefined) worth.mutate({ courseName, points: wanted.points }, { onSettled: () => setWanted((was) => ({ ...was, points: undefined })) });
    // only when the assignment appears
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [made]);
  if (settings.name !== courseName) return null;
  const error = move.error ?? worth.error ?? remove.error;
  return (
    <>
      {groups.length > 0 && (
        <label className="flex items-center gap-1" title="The category Roll Call's assignment counts in. Roll Call makes the assignment when the first mark is saved.">
          Category
          <select
            value={move.variables?.groupName ?? now?.name ?? wanted.groupName ?? ""}
            disabled={move.isPending}
            onChange={(e) => (its ? move.mutate({ courseName, groupName: e.target.value }) : setWanted((was) => ({ ...was, groupName: e.target.value })))}
          >
            {!now && <option value="">{assignments.isFetching ? "…" : its ? "not set" : "Roll Call's choice"}</option>}
            {groups.map((group) => (
              <option key={group.id}>{group.name}</option>
            ))}
          </select>
        </label>
      )}
      <label className="flex items-center gap-1" title="What Roll Call's assignment is worth in Canvas (100 unless changed). A student's grade is out of the new points from their next mark on.">
        Points
        <input
          // drawn again with Canvas's value once that has changed
          key={its?.points_possible ?? "none"}
          type="number"
          min={0}
          className="w-16"
          defaultValue={its?.points_possible ?? wanted.points ?? 100}
          disabled={worth.isPending}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          onBlur={(e) => {
            const points = e.target.valueAsNumber;
            const now = its?.points_possible ?? wanted.points ?? 100;
            if (!Number.isFinite(points) || points < 0) e.target.value = String(now);
            else if (!its) setWanted((was) => ({ ...was, points }));
            else if (points !== now) worth.mutate({ courseName, points });
          }}
        />
      </label>
      
      {its && (
        <>
          {deleting ? (
            <span className="flex items-center gap-2 text-rose-300">
              Delete Roll Call&rsquo;s assignment from Canvas, and the grades on it?
              <button className="unstyled underline" disabled={remove.isPending} onClick={() => remove.mutate({ courseName })}>
                {remove.isPending ? "Deleting…" : "Delete"}
              </button>
              <button className="unstyled underline text-slate-400" onClick={() => setDeleting(false)}>
                Keep
              </button>
            </span>
          ) : (
            <button className="unstyled text-slate-400 underline" title="Deletes Roll Call's assignment, and the grades on it, from Canvas. The marks stay in Roll Call, which makes a new assignment at a later mark." onClick={() => setDeleting(true)}>
              Delete assignment…
            </button>
          )}
        </>
      )}
      {error && <span className="text-rose-300">{error.message}</span>}
    </>
  );
}

/** The attendance of the course, or of several courses as one, over their class days, read from Roll Call through the server. */
export default function Participation({ courses }: { courses: string[] }) {
  const trpc = useTRPC();
  // asked for when the pane opens and when ↻ is pressed: each asking reads every class day from Roll Call
  // today as this window has it since it opened or last read: ↻ after midnight reads the new day too
  const [today, setToday] = useState(() => isoDay(new Date()));
  // a course whose Roll Call has no assignment yet is opened only once that is asked for here: its first mark makes the assignment
  const [setUp, setSetUp] = useState(false);
  // the category and points chosen for an assignment Roll Call has yet to make
  const [wanted, setWanted] = useState<Wanted>({});
  const wanting = { wanted, setWanted };
  const queryClient = useQueryClient();
  const canvasId = useLocalCourseSettingsQuery().data.canvasId;
  // Set up attendance: the server has Roll Call make its assignment, with the category and points chosen here.
  // Where Roll Call makes none, the course is opened all the same (setUp), for marks to be taken.
  const settingUp = useMutation(
    trpc.participation.setUpAttendance.mutationOptions({
      onSuccess: ({ made }) => {
        if (!made) return setSetUp(true);
        setSetUp(false);
        setWanted({});
        void queryClient.invalidateQueries({ queryKey: canvasAssignmentKeys.assignments(canvasId) });
        void queryClient.invalidateQueries({ queryKey: trpc.participation.attendance.queryKey({ courseName: courses[0], today }) });
      },
    }),
  );
  // Roll Call holds on to an assignment deleted from Canvas for some twenty minutes, and makes no other meanwhile:
  // asked again every few minutes, while this pane is open, until it has
  const waiting = settingUp.data?.made === false && setUp && !settingUp.isPending;
  const askAgain = settingUp.mutate;
  const course = courses[0];
  // how many times it has been asked again since the last click
  const [askedAgain, setAskedAgain] = useState(0);
  const pause = waiting ? asksAgainIn(askedAgain) : undefined;
  useEffect(() => {
    if (pause === undefined) return;
    const timer = setTimeout(() => {
      setAskedAgain((n) => n + 1);
      askAgain({ courseName: course, ...wanted });
    }, pause);
    return () => clearTimeout(timer);
  }, [pause, askAgain, course, wanted]);
  // its assignment deleted, the course is one with no attendance again
  const onDeleted = () => {
    const asked = { courseName: courses[0], today };
    setSetUp(false);
    // said at once, not after Roll Call has been read again; a later setting up reads afresh
    queryClient.removeQueries({ queryKey: trpc.participation.attendance.queryKey({ ...asked, setUp: true }) });
    queryClient.setQueryData(trpc.participation.attendance.queryKey(asked), { rollCall: false, days: [] });
  };
  const reads = useQueries({ queries: courses.map((courseName) => trpc.participation.attendance.queryOptions({ courseName, today, ...(setUp && { setUp }) }, { staleTime: Infinity, retry: false })) });
  const isFetching = reads.some((read) => read.isFetching);
  // said of which course, when there are several
  const of = (i: number) => (courses.length > 1 ? `${courses[i]}: ` : "");
  const taken = reads.flatMap(({ data }, i) => (data?.rollCall ? [{ course: courses[i], days: data.days, page: data.page }] : []));
  return (
    <div className="px-3 py-2 text-sm">
      <div className="flex items-center gap-2">
        <div className="font-semibold text-slate-200">Attendance</div>
        <button className="unstyled p-1 text-slate-400 hover:text-slate-200" onClick={() => (isoDay(new Date()) === today ? reads.forEach((read) => read.refetch()) : setToday(isoDay(new Date())))} disabled={isFetching} title="Read again from Roll Call" aria-label="Read again from Roll Call">
          {isFetching ? <Spinner /> : <ReloadIcon />}
        </button>
        {isFetching && <span className="text-slate-500">Reading Roll Call…</span>}
        {settingUp.data?.made === false && setUp && (
          <span className="text-amber-400">
            Roll Call has made no assignment yet: after its assignment is deleted it makes none for a while. {settingUp.isPending ? "Asking again…" : pause === undefined ? "Asked for half an hour without one. " : "Asked again every three minutes, for half an hour, while this pane is open; marks can be taken meanwhile."}
            {pause === undefined && !settingUp.isPending && (
              <button className="unstyled underline" onClick={() => (setAskedAgain(0), askAgain({ courseName: course, ...wanted }))}>
                Ask again
              </button>
            )}
          </span>
        )}
        {/* an asking that failed, its own included: said here, where the course's marks now show, and asked no more by itself */}
        {settingUp.error && setUp && (
          <span className="text-rose-300">
            {settingUp.error.message}{" "}
            <button className="unstyled underline" onClick={() => (setAskedAgain(0), askAgain({ courseName: course, ...wanted }))}>
              Ask again
            </button>
          </span>
        )}
      </div>
      {reads.map(({ data, error }, i) => (
        <Fragment key={courses[i]}>
          {error && <p className="text-rose-300">{of(i) + error.message}</p>}
          {data && !data.rollCall && (
            <p className="text-slate-500">
              <span>{of(i)}This course has no Roll Call Attendance assignment in Canvas.</span>{" "}
              {courses.length === 1 &&
                (setUp ? (
                  "Roll Call is not among the course's tools either."
                ) : (
                  <span className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-400">
                    <RollCallAssignment courseName={courses[0]} onDeleted={onDeleted} {...wanting} />
                    <button
                      className="unstyled text-sky-400 underline"
                      disabled={settingUp.isPending}
                      onClick={() => (setAskedAgain(0), settingUp.mutate({ courseName: courses[0], ...wanted }))}
                      title="Has Roll Call make its assignment in Canvas, published, with the category and points chosen here. No mark is changed: Roll Call is asked to send its grades again, which is when it makes the assignment."
                    >
                      Set up attendance
                    </button>
                    {settingUp.isPending && <span className="text-slate-500">Setting up: asking Roll Call for its assignment…</span>}
                    {settingUp.error && <span className="text-rose-300">{settingUp.error.message}</span>}
                  </span>
                ))}
            </p>
          )}
        </Fragment>
      ))}
      {/* several courses show once all have been read: one chart, not one that grows */}
      {taken.length === 1 && reads.every((read) => !read.isPending) && <Attendance courses={[taken[0].course]} today={today} days={taken[0].days} rollCallPage={taken[0].page} setUp={setUp} onDeleted={onDeleted} {...wanting} />}
      {taken.length > 1 && reads.every((read) => !read.isPending) && <Attendance courses={taken.map((read) => read.course)} today={today} days={together(taken)} onDeleted={() => {}} {...wanting} />}
    </div>
  );
}

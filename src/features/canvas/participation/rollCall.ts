// Reads attendance from Roll Call, Canvas's attendance tool, which has no
// documented API: the server signs in as the Canvas page would (an LTI
// launch, then Roll Call's own Canvas login) and asks for a day's marks as
// Roll Call's page does. Reading only: the launch is the one POST, and no
// function here can change a mark (that is rollCallMarking, kept apart). Every address is checked before anything
// is sent to it; errors name a host and path, never a query (the launch
// address carries a session token) or a body (Roll Call's carry names).
import { request } from "node:https";
import { baseCanvasUrl } from "@/services/urlUtils";
import { AttendanceStatus, attendanceStatuses, Marks, rollCallOrigin } from "./attendance";

const canvasHost = new URL(baseCanvasUrl).host;
export { rollCallOrigin };
export const rollCallHost = new URL(rollCallOrigin).host;
const launchAction = `${rollCallOrigin}/launch`;

export type Asked = { method?: "GET" | "POST" | "PUT" | "DELETE"; headers?: Record<string, string>; body?: string };
/** One request, redirects not followed. */
export type Send = (url: string, asked: Asked) => Promise<Response>;

// Not fetch: through Node's fetch, Canvas's login step answered 403 (Dec
// 2026), and through this it lets the launch pass. Fetch adds headers of
// its own (sec-fetch-mode: cors among them), the likely reason. This sends
// what it is given and the app's name (with no User-Agent at all Canvas
// refuses the first request), nothing more.
export const plainly: Send = (url, { method = "GET", headers, body }) =>
  new Promise((resolve, reject) => {
    const failed = () => reject(new Error(`no answer from ${new URL(url).host}`));
    const sent = request(url, { method, headers: { "user-agent": "canvasManagement", ...headers } }, (answer) => {
      const chunks: Buffer[] = [];
      answer.on("error", failed);
      answer.on("data", (chunk: Buffer) => chunks.push(chunk));
      answer.on("end", () => {
        try {
          const answered = new Headers();
          for (const [name, value] of Object.entries(answer.headers)) for (const one of [value ?? []].flat()) answered.append(name, one);
          const status = answer.statusCode ?? 0;
          resolve(new Response([204, 304].includes(status) ? null : Buffer.concat(chunks), { status, headers: answered }));
        } catch {
          failed();
        }
      });
    });
    sent.on("error", failed);
    sent.setTimeout(30_000, () => sent.destroy(new Error("timeout")));
    sent.end(body);
  });

/** A signed-in Roll Call: its cookie, the section it opened on, and its page's token, which Roll Call asks for with any change (see rollCallMarking). */
export type RollCallSession = { sectionId: string; cookie: string; csrfToken?: string };

/** Where a sign-in stopped: the host and path, with no query and no long piece of the path (either could be a token). */
export const stopped = (url: URL, status?: number) =>
  new Error(`Roll Call sign-in stopped at ${url.host}${url.pathname.replace(/[^/]{24,}/g, "…")}${status ? ` (${status})` : ""}`);

/** Each site's cookies, given back to that site only. */
export function cookieJar() {
  const byHost = new Map<string, Map<string, string>>();
  return {
    keep(host: string, response: Response) {
      const cookies = byHost.get(host) ?? new Map<string, string>();
      byHost.set(host, cookies);
      for (const line of response.headers.getSetCookie()) {
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(line) ?? [];
        if (name) cookies.set(name.trim(), value);
      }
    },
    of: (host: string) => [...(byHost.get(host) ?? [])].map(([name, value]) => `${name}=${value}`).join("; "),
  };
}

/** Asks, then follows redirects by GET, among `hosts` only (Canvas and Roll Call, unless told fewer); returns where it came to rest. */
export async function follow(send: Send, jar: ReturnType<typeof cookieJar>, start: string, asked: Asked, hosts = [canvasHost, rollCallHost]) {
  let url = new URL(start);
  for (let hop = 0; hop < 12; hop++) {
    if (url.protocol !== "https:" || !hosts.includes(url.host)) throw stopped(url);
    const response = await send(url.href, { ...asked, headers: { ...asked.headers, cookie: jar.of(url.host) } });
    jar.keep(url.host, response);
    const location = response.headers.get("location");
    if (response.status < 300 || response.status >= 400 || !location) return { url, response };
    url = new URL(location, url);
    asked = {};
  }
  throw stopped(url);
}

// as Canvas's page escapes them
const unescaped: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
const attribute = (tag: string, name: string) =>
  new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1].replace(/&(amp|lt|gt|quot|#39);/g, (entity) => unescaped[entity]);

/** The launch form Canvas signed, when it is Roll Call's. */
function launchForm(html: string) {
  // the first form and its own fields: nothing else on the page is sent on
  const [whole, form] = /(<form[^>]*>)[\s\S]*?<\/form>/.exec(html) ?? [];
  if (!whole || !form || attribute(form, "action") !== launchAction) return undefined;
  const fields = new URLSearchParams();
  for (const [input] of whole.matchAll(/<input[^>]*>/g)) {
    const name = attribute(input, "name");
    if (name) fields.append(name, attribute(input, "value") ?? "");
  }
  return fields;
}

/** Signs in to Roll Call from a Canvas sessionless-launch address of its assignment. */
export async function openRollCall(launchUrl: string, send: Send = plainly): Promise<RollCallSession> {
  const jar = cookieJar();
  const launch = await follow(send, jar, launchUrl, {});
  if (launch.url.host !== canvasHost || launch.response.status !== 200) throw stopped(launch.url, launch.response.status);
  const form = launchForm(await launch.response.text());
  if (!form) throw new Error("Canvas's launch page has no Roll Call form");
  let landed = await follow(send, jar, launchAction, {
    method: "POST",
    body: form.toString(),
    headers: { "content-type": "application/x-www-form-urlencoded" },
  });
  // a teacher who is also a student of the course is shown the student's page: the course's own address leads to its section
  const asStudent = landed.url.host === rollCallHost && landed.response.status === 200 && /^\/courses\/(\d+)\/students\/\d+$/.exec(landed.url.pathname);
  if (asStudent) landed = await follow(send, jar, `${rollCallOrigin}/courses/${asStudent[1]}`, {});
  const sectionId = landed.url.host === rollCallHost && landed.response.status === 200 && /^\/sections\/(\d+)$/.exec(landed.url.pathname)?.[1];
  if (!sectionId) throw stopped(landed.url, landed.response.status);
  const csrf = /<meta[^>]*name="csrf-token"[^>]*>/.exec(await landed.response.text())?.[0];
  return { sectionId, cookie: jar.of(rollCallHost), csrfToken: csrf && attribute(csrf, "content") };
}

export const isStatus = (value: unknown): value is AttendanceStatus => attendanceStatuses.includes(value as AttendanceStatus);

export const isDay = (day: string) => /^\d{4}-\d\d-\d\d$/.test(day);

/** Roll Call's rows; a page where rows were expected (its sign-in, say) is a session over, and none of its text goes into the error. */
const rowsOf = async (response: Response) => {
  const rows: unknown = await response.json().catch(() => undefined);
  if (!Array.isArray(rows)) throw new Error("Roll Call session ended (no rows)");
  return rows as Record<string, unknown>[];
};

/** A class day as Roll Call lists it, a row for each student in the session's section (names and all: not to leave the server). Throws when the session has ended. */
export async function readDay(session: RollCallSession, day: string, send: Send = plainly): Promise<Record<string, unknown>[]> {
  if (!isDay(day)) throw new Error("not a day");
  const url = `${rollCallOrigin}/statuses?section_id=${session.sectionId}&class_date=${day}`;
  const response = await send(url, { headers: { accept: "application/json", cookie: session.cookie } });
  if (response.status !== 200) throw new Error(`Roll Call session ended (${response.status})`);
  return rowsOf(response);
}

/** A class day's marks in the session's section, and the students listed with none. Throws when the session has ended. */
export async function readMarks(session: RollCallSession, day: string, send: Send = plainly): Promise<{ marks: Marks; unmarked: string[] }> {
  const marks: Marks = {};
  const unmarked: string[] = [];
  for (const row of await readDay(session, day, send)) {
    if (row.student_id == null) continue;
    if (isStatus(row.attendance)) marks[String(row.student_id)] = row.attendance;
    else if (row.attendance == null) unmarked.push(String(row.student_id));
  }
  return { marks, unmarked };
}

/** A student's class day as Roll Call lists its badges: a row for each badge there is, the ones given having an id. Throws when the session has ended. */
export async function readAwards(session: RollCallSession, canvasCourseId: number, studentId: string, day: string, send: Send = plainly): Promise<Record<string, unknown>[]> {
  if (!isDay(day) || !/^\d+$/.test(studentId) || !Number.isInteger(canvasCourseId)) throw new Error("not a student's day");
  const url = `${rollCallOrigin}/awards?course_id=${canvasCourseId}&student_id=${studentId}&class_date=${day}`;
  const response = await send(url, { headers: { accept: "application/json", cookie: session.cookie } });
  if (response.status !== 200) throw new Error(`Roll Call session ended (${response.status})`);
  return rowsOf(response);
}

export const badgeName = (award: Record<string, unknown>) => (award.badge as { name?: unknown } | null)?.name;

/** The badges given to a student on a class day, by name (the school's own tags, "ABSENT - PREARRANGED" among them). */
export async function readBadges(session: RollCallSession, canvasCourseId: number, studentId: string, day: string, send: Send = plainly): Promise<string[]> {
  const awards = await readAwards(session, canvasCourseId, studentId, day, send);
  return awards.flatMap((award) => {
    const name = badgeName(award);
    return award.id != null && typeof name === "string" ? [name] : [];
  });
}

import { describe, it, expect } from "vitest";
import { baseCanvasUrl } from "@/services/urlUtils";
import { openRollCall, readBadges, readMarks, Send, stopped } from "./rollCall";

// the hops of a launch, as Canvas and Roll Call answered them (invented ids)
// the Canvas the app is set to, whichever it is: the sign-in allows that host and Roll Call's, no other
const canvas = baseCanvasUrl;
const canvasHost = new URL(canvas).host;
const rollCall = "https://rollcall.instructure.com";
const launchUrl = `${canvas}/courses/7001/external_tools/sessionless_launch?verifier=v&session_token=t`;
const launchPage = (action: string) =>
  `<form action="${action}" method="post"><input type="hidden" value="Tom &amp; &quot;Jo&quot;" name="lis_person_name_full"><input name="oauth_nonce" value="n1"></form>`;
const redirect = (location: string, cookie?: string) => new Response(null, { status: 302, headers: cookie ? [["location", location], ["set-cookie", cookie]] : [["location", location]] });
const page = (body = "") => new Response(body, { status: 200 });

type Call = { url: string; method: string; cookie: string; body?: string };
function wire(answers: Record<string, () => Response>) {
  const calls: Call[] = [];
  const send: Send = async (url, asked) => {
    const method = asked.method ?? "GET";
    calls.push({ url, method, cookie: asked.headers?.cookie ?? "", body: asked.body });
    const answer = answers[`${method} ${url}`];
    if (!answer) throw new Error(`unexpected ${method} ${url}`);
    return answer();
  };
  return { calls, send };
}
const launch = (over: Record<string, () => Response> = {}) =>
  wire({
    [`GET ${launchUrl}`]: () => new Response(launchPage(`${rollCall}/launch`), { status: 200, headers: [["set-cookie", "canvas_session=c1; path=/; secure"]] }),
    [`POST ${rollCall}/launch`]: () => redirect(`${rollCall}/cookie_test`, "_instructure-rollcall_session=r1; path=/; HttpOnly"),
    [`GET ${rollCall}/cookie_test`]: () => redirect("/"),
    [`GET ${rollCall}/`]: () => redirect(`${canvas}/login/oauth2/auth?client_id=1`),
    [`GET ${canvas}/login/oauth2/auth?client_id=1`]: () => redirect(`${rollCall}/canvas_oauth?code=x`),
    [`GET ${rollCall}/canvas_oauth?code=x`]: () => redirect(`${rollCall}/sections/8001`, "_instructure-rollcall_session=r2; path=/"),
    [`GET ${rollCall}/sections/8001`]: () => page('<meta name="csrf-param" content="authenticity_token" /><meta name="csrf-token" content="tok&amp;1" />'),
    ...over,
  });

describe("openRollCall", () => {
  it("signs in through Canvas and keeps Roll Call's session only", async () => {
    const { calls, send } = launch();
    expect(await openRollCall(launchUrl, send)).toEqual({ sectionId: "8001", cookie: "_instructure-rollcall_session=r2", csrfToken: "tok&1" });
    // the form goes as Canvas signed it
    expect(calls[1].body).toBe("lis_person_name_full=Tom+%26+%22Jo%22&oauth_nonce=n1");
    // one POST, the launch; everything else reads
    expect(calls.filter((c) => c.method !== "GET").map((c) => c.url)).toEqual([`${rollCall}/launch`]);
  });
  it("sends each site its own cookies and no other's", async () => {
    const { calls, send } = launch();
    await openRollCall(launchUrl, send);
    for (const call of calls) {
      if (call.url.startsWith(canvas)) expect(call.cookie).not.toContain("rollcall");
      else expect(call.cookie).not.toContain("canvas_session");
    }
    expect(calls.find((c) => c.url.includes("oauth2/auth"))?.cookie).toBe("canvas_session=c1");
  });
  it("posts the form nowhere but to Roll Call", async () => {
    const { calls, send } = launch({ [`GET ${launchUrl}`]: () => page(launchPage("https://elsewhere.example/launch")) });
    await expect(openRollCall(launchUrl, send)).rejects.toThrow("no Roll Call form");
    expect(calls).toHaveLength(1);
  });
  it("stops at a redirect to any other site, without asking it anything", async () => {
    const { calls, send } = launch({ [`GET ${canvas}/login/oauth2/auth?client_id=1`]: () => redirect("https://sso.example.edu/realms/x?secret=1") });
    await expect(openRollCall(launchUrl, send)).rejects.toThrow("stopped at sso.example.edu/realms/x");
    expect(calls.some((c) => c.url.includes("sso.example.edu"))).toBe(false);
  });
  it("stops at a page Canvas shows instead of passing through (its authorize page), and accepts nothing", async () => {
    const { calls, send } = launch({ [`GET ${canvas}/login/oauth2/auth?client_id=1`]: () => page("<form action='/login/oauth2/accept' method='post'>") });
    await expect(openRollCall(launchUrl, send)).rejects.toThrow(`stopped at ${canvasHost}/login/oauth2/auth (200)`);
    expect(calls.at(-1)?.url).toContain("oauth2/auth");
  });
  it("starts nowhere but at Canvas, and its errors keep the address's secrets out", async () => {
    const { calls, send } = wire({});
    const error = await openRollCall("https://elsewhere.example/launch?session_token=t", send).catch((e: Error) => e);
    expect((error as Error).message).toBe("Roll Call sign-in stopped at elsewhere.example/launch");
    expect(calls).toHaveLength(0);
  });
});

describe("readMarks", () => {
  const session = { sectionId: "8001", cookie: "_instructure-rollcall_session=r2" };
  const url = `${rollCall}/statuses?section_id=8001&class_date=2026-09-02`;
  it("reads a day's marks by student id, and nothing else of the student", async () => {
    const rows = [
      { id: 1, attendance: "present", student_id: "100201", student: { name: "Priya Anand" }, teacher_id: "5" },
      { id: 2, attendance: "late", student_id: "100202", student: { name: "Owen Brennan" } },
      { id: null, attendance: null, student_id: "100203", student: { name: "Unmarked" } },
      { id: 3, attendance: "something new", student_id: "100204" },
    ];
    const { calls, send } = wire({ [`GET ${url}`]: () => Response.json(rows) });
    // a mark this app does not know is neither a mark nor "not marked"
    expect(await readMarks(session, "2026-09-02", send)).toEqual({ marks: { "100201": "present", "100202": "late" }, unmarked: ["100203"] });
    expect(calls).toEqual([{ url, method: "GET", cookie: session.cookie, body: undefined }]);
  });
  it("says the session is over, with none of the page's text, when a page comes back where the marks were expected", async () => {
    const { send } = wire({ [`GET ${url}`]: () => new Response("<!DOCTYPE html><title>Sign in, Priya</title>", { status: 200 }) });
    await expect(readMarks(session, "2026-09-02", send)).rejects.toThrow(/^Roll Call session ended \(no rows\)$/);
  });
  it("says the session is over when Roll Call answers with anything but the marks", async () => {
    const { send } = wire({ [`GET ${url}`]: () => redirect(`${canvas}/login`) });
    await expect(readMarks(session, "2026-09-02", send)).rejects.toThrow("Roll Call session ended (302)");
  });
  it("asks only for a day", async () => {
    const { calls, send } = wire({});
    await expect(readMarks(session, "2026-09-02&x=1", send)).rejects.toThrow("not a day");
    expect(calls).toHaveLength(0);
  });
});

describe("readBadges", () => {
  const session = { sectionId: "8001", cookie: "_instructure-rollcall_session=r2" };
  const url = `${rollCall}/awards?course_id=7001&student_id=100202&class_date=2026-09-02`;
  it("names the badges given that day, not the ones only on offer", async () => {
    const rows = [
      { id: 55, student_id: "100202", teacher_id: "5", badge: { name: "ABSENT - PREARRANGED" } },
      { id: null, student_id: "100202", badge: { name: "PARTICIPATION" } },
    ];
    const { calls, send } = wire({ [`GET ${url}`]: () => Response.json(rows) });
    expect(await readBadges(session, 7001, "100202", "2026-09-02", send)).toEqual(["ABSENT - PREARRANGED"]);
    expect(calls).toEqual([{ url, method: "GET", cookie: session.cookie, body: undefined }]);
  });
  it("asks only for a student's day", async () => {
    const { calls, send } = wire({});
    await expect(readBadges(session, 7001, "100202&x=1", "2026-09-02", send)).rejects.toThrow("not a student's day");
    expect(calls).toHaveLength(0);
  });
});

describe("what a sign-in sends on, and what it says when it stops", () => {
  it("posts the launch form's own fields, and nothing else on Canvas's page", async () => {
    const { calls, send } = launch({
      [`GET ${launchUrl}`]: () => page(`<input name="outside_before" value="x">${launchPage(`${rollCall}/launch`)}<input name="authenticity_token" value="canvas-secret">`),
    });
    await openRollCall(launchUrl, send).catch(() => undefined);
    const posted = calls.find((call) => call.method === "POST")?.body ?? "";
    expect(posted).toContain("oauth_nonce=n1");
    expect(posted).not.toMatch(/outside_before|authenticity_token|canvas-secret/);
  });
  it("names the host and path where it stopped, without the query or a long piece of the path", () => {
    const at = new URL(`${canvas}/login/session_token/0123456789abcdef0123456789abcdef/next?verifier=secret`);
    expect(stopped(at, 403).message).toBe(`Roll Call sign-in stopped at ${canvasHost}/login/session_token/…/next (403)`);
  });
});

describe("the sign-in's limits, each held by a test (found unheld by mutation testing)", () => {
  it("stops at a redirect to plain http, even on Roll Call's own name", async () => {
    const { calls, send } = launch({ [`GET ${rollCall}/cookie_test`]: () => redirect("http://rollcall.instructure.com/") });
    await expect(openRollCall(launchUrl, send)).rejects.toThrow("stopped at rollcall.instructure.com/");
    expect(calls.some((c) => c.url.startsWith("http:"))).toBe(false);
  });
  it("gives up after twelve hops of a redirect that never ends", async () => {
    const { calls, send } = launch({ [`GET ${rollCall}/cookie_test`]: () => redirect("/cookie_test") });
    await expect(openRollCall(launchUrl, send)).rejects.toThrow("stopped at rollcall.instructure.com/cookie_test");
    // the launch page, then twelve hops from the form's POST on
    expect(calls).toHaveLength(13);
  });
  it("follows only a redirect: an address named on any other answer is not gone to", async () => {
    const elsewhere = `${rollCall}/sections/9999`;
    for (const status of [200, 404]) {
      const { calls, send } = launch({ [`GET ${rollCall}/cookie_test`]: () => new Response("", { status, headers: [["location", elsewhere]] }) });
      await expect(openRollCall(launchUrl, send)).rejects.toThrow(`stopped at rollcall.instructure.com/cookie_test (${status})`);
      expect(calls.some((c) => c.url === elsewhere)).toBe(false);
    }
  });
  it("takes the launch form only from Canvas's own page, answered in full", async () => {
    const form = launchPage(`${rollCall}/launch`);
    const moved = launch({ [`GET ${launchUrl}`]: () => redirect(`${rollCall}/somewhere`), [`GET ${rollCall}/somewhere`]: () => page(form) });
    await expect(openRollCall(launchUrl, moved.send)).rejects.toThrow("stopped at rollcall.instructure.com/somewhere (200)");
    const failed = launch({ [`GET ${launchUrl}`]: () => new Response(form, { status: 500 }) });
    await expect(openRollCall(launchUrl, failed.send)).rejects.toThrow("(500)");
    expect([...moved.calls, ...failed.calls].some((c) => c.method === "POST")).toBe(false);
  });
  it("goes on from the student's page, shown to a teacher who is also a student of the course, to the course's section; from no other page", async () => {
    const asStudent = launch({
      [`GET ${rollCall}/canvas_oauth?code=x`]: () => redirect(`${rollCall}/courses/7001/students/100201`),
      [`GET ${rollCall}/courses/7001/students/100201`]: () => page('<meta name="csrf-token" content="student" />'),
      [`GET ${rollCall}/courses/7001`]: () => redirect(`${rollCall}/sections/8001`),
    });
    expect(await openRollCall(launchUrl, asStudent.send)).toMatchObject({ sectionId: "8001", csrfToken: "tok&1" });
    const elsewhere = launch({ [`GET ${rollCall}/canvas_oauth?code=x`]: () => redirect(`${rollCall}/courses/7001/students/100201/edit`), [`GET ${rollCall}/courses/7001/students/100201/edit`]: () => page("") });
    await expect(openRollCall(launchUrl, elsewhere.send)).rejects.toThrow("stopped at");
  });
  it("is signed in only on Roll Call's section page, answered in full", async () => {
    const onCanvas = launch({ [`GET ${rollCall}/canvas_oauth?code=x`]: () => redirect(`${canvas}/sections/8001`), [`GET ${canvas}/sections/8001`]: () => page("") });
    await expect(openRollCall(launchUrl, onCanvas.send)).rejects.toThrow(`stopped at ${canvasHost}/sections/8001 (200)`);
    const refused = launch({ [`GET ${rollCall}/sections/8001`]: () => new Response("", { status: 403 }) });
    await expect(openRollCall(launchUrl, refused.send)).rejects.toThrow("stopped at rollcall.instructure.com/sections/8001 (403)");
    const deeper = launch({ [`GET ${rollCall}/canvas_oauth?code=x`]: () => redirect(`${rollCall}/x/sections/8001`), [`GET ${rollCall}/x/sections/8001`]: () => page("") });
    await expect(openRollCall(launchUrl, deeper.send)).rejects.toThrow("stopped at");
  });
  it("asks for nothing that only ends like a day, or for a student with no id", async () => {
    const session = { sectionId: "8001", cookie: "c" };
    const { calls, send } = wire({ [`GET ${rollCall}/statuses?section_id=8001&class_date=2026-09-02`]: () => Response.json([{ id: 1, attendance: "present", student_id: null }, { id: 2, attendance: null }]) });
    await expect(readMarks(session, "x=1&class_date=2026-09-02", send)).rejects.toThrow("not a day");
    expect(calls).toHaveLength(0);
    expect(await readMarks(session, "2026-09-02", send)).toEqual({ marks: {}, unmarked: [] });
  });
  it("says the session is over when the badges are refused", async () => {
    const { send } = wire({ [`GET ${rollCall}/awards?course_id=7001&student_id=100202&class_date=2026-09-02`]: () => new Response("", { status: 302 }) });
    await expect(readBadges({ sectionId: "8001", cookie: "c" }, 7001, "100202", "2026-09-02", send)).rejects.toThrow("Roll Call session ended (302)");
  });
});

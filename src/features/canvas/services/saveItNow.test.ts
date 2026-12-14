import { describe, it, expect, vi, afterEach } from "vitest";
import { baseCanvasUrl } from "@/services/urlUtils";
import { Asked, Send } from "../participation/rollCall";
import { saveItNow } from "./saveItNow";

// invented ids
const page = `${baseCanvasUrl}/courses/7001/quizzes/9001`;
const asksForSession = `GET ${baseCanvasUrl}/login/session_token?return_to=${encodeURIComponent(page)}`;
const sessionUrl = `${page}?session_token=s1`;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const redirect = (location: string, cookies: string[]) => new Response(null, { status: 302, headers: [["location", location], ...cookies.map((c): [string, string] => ["set-cookie", c])] });

type Call = Asked & { url: string };
function canvas(over: Record<string, () => Response> = {}) {
  const calls: Call[] = [];
  const answers: Record<string, () => Response> = {
    [asksForSession]: () => json({ session_url: sessionUrl }),
    [`GET ${sessionUrl}`]: () => redirect(page, ["canvas_session=c1; path=/; secure; HttpOnly", "_csrf_token=a%2Fb%3D%3D; path=/; secure"]),
    [`GET ${page}`]: () => new Response("<html>the quiz's page</html>", { status: 200 }),
    [`POST ${page}`]: () => json({ quiz: { id: 9001, quiz_data: [{ answers: "secret" }] } }),
    ...over,
  };
  const send: Send = async (url, asked) => {
    calls.push({ url, ...asked });
    const answer = answers[`${asked.method ?? "GET"} ${url}`];
    if (!answer) throw new Error(`unexpected ${asked.method ?? "GET"} ${url}`);
    return answer();
  };
  return { calls, save: (course = 7001, quiz = 9001) => saveItNow(course, quiz, { send, token: "tok" }) };
}

afterEach(() => vi.unstubAllEnvs());

describe("saveItNow", () => {
  it("signs in with the token and sends the button's form, the quiz's id alone", async () => {
    const { calls, save } = canvas();
    expect(await save()).toEqual({ saved: true });
    const sent = calls.at(-1)!;
    expect(sent).toMatchObject({ url: page, method: "POST", body: "_method=put&quizzes%5B%5D=9001" });
    expect(sent.headers).toMatchObject({ cookie: "canvas_session=c1; _csrf_token=a%2Fb%3D%3D", "x-csrf-token": "a/b==" });
  });

  it("gives the token to the request for a session and to no other", async () => {
    const { calls, save } = canvas();
    await save();
    expect(calls.map((c) => c.headers?.authorization)).toEqual(["Bearer tok", undefined, undefined, undefined]);
  });

  it("does not follow a sign-in that leaves Canvas, and sends no form", async () => {
    for (const elsewhere of ["https://sso.example.edu/login?session_token=s1", page.replace("https:", "http:")]) {
      const { calls, save } = canvas({ [asksForSession]: () => json({ session_url: elsewhere }) });
      expect(await save()).toEqual({ saved: false, stopped: "Canvas did not answer, or sent the app to another site to sign in" });
      expect(calls).toHaveLength(1);
    }
    const { calls, save } = canvas({ [`GET ${sessionUrl}`]: () => redirect("https://sso.example.edu/realms/x", ["canvas_session=c1"]) });
    expect((await save()).saved).toBe(false);
    expect(calls.map((c) => c.method ?? "GET")).toEqual(["GET", "GET"]);
  });

  it("says where it stopped when Canvas refuses the session, does not show the quiz's page, or does not take the form", async () => {
    const stopped = async (over: Record<string, () => Response>) => {
      const outcome = await canvas(over).save();
      return outcome.saved ? "saved" : outcome.stopped;
    };
    expect(await stopped({ [asksForSession]: () => json({ status: "unauthorized" }, 401) })).toBe("Canvas would not sign the app in (status 401)");
    expect(await stopped({ [asksForSession]: () => new Response("<html>", { status: 200 }) })).toBe("Canvas would not sign the app in (status 200)");
    expect(await stopped({ [`GET ${page}`]: () => new Response("", { status: 404 }) })).toBe("Canvas would not open the quiz's page (status 404)");
    expect(await stopped({ [`GET ${sessionUrl}`]: () => redirect(page, ["canvas_session=c1"]) })).toBe("Canvas would not open the quiz's page (status 200)");
    expect(await stopped({ [`POST ${page}`]: () => new Response("<html>log in</html>", { status: 200 }) })).toBe("Canvas did not accept the save (status 200)");
    expect(await stopped({ [`POST ${page}`]: () => redirect(`${baseCanvasUrl}/login`, []) })).toBe("Canvas did not accept the save (status 302)");
    expect(await stopped({ [`POST ${page}`]: () => json({ quiz: { id: 9002 } }) })).toBe("Canvas did not accept the save (status 200)");
    expect(await stopped({ [`POST ${page}`]: () => json({ errors: "no" }, 422) })).toBe("Canvas did not accept the save (status 422)");
  });

  it("gives up, as not saved, when Canvas takes too long", async () => {
    const never: Send = () => new Promise(() => {});
    expect(await saveItNow(7001, 9001, { send: never, token: "tok", wait: 5 })).toEqual({ saved: false, stopped: "Canvas took too long to answer, and may still save it" });
  });

  it("sends nothing for ids that are not whole numbers, with no token, or under the walkthrough's fake Canvas", async () => {
    const odd = canvas();
    expect(await odd.save(7001.5)).toEqual({ saved: false, stopped: "that is not a quiz's id" });
    expect((await odd.save(7001, Number("9001/../1"))).saved).toBe(false);
    expect(odd.calls).toEqual([]);

    const calls: string[] = [];
    const send: Send = async (url) => (calls.push(url), json({}));
    expect(await saveItNow(7001, 9001, { send, token: "" })).toEqual({ saved: false, stopped: "the app has no Canvas token" });
    vi.stubEnv("CANVAS_FAKE_URL", "http://fake-canvas:4000");
    expect(await saveItNow(7001, 9001, { send, token: "tok" })).toEqual({ saved: false, stopped: "this is a practice run against a fake Canvas" });
    expect(calls).toEqual([]);
  });

  it("logs and answers where it stopped and none of the session, the token or Canvas's answer", async () => {
    const said = vi.spyOn(console, "log").mockImplementation(() => {});
    const answers = [
      await canvas({ [`POST ${page}`]: () => json({ quiz: { id: 9002, quiz_data: "secret" } }) }).save(),
      await canvas({ [`GET ${sessionUrl}`]: () => redirect("https://sso.example.edu/realms/x?session_token=s1", []) }).save(),
    ];
    const log = said.mock.calls.flat().join("\n") + JSON.stringify(answers);
    said.mockRestore();
    expect(log).toContain("quiz 9001");
    expect(log).not.toMatch(/s1|tok|c1|secret|a%2Fb/);
  });
});

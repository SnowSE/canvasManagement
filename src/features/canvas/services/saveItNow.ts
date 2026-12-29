// Presses "Save It Now" on a published quiz's page in Canvas as the token's
// user: signs in to Canvas's website, sends that one form, drops the session.
// Never sign out afterwards: that ends the user's browser sessions too.
import { baseCanvasUrl } from "@/services/urlUtils";
import { cookieJar, follow, plainly, Send } from "../participation/rollCall";

const canvasHost = new URL(baseCanvasUrl).host;
const overallTimeoutMs = 20_000;

/** `stopped` is shown to the user: fixed words and a status, never anything Canvas sent. */
export type Saved = { saved: true } | { saved: false; stopped: string };
const stoppedAt = (stopped: string, status?: number): Saved => ({ saved: false, stopped: status ? `${stopped} (status ${status})` : stopped });

/** Never throws. */
export async function saveItNow(
  canvasCourseId: number,
  canvasQuizId: number,
  { send = plainly, token = process.env.CANVAS_TOKEN, wait = overallTimeoutMs }: { send?: Send; token?: string; wait?: number } = {},
): Promise<Saved> {
  if (process.env.CANVAS_FAKE_URL) return stoppedAt("this is a practice run against a fake Canvas");
  if (!token) return stoppedAt("the app has no Canvas token");
  if (!Number.isInteger(canvasCourseId) || !Number.isInteger(canvasQuizId)) return stoppedAt("that is not a quiz's id");
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Saved>((resolve) => (timer = setTimeout(() => resolve(stoppedAt("Canvas took too long to answer, and may still save it")), wait)));
  // the error is dropped: an address in it could carry the session
  const pressed = press(canvasCourseId, canvasQuizId, send, token).catch(() => stoppedAt("Canvas did not answer, or sent the app to another site to sign in"));
  const outcome = await Promise.race([pressed, late]).finally(() => clearTimeout(timer));
  if (!outcome.saved) console.log(`Save It Now for quiz ${canvasQuizId}: ${outcome.stopped}`);
  return outcome;
}

async function press(canvasCourseId: number, canvasQuizId: number, send: Send, token: string): Promise<Saved> {
  const page = `${baseCanvasUrl}/courses/${canvasCourseId}/quizzes/${canvasQuizId}`;
  const asked = await send(`${baseCanvasUrl}/login/session_token?return_to=${encodeURIComponent(page)}`, {
    headers: { authorization: `Bearer ${token}`, accept: "application/json" },
  });
  const { session_url: sessionUrl } = (await asked.json().catch(() => ({}))) as { session_url?: unknown };
  if (asked.status !== 200 || typeof sessionUrl !== "string") return stoppedAt("Canvas would not sign the app in", asked.status);

  const jar = cookieJar();
  const landed = await follow(send, jar, sessionUrl, {}, [canvasHost]);
  const cookie = jar.of(canvasHost);
  const csrf = /(?:^|; )_csrf_token=([^;]*)/.exec(cookie)?.[1];
  if (landed.response.status !== 200 || !csrf) return stoppedAt("Canvas would not open the quiz's page", landed.response.status);

  const saved = await send(page, {
    method: "POST",
    headers: { cookie, "x-csrf-token": decodeURIComponent(csrf), accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ _method: "put", "quizzes[]": String(canvasQuizId) }).toString(),
  });
  const answer = (await saved.json().catch(() => ({}))) as { quiz?: { id?: unknown } };
  return saved.status === 200 && answer.quiz?.id === canvasQuizId ? { saved: true } : stoppedAt("Canvas did not accept the save", saved.status);
}

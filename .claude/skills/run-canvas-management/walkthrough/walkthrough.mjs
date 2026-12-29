// A new user's pass over the app, against the walkthrough course and a fake
// Canvas holding its course in memory (fakeCanvas.mjs): every item starts
// not in Canvas, and is added and published there along the way.
// Each check prints PASS or FAIL; timings print as BENCH lines. Run by
// run.sh beside it, inside the playwright container.
import { chromium } from "playwright";
import fs from "fs/promises";

// where the app and the fake Canvas are: run.sh says, having picked free ports
const { BASE: base, FAKE: fake } = process.env;
if (!base || !fake) throw new Error("BASE and FAKE (the app's and the fake Canvas's addresses) are set by run.sh");
const canvas = async (what) => (await fetch(`${fake}/${what}`)).json();
// The Canvas requests since the last call, once they have stopped coming (none for half a second):
// on a real course each is a round trip. Also how the walkthrough waits for the app to settle.
const canvasRequests = async () => {
  const t = Date.now();
  let total = 0;
  for (let quiet = 0; quiet < 2; ) {
    await new Promise((done) => setTimeout(done, 250));
    const came = (await canvas("__requests")).length;
    total += came;
    quiet = came ? 0 : quiet + 1;
  }
  if (process.env.SLOW && Date.now() - t > 1500) console.log(`SLOW canvas settle: ${Date.now() - t} ms, ${total} requests`);
  return total;
};
// the menu a right-click opened, once it shows
const menuItems = (page) => page.evaluate(() => [...document.querySelectorAll("div.fixed.inset-0 button, div.fixed.inset-0 a")].map((b) => b.innerText.trim()));
// the module list with every module open, once the items show
const expandModules = async (page) => {
  // the server's page shows the module list before it answers clicks: wait until it has started up
  await page.waitForFunction(() => document.documentElement.dataset.panesReady === "true", null, { timeout: 30000 }).catch(() => {});
  await waitFor(page, async () => (await page.getByText("Expand all").count()) > 0);
  await page.getByText("Expand all").first().click().catch(() => {});
  await waitFor(page, async () => (await page.locator(".draggingModule a[role='button']").count()) >= 4);
};
const course = process.env.COURSE_DIR ?? "/course/Walkthrough"; // the served copy, to read what the app wrote
const results = [];
// how long each part took, printed as TIME lines: where the walkthrough's own time goes
const started = Date.now();
let lap = started;
const time = (part) => { console.log(`TIME ${part} ${((Date.now() - lap) / 1000).toFixed(1)} s`); lap = Date.now(); };
const bench = {};
const check = (name, ok, detail = "") => results.push({ name, ok: !!ok, detail });

const browser = await chromium.launch();
const errors = [];
const newPage = async (width = 1500) => {
  const ctx = await browser.newContext({ viewport: { width, height: 1000 }, timezoneId: "America/Denver" });
  const page = await ctx.newPage();
  // a stale render on the first load is expected noise (see the run skill)
  page.on("pageerror", (e) => !/Hydration failed/.test(String(e)) && errors.push(String(e).slice(0, 200)));
  return { ctx, page };
};
const waitFor = async (page, test, timeout = 15000) => {
  const start = Date.now();
  const where = new Error().stack.split("\n")[2]?.match(/:(\d+):\d+\)?$/)?.[1];
  while (Date.now() - start < timeout) {
    if (await test().catch(() => false)) {
      if (process.env.SLOW && Date.now() - start > 1500) console.log(`SLOW wait at line ${where}: ${Date.now() - start} ms`);
      return Date.now() - start;
    }
    await page.waitForTimeout(100);
  }
  if (process.env.SLOW) console.log(`SLOW wait at line ${where}: timed out after ${timeout} ms`);
  return undefined;
};
const M = "02%20-%20Basics";
const items = [
  { kind: "assignment", name: "Lab 1", icon: "Assignment", text: "DueAt", menu: ["Add to Canvas", "Duplicate", "Rename"] },
  { kind: "quiz", name: "Quiz 1", icon: "Quiz", text: "ShuffleAnswers", menu: ["Add to Canvas", "Duplicate", "Rename"] },
  { kind: "page", name: "Day 2", icon: "Page", text: "DateForOrdering", menu: ["Add to Canvas", "Duplicate", "Rename"] },
  { kind: "file", name: "demo.html", icon: "File", text: "<!doctype", menu: ["Add to Canvas", "Make a page for it"] },
];
const shape = { kind: "file", name: "shape.svg" };

{
  const { ctx, page } = await newPage();
  const t0 = Date.now();
  await canvasRequests();
  await page.goto(`${base}/course/Walkthrough`, { waitUntil: "load" });
  const ready = await waitFor(page, async () => (await page.locator(".draggingModule").count()) > 0 || (await page.getByText("Expand all").count()) > 0);
  bench.course_ready_ms = ready === undefined ? undefined : Date.now() - t0;
  // what the page asks Canvas for, until it has settled
  bench.course_page_canvas_requests = await canvasRequests();
  check("the course page opens", ready !== undefined);
  const show = page.locator('[aria-label="Show Modules"]').last();
  if (await show.count()) await show.click();
  await expandModules(page);
  for (const it of items) {
    const row = page.locator(".draggingModule a[role='button']", { hasText: it.name }).first();
    const icon = await row.locator("svg[aria-label]").first().getAttribute("aria-label").catch(() => "none");
    check(`the module list shows ${it.name} as ${it.icon.toLowerCase()}`, icon === it.icon, icon);
    await row.click({ button: "right" }).catch(() => {});
    await waitFor(page, async () => (await menuItems(page)).length > 0, 3000);
    const menu = await menuItems(page);
    const missing = it.menu.filter((m) => !menu.some((t) => t.startsWith(m)));
    check(`${it.name}'s right-click menu has ${it.menu.join(", ")}`, missing.length === 0, missing.length ? `missing ${missing.join(", ")}; has ${menu.join(", ")}` : "");
    await page.keyboard.press("Escape");
    await page.mouse.click(1450, 40);
    await waitFor(page, async () => (await menuItems(page)).length === 0, 3000);
  }
  await ctx.close();
}

time("module list and menus");
{
  const { ctx, page } = await newPage();
  const opened = [];
  const openRequests = [];
  for (const it of items) {
    await canvasRequests();
    const t0 = Date.now();
    await page.goto(`${base}/course/Walkthrough/modules/${M}/${it.kind}/${encodeURIComponent(it.name)}?panes=e,v`, { waitUntil: "load" });
    const took = await waitFor(page, async () => (await page.locator(".view-lines").first().innerText()).includes(it.text));
    if (took !== undefined) opened.push(Date.now() - t0);
    openRequests.push(await canvasRequests());
    const body = await page.locator("body").innerText();
    check(`${it.name} opens in the editor`, took !== undefined);
    check(`${it.name}'s footer offers Add to Canvas`, /Add to Canvas/.test(body));
  }
  bench.item_open_ms = opened.length ? Math.round(opened.reduce((a, b) => a + b) / opened.length) : undefined;
  bench.item_open_canvas_requests = Math.round(openRequests.reduce((a, b) => a + b, 0) / openRequests.length);

  // a file's preview runs its script, which imports a file of another module, styled by its sibling
  await page.goto(`${base}/course/Walkthrough/modules/${M}/file/demo.html?panes=e,v`, { waitUntil: "load" });
  const frame = page.frameLocator('iframe[title="Preview of demo.html"]');
  const ran = await waitFor(page, async () => (await frame.locator("#out").innerText()) === "module says 42");
  check("a file's preview runs its script, which uses another module's file", ran !== undefined);
  const color = await frame.locator("h1").evaluate((h) => getComputedStyle(h).color).catch(() => "");
  check("a file's preview uses the stylesheet beside it", color === "rgb(0, 128, 128)", color);

  // a code block whose fence names a known language is coloured
  await page.goto(`${base}/course/Walkthrough/modules/${M}/page/Day%202?panes=e,v`, { waitUntil: "load" });
  const coloured = await waitFor(page, async () => (await page.locator(".markdownPreview pre span[style*='color']").count()) > 0);
  check("a code block in a known language is coloured in the preview", coloured !== undefined);

  // typing is saved to the file
  await page.goto(`${base}/course/Walkthrough/modules/${M}/page/Day%202?panes=e,v`, { waitUntil: "load" });
  await waitFor(page, async () => (await page.locator(".view-lines").first().innerText()).includes("DateForOrdering"));
  await page.locator(".monaco-editor textarea, .monaco-editor .native-edit-context").first().focus();
  await page.keyboard.press("Control+End");
  const t0 = Date.now();
  await page.keyboard.type(" walkthrough");
  const saved = await waitFor(page, async () => (await fs.readFile(`${course}/02 - Basics/pages/Day 2.md`, "utf-8")).includes("walkthrough"));
  bench.save_after_typing_ms = saved === undefined ? undefined : Date.now() - t0;
  check("what is typed is saved to the file", saved !== undefined);
  await ctx.close();
}

time("items open, preview, save");
{
  // Make a page for it: a page in the file's module that links to the file
  const { ctx, page } = await newPage();
  await page.goto(`${base}/course/Walkthrough?panes=m`, { waitUntil: "load" });
  await expandModules(page);
  await page.locator(".draggingModule a[role='button']", { hasText: "shape.svg" }).first().click({ button: "right" }).catch(() => {});
  await page.getByText("Make a page for it").click().catch(() => {});
  const made = await waitFor(page, async () => (await fs.readFile(`${course}/02 - Basics/pages/shape.md`, "utf-8")).includes("](../files/shape.svg)"));
  check("Make a page for it writes a page that links to the file", made !== undefined);
  const openedPage = await waitFor(page, async () => decodeURIComponent(page.url()).includes("/page/shape"));
  check("…and opens it", openedPage !== undefined, decodeURIComponent(page.url()));
  await ctx.close();
}

time("make a page for it");
{
  // Into Canvas: each kind added and published from its footer, then in sync.
  // The files first: the page links to one and shows the other, and a page using a file Canvas lacks is refused.
  const { ctx, page } = await newPage();
  const toasts = [];
  const footer = async () => {
    const lines = (await page.locator("body").innerText()).split("\n").filter((l) => /Canvas|Publish|sync|differ/i.test(l)).slice(-6).join(" | ");
    // what differs, as the Compare pane lists it, and what the app said in its toasts
    const compare = await page.evaluate(() => [...document.querySelectorAll("tr")].filter((tr) => tr.querySelector(".bg-rose-500")).map((tr) => tr.innerText.replace(/\s+/g, " ").slice(0, 160)));
    return [lines, ...compare, ...toasts.splice(0)].join(" || ");
  };
  page.on("console", (m) => /error|fail/i.test(m.text()) && toasts.push("console: " + m.text().slice(0, 200)));
  const clickFooter = async (label) => {
    const button = page.locator("button", { hasText: label }).last();
    if (!(await button.count())) return false;
    await button.click();
    return true;
  };
  const sendRequests = [];
  for (const it of [items[3], shape, items[0], items[1], items[2]]) {
    await page.goto(`${base}/course/Walkthrough/modules/${M}/${it.kind}/${encodeURIComponent(it.name)}?panes=e,d`, { waitUntil: "load" });
    await waitFor(page, async () => /Add to Canvas/.test(await page.locator("body").innerText()));
    await canvasRequests();
    await clickFooter("Add to Canvas");
    const said = await page.locator('[role="status"]').allInnerTexts().catch(() => []);
    toasts.push(...said.map((t) => "toast: " + t.slice(0, 200)));
    const added = await waitFor(page, async () => /Publish in Canvas/.test(await page.locator("body").innerText()), 20000);
    check(`${it.name} is added to Canvas from its footer`, added !== undefined, await footer());
    page.once("dialog", (d) => d.accept());
    await clickFooter("Publish in Canvas");
    const published = await waitFor(page, async () => /In sync · Published/.test(await page.locator("body").innerText()), 20000);
    check(`${it.name} is published, and its footer then reads in sync and published`, published !== undefined, await footer());
    sendRequests.push(await canvasRequests());
  }
  bench.add_and_publish_canvas_requests = Math.round(sendRequests.reduce((a, b) => a + b, 0) / sendRequests.length);
  const held = await canvas("__state");
  check("Canvas has the assignment, the quiz with its 2 questions, the page and the file, each published", held.assignments.some((a) => a.name === "Lab 1" && a.published) && held.quizzes.some((q) => q.title === "Quiz 1" && q.published && (held.questions[q.id] ?? []).length === 2) && held.pages.some((p) => p.title === "Day 2" && p.published) && held.files.some((f) => f.display_name === "demo.html" && !f.locked), JSON.stringify({ assignments: held.assignments.map((a) => [a.name, a.published]), quizzes: held.quizzes.map((q) => [q.title, q.published, (held.questions[q.id] ?? []).length]), pages: held.pages.map((p) => [p.title, p.published]), files: held.files.map((f) => [f.display_name, f.locked]) }));
  const page2 = held.pages.find((p) => p.title === "Day 2");
  const fileId = held.files.find((f) => f.display_name === "demo.html")?.id;
  check("the page's link points at the file's copy in Canvas", page2?.body?.includes(`/files/${fileId}/download`), page2?.body?.slice(0, 200));

  // the module list says the same as each footer: in sync
  await page.goto(`${base}/course/Walkthrough?panes=m`, { waitUntil: "load" });
  await expandModules(page);
  await canvasRequests();
  // the filter lines above the module list: "+ 2 [icon] need sync", "0 unpublished"
  await page.getByRole("button", { name: /need sync/ }).waitFor();
  const bar = [];
  for (const name of ["need sync", "unpublished"]) {
    const line = (await page.getByRole("button", { name: new RegExp(name) }).innerText()).replace(/\s+/g, " ").trim();
    if (Number(line.match(/\d+/)?.[0] ?? 0) > 0) bar.push(line);
  }
  check("the module list then shows nothing needing sync or publishing for them", bar.length === 0, bar.join(", "));
  const unknownCalls = await canvas("__unknown");
  check("the app asked Canvas only for what the fake Canvas knows", unknownCalls.length === 0, [...new Set(unknownCalls)].slice(0, 6).join("; "));
  await ctx.close();
}

time("into Canvas");
{
  // Compare with Canvas, one question at a time: an edit in the file is sent alone with its →, and ← pulls Canvas's back
  const { ctx, page } = await newPage();
  const quizFile = `${course}/02 - Basics/quizzes/Quiz 1.md`;
  const original = await fs.readFile(quizFile, "utf-8");
  const canvasQuestion1 = async () => {
    const held = await canvas("__state");
    const quiz = held.quizzes.find((q) => q.title === "Quiz 1");
    return [...(held.questions[quiz.id] ?? [])].sort((a, b) => a.position - b.position)[0]?.question_text ?? "";
  };
  const differingRows = () => page.evaluate(() => [...document.querySelectorAll("tr")].filter((tr) => tr.querySelector(".bg-rose-500")).map((tr) => tr.innerText.replace(/\s+/g, " ").slice(0, 60)));
  // a row's slab moves it at a click, with nothing to confirm
  const move = (label) => page.getByRole("button", { name: label }).first().click();
  const openCompare = async () => {
    await page.goto(`${base}/course/Walkthrough/modules/${M}/quiz/Quiz%201?panes=d`, { waitUntil: "load" });
    // the heading is shown in capitals, and innerText reports it so
    await waitFor(page, async () => /settings and questions/i.test(await page.locator("body").innerText()));
  };

  await fs.writeFile(quizFile, original.replace("What is 2 + 4?", "What is 3 + 3?"));
  await openCompare();
  const differs = await waitFor(page, async () => (await differingRows()).some((r) => /Question 1/.test(r)));
  check("an edited question shows as differing in Compare with Canvas, with arrows beside its dot", differs !== undefined && (await page.getByRole("button", { name: "Send Question 1 · multiple choice to Canvas" }).count()) === 1, (await differingRows()).join(" | "));
  check("there is no Send all to Canvas: Update in Canvas, in the footer, does that", (await page.getByText("Send all to Canvas").count()) === 0);
  await move("Send Question 1 · multiple choice to Canvas").catch((e) => check("…the question's → sends it", false, e.message.slice(0, 120)));
  const sent = await waitFor(page, async () => (await canvasQuestion1()).includes("3 + 3"), 20000);
  check("→ sends that question alone to Canvas", sent !== undefined, await canvasQuestion1());
  // the fake has no Save it now, and the app sends nothing of it to a fake: the try and its refusal are what show
  const told = await waitFor(page, async () => /tried to save it for you but could not: this is a practice run/.test(await page.locator("body").innerText()), 10000);
  check("…and on a published quiz it tries to save it for students, and says so when it could not", told !== undefined);
  const insync = await waitFor(page, async () => !(await differingRows()).some((r) => /Question/.test(r)), 20000);
  check("…after which Compare with Canvas shows the questions in sync", insync !== undefined, (await differingRows()).join(" | "));
  check("a question in sync keeps its arrows, to send or take its exact text anyway", (await page.getByRole("button", { name: "Pull Question 1 · multiple choice from Canvas" }).count()) === 1 && (await page.getByRole("button", { name: "Send Question 1 · multiple choice to Canvas" }).count()) === 1);

  await fs.writeFile(quizFile, (await fs.readFile(quizFile, "utf-8")).replace("What is 3 + 3?", "What is 1 + 5?"));
  await openCompare();
  await waitFor(page, async () => (await differingRows()).some((r) => /Question 1/.test(r)));
  await move("Pull Question 1 · multiple choice from Canvas").catch((e) => check("…the question's ← pulls it", false, e.message.slice(0, 120)));
  const pulled = await waitFor(page, async () => (await fs.readFile(quizFile, "utf-8")).includes("What is 3 + 3?"), 20000);
  check("← pulls Canvas's version of that question into the file, the rest left as they were", pulled !== undefined && (await fs.readFile(quizFile, "utf-8")).includes("Describe one thing you learned this week."), (await fs.readFile(quizFile, "utf-8")).split("---")[1]?.slice(0, 120));

  // a pull with the editor open beside Compare, after an edit typed there: the pulled text stays
  await page.goto(`${base}/course/Walkthrough/modules/${M}/quiz/Quiz%201?panes=e,d`, { waitUntil: "load" });
  await waitFor(page, async () => (await page.locator(".view-lines").first().innerText()).includes("3 + 3"));
  await page.getByText("What is 3 + 3?").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" (typed)");
  await waitFor(page, async () => (await fs.readFile(quizFile, "utf-8")).includes("(typed)"));
  await waitFor(page, async () => (await differingRows()).some((r) => /Question 1/.test(r)));
  await move("Pull Question 1 · multiple choice from Canvas").catch((e) => check("…the question's ← pulls it with the editor open", false, e.message.slice(0, 120)));
  await waitFor(page, async () => !(await fs.readFile(quizFile, "utf-8")).includes("(typed)"));
  await page.waitForTimeout(2500); // past the editor's save delay: a write back would have landed by now
  check("a pull sticks with the editor open beside Compare, though the editor had typing", !(await fs.readFile(quizFile, "utf-8")).includes("(typed)"), (await fs.readFile(quizFile, "utf-8")).match(/What is [^\n]*/)?.[0]);
  await ctx.close();
}

{
  // Update in Canvas from the editor's footer: the module list shows the quiz in sync again, with Compare never opened
  const { ctx, page } = await newPage();
  const quizFile = `${course}/02 - Basics/quizzes/Quiz 1.md`;
  const needSync = async () => Number((await page.getByRole("button", { name: /need sync/ }).innerText()).match(/\d+/)?.[0] ?? 0);
  await page.goto(`${base}/course/Walkthrough/modules/${M}/quiz/Quiz%201?panes=m,e`, { waitUntil: "load" });
  await expandModules(page);
  await page.getByRole("button", { name: /need sync/ }).waitFor();
  await waitFor(page, async () => (await needSync()) === 0, 30000);
  await fs.writeFile(quizFile, (await fs.readFile(quizFile, "utf-8")).replace(/What is \d \+ \d\?/, "What is 1 + 5?"));
  const differs = await waitFor(page, async () => (await needSync()) === 1, 40000);
  check("a quiz edited in its file shows in the module list as needing sync", differs !== undefined, `need sync: ${await needSync()}`);
  page.once("dialog", (d) => d.accept());
  await page.locator("button", { hasText: "Update in Canvas" }).last().click();
  const updated = await waitFor(page, async () => (await canvas("__state")).questions[(await canvas("__state")).quizzes.find((q) => q.title === "Quiz 1").id].some((q) => q.question_text.includes("1 + 5")), 30000);
  const insync = await waitFor(page, async () => (await needSync()) === 0, 30000);
  check("after Update in Canvas the module list shows it in sync, without Compare with Canvas being opened", updated !== undefined && insync !== undefined, `Canvas updated after ${updated} ms; need sync: ${await needSync()}`);
  await ctx.close();
}

{
  // the quiz preview, taken as a student would: answers to click and type, kept over a reload, and the key out of sight
  const { ctx, page } = await newPage();
  const open = async () => {
    await page.goto(`${base}/course/Walkthrough/modules/${M}/quiz/Quiz%201?panes=v`, { waitUntil: "load" });
    await page.getByRole("button", { name: "Answer key" }).waitFor({ timeout: 20000 });
  };
  await open();
  await page.getByRole("button", { name: "Take it, checked" }).click();
  const answers = page.locator("button.text-start[aria-pressed]");
  check("Take it, checked shows a quiz's answers to click and a box for its essay, with nothing said until one is answered", (await answers.count()) === 2 && (await page.locator("textarea").count()) === 1 && (await page.getByText(/^(right|not right)$/).count()) === 0, `answers ${await answers.count()}, boxes ${await page.locator("textarea").count()}`);
  await answers.first().click();
  await page.locator("textarea").fill("typed for the walkthrough");
  const judged = await waitFor(page, async () => (await page.getByText(/^(right|not right)$/).count()) === 1, 5000);
  check("…a clicked answer is judged, an essay is not", judged !== undefined, await page.getByText(/right of \d+ answered/).innerText().catch(() => ""));
  await open();
  check("…and the mode and the answers are still there after a reload", (await page.locator("button.text-start[aria-pressed=true]").count()) === 1 && (await page.locator("textarea").inputValue().catch(() => "")) === "typed for the walkthrough");
  await page.getByRole("button", { name: "Reset answers" }).click();
  await page.getByRole("button", { name: "Take it", exact: true }).click();
  check("Reset answers clears them, and Take it says nothing of right or wrong", (await page.locator("button.text-start[aria-pressed=true]").count()) === 0 && (await page.getByText(/right of \d+ answered/).count()) === 0);
  await page.getByRole("button", { name: "Answer key" }).click();
  await ctx.close();
}

time("quiz questions one at a time");
{
  // a small window still fits the item's editor and preview beside the modules
  const { ctx, page } = await newPage(800);
  await page.goto(`${base}/course/Walkthrough/modules/${M}/page/Day%202?panes=m,e,v`, { waitUntil: "load" });
  const openPanes = () => page.evaluate(() => document.querySelectorAll("[aria-label^='Collapse ']").length);
  await waitFor(page, async () => (await openPanes()) >= 3, 8000);
  const open = await page.evaluate(() => [...new Set([...document.querySelectorAll("[aria-label^='Collapse ']")].map((b) => b.getAttribute("aria-label").replace("Collapse ", "")))]);
  check("an 800 px window fits Modules, Editor and Preview", ["Modules", "Editor", "Preview"].every((p) => open.includes(p)), open.join(", "));
  await ctx.close();
}

{
  // the server's page draws no slab for a pane that is off (Editor, Settings...), and an old address still opens its pane
  const noJs = await browser.newContext({ viewport: { width: 1500, height: 1000 }, javaScriptEnabled: false });
  const server = await noJs.newPage();
  await server.goto(`${base}/course/Walkthrough`, { waitUntil: "load" });
  const offShown = await server.evaluate(() => ["Editor", "Preview", "Settings", "Compare", "Import", "Errors", "Participation"].filter((l) => [...document.querySelectorAll("span,div")].some((e) => e.childElementCount === 0 && e.textContent.trim() === l)));
  check("the server's page shows no pane that is off", offShown.length === 0, offShown.join(", "));
  await noJs.close();
  const { ctx, page } = await newPage();
  await page.goto(`${base}/course/Walkthrough/modules/${M}/page/Day%202?panes=e`, { waitUntil: "load" });
  await page.locator(".view-lines").first().waitFor({ timeout: 30000 }).catch(() => {});
  await page.goto(`${base}/course/Walkthrough/settings`, { waitUntil: "load" });
  const settingsShown = await waitFor(page, async () => (await page.getByText("Default Assignment Due Time").count()) > 0);
  check("…/settings, from a row with only the editor, opens Settings", settingsShown !== undefined);
  // the fake Canvas has no Roll Call, and the real one must not be reached from here
  await page.goto(`${base}/course/Walkthrough?panes=m,p`, { waitUntil: "load" });
  const noRollCall = await waitFor(page, async () => (await page.getByText("This course has no Roll Call Attendance assignment in Canvas.").count()) > 0);
  check("the Participation pane says the course has no Roll Call, and asks Canvas nothing unknown", noRollCall !== undefined && (await canvas("__unknown")).length === 0, (await canvas("__unknown")).slice(0, 3).join("; "));
  await ctx.close();
}

{
  // the contents search runs when asked (typed in, toggled, ↻), not on every edit: an item edited out of matching stays until ↻
  const day2 = `${course}/02 - Basics/pages/Day 2.md`;
  const original = await fs.readFile(day2, "utf-8");
  await fs.writeFile(day2, original + "\nzebrafish\n");
  const { ctx, page } = await newPage();
  await page.goto(`${base}/course/Walkthrough?panes=m`, { waitUntil: "load" });
  await expandModules(page);
  const shown = async () => Number((await page.locator("body").innerText()).match(/(\d+)\s*shown/)?.[1]);
  await page.getByRole("searchbox", { name: "Search content" }).fill("zebrafish");
  const found = await waitFor(page, async () => (await shown()) === 1);
  check("the contents search finds a word in a page's text", found !== undefined, String(await shown()));
  // turned off, everything shows and the line still counts its one match; on again, back to it
  const toggle = page.getByRole("button", { name: /content$/ });
  const total = await page.evaluate(() => document.querySelectorAll(".draggingModule a[role='button']").length);
  await toggle.click();
  const lineCount = async () => Number((await toggle.innerText()).match(/\d+/)?.[0]);
  const allBack = await waitFor(page, async () => (await shown()) > 1);
  check("the contents line is named with its count, for screen readers", (await page.getByRole("button", { name: "1 content" }).count()) === 1);
  check("…turned off, more show and its line still counts 1", allBack !== undefined && (await lineCount()) === 1, `${await shown()} shown of ${total}, line ${await lineCount()}`);
  await toggle.click();
  await waitFor(page, async () => (await shown()) === 1);
  await fs.writeFile(day2, original);
  await page.waitForTimeout(2500);
  check("…an edit doesn't search again: the page stays in the results", (await shown()) === 1, String(await shown()));
  await page.getByRole("button", { name: "Search content again" }).click();
  const gone = await waitFor(page, async () => (await shown()) === 0);
  check("…and ↻ searches again: it's gone", gone !== undefined, String(await shown()));
  await ctx.close();
}

{
  // a module read again (a file changed) keeps the filters on and what is checked
  const lab = `${course}/02 - Basics/assignments/Lab 1.md`;
  const original = await fs.readFile(lab, "utf-8");
  const { ctx, page } = await newPage();
  await page.goto(`${base}/course/Walkthrough?panes=m`, { waitUntil: "load" });
  await expandModules(page);
  const assignments = page.getByRole("button", { name: /assignments$/ }).first();
  await assignments.click();
  const box = page.getByRole("checkbox", { name: "Select Lab 1" });
  await box.check();
  let reread = 0;
  page.on("request", (r) => { if (r.url().includes("getAllAssignments")) reread++; });
  const lab2 = `${course}/02 - Basics/assignments/Lab 2.md`;
  await fs.writeFile(lab, original + "\nChanged while checked.\n");
  await fs.writeFile(lab2, original);
  await waitFor(page, async () => reread > 0);
  const shownNow = async () => Number((await page.locator("body").innerText()).match(/(\d+)\s*shown/)?.[1]);
  await waitFor(page, async () => (await shownNow()) === 2);
  const kept = reread > 0 && (await shownNow()) === 2 && (await assignments.getAttribute("aria-pressed")) === "true" && (await box.isChecked());
  const others = await shownNow();
  check("a module read again keeps its filter on, shows the new assignment too, and keeps Lab 1 checked", kept, `assignments on: ${await assignments.getAttribute("aria-pressed")}, checked: ${await box.isChecked().catch(() => "gone")}, items shown: ${others}, module read again: ${reread}`);
  await fs.writeFile(lab, original);
  await fs.rm(lab2);
  await ctx.close();
}

{
  // Canvas read again (Reload Canvas Data) keeps a status filter's items: Day 2, moved to the other module, needs sync (its module
  // differs from Canvas's) and stays checked while Canvas's modules are re-read, when that difference isn't compared
  const from = `${course}/02 - Basics/pages/Day 2.md`, to = `${course}/01 - Intro/pages/Day 2.md`;
  await fs.mkdir(`${course}/01 - Intro/pages`, { recursive: true });
  await fs.rename(from, to);
  const { ctx, page } = await newPage();
  await page.goto(`${base}/course/Walkthrough?panes=m`, { waitUntil: "load" });
  await expandModules(page);
  const needSync = page.getByRole("button", { name: /need sync$/ }).first();
  await waitFor(page, async () => Number((await needSync.innerText()).match(/\d+/)?.[0]) > 0);
  await needSync.click();
  const box = page.getByRole("checkbox", { name: "Select Day 2" });
  const listed = await waitFor(page, async () => (await box.count()) > 0);
  if (listed !== undefined) await box.check();
  await page.getByRole("button", { name: "Reload Canvas Data" }).click();
  await page.waitForTimeout(6000);
  check("Reload Canvas Data keeps a need-sync item checked", listed !== undefined && (await box.isChecked().catch(() => false)), listed === undefined ? "Day 2 never listed as needing sync" : `checked: ${await box.isChecked().catch(() => "gone")}`);
  await ctx.close();
  await fs.rename(to, from);
}

{
  // last, as it changes the course: a module renamed or deleted leaves the counts with its part of the list
  const { ctx, page } = await newPage();
  await page.goto(`${base}/course/Walkthrough?panes=m`, { waitUntil: "load" });
  await expandModules(page);
  const shown = async () => Number((await page.locator("body").innerText()).match(/(\d+)\s*shown/)?.[1]);
  const before = await shown();
  await fs.rename(`${course}/01 - Intro`, `${course}/01 - Intro renamed`);
  await waitFor(page, async () => (await page.getByText("01 - Intro renamed").count()) > 0);
  await page.waitForTimeout(1000);
  check("a renamed module is counted once", (await shown()) === before, `${await shown()} shown, was ${before}`);
  await fs.rm(`${course}/01 - Intro renamed`, { recursive: true });
  const dropped = await waitFor(page, async () => (await shown()) < before);
  check("…and a deleted one leaves the counts", dropped !== undefined, `${await shown()} shown, was ${before}`);
  await ctx.close();
}

time("small window");

// the home page's Edit Mode: a second course in the same term, moved above the first
{
  const storage = `${course}/..`;
  const settingsFile = `${storage}/globalSettings.yml`;
  const original = await fs.readFile(settingsFile, "utf-8");
  await fs.mkdir(`${storage}/Second`, { recursive: true });
  await fs.writeFile(`${storage}/Second/settings.yml`,
    (await fs.readFile(`${course}/settings.yml`, "utf-8")).replace(/^name: .*$/m, "name: Second").replace(/^canvasId: .*$/m, "canvasId: 2"));
  await fs.writeFile(settingsFile, `${original.trimEnd()}\n  # the second section, kept for its quizzes\n  - path: ./Second\n    name: Second\n`);

  const { ctx, page } = await newPage();
  const order = () => page.evaluate(() => [...document.querySelectorAll("main a[href^='/course/']")].map((a) => a.innerText.trim()));
  await page.goto(`${base}/`, { waitUntil: "load" });
  await waitFor(page, async () => (await order()).length === 2);
  const handle = (name) => page.getByLabel(`Move ${name}: drag it, or press the up and down arrow keys`);
  check("home page: no drag handles until Edit Mode", (await handle("Walkthrough").count()) === 0);
  await page.getByText("Edit Mode").click();
  await waitFor(page, async () => (await handle("Walkthrough").count()) === 1);
  await page.dragAndDrop("[data-course='Walkthrough']", "[data-course='Second']");
  const saved = await waitFor(page, async () => /name: Second[\s\S]*name: Walkthrough/.test(await fs.readFile(settingsFile, "utf-8")));
  check("Edit Mode: dragging a course below another saves the new order in globalSettings.yml", saved !== undefined);
  check("…keeping the comment written above the moved course with it", /# the second section, kept for its quizzes\n\s*- path: \.\/Second\n\s*name: Second\n\s*- path: \.\/Walkthrough/.test(await fs.readFile(settingsFile, "utf-8")), await fs.readFile(settingsFile, "utf-8"));
  await page.reload({ waitUntil: "load" });
  await waitFor(page, async () => (await order()).length === 2);
  check("…and the home page shows it after a reload", (await order()).join() === "Second,Walkthrough", (await order()).join());
  await page.getByText("Edit Mode").click();
  await waitFor(page, async () => (await handle("Walkthrough").count()) === 1);
  await handle("Walkthrough").focus();
  await page.keyboard.press("ArrowUp");
  const keyed = await waitFor(page, async () => /name: Walkthrough[\s\S]*name: Second/.test(await fs.readFile(settingsFile, "utf-8")));
  check("Edit Mode: the up arrow key on a course's handle moves it up", keyed !== undefined, (await order()).join());
  await ctx.close();
  await fs.writeFile(settingsFile, original);
  await fs.rm(`${storage}/Second`, { recursive: true });
}

time("home page edit mode");
check("no errors on the page", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.detail && !r.ok ? `  (${r.detail})` : ""}`);
for (const [k, v] of Object.entries(bench)) console.log(`BENCH ${k} ${v ?? "n/a"}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);

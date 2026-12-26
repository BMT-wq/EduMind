import { expect, request, test, type Response } from "@playwright/test";

const TZ_OFFSET_MS = 7 * 3600 * 1000;
const API_ORIGIN = "http://127.0.0.1:3100";

type CollectedResponse = {
  method: string;
  pathname: string;
  search: string;
  status: number;
  step: string;
  testName: string;
};

function createResponseCollector(options: {
  apiOrigin: string;
  testName: string;
  getStep: () => string;
}) {
  const { apiOrigin, testName, getStep } = options;
  const responses409: CollectedResponse[] = [];
  const responses5xx: CollectedResponse[] = [];
  const onResponse = (res: Response) => {
    let url: URL;
    try {
      url = new URL(res.url());
    } catch {
      return;
    }
    if (url.origin !== apiOrigin || !url.pathname.startsWith("/api/")) return;
    const status = res.status();
    if (status !== 409 && status < 500) return;
    const entry: CollectedResponse = {
      method: res.request().method(),
      pathname: url.pathname,
      search: url.search,
      status,
      step: getStep(),
      testName,
    };
    if (status === 409) responses409.push(entry);
    else responses5xx.push(entry);
  };
  return { responses409, responses5xx, onResponse };
}

function vnParts(date: Date) {
  const d = new Date(date.getTime() + TZ_OFFSET_MS);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hours: d.getUTCHours(),
    minutes: d.getUTCMinutes(),
  };
}

function vnDayDate(dayOffset: number): { year: number; month: number; day: number } {
  const p = vnParts(new Date());
  const target = new Date(Date.UTC(p.year, p.month - 1, p.day + dayOffset));
  return { year: target.getUTCFullYear(), month: target.getUTCMonth() + 1, day: target.getUTCDate() };
}

function vnIso(dayOffset: number, hours: number, minutes = 0): string {
  const { year, month, day } = vnDayDate(dayOffset);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(day)}T${pad(hours)}:${pad(minutes)}:00+07:00`;
}

function vnInput(dayOffset: number, hours: number, minutes = 0): string {
  const { year, month, day } = vnDayDate(dayOffset);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(day)}T${pad(hours)}:${pad(minutes)}`;
}

function vnDateOnly(dayOffset: number): string {
  const { year, month, day } = vnDayDate(dayOffset);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(day)}`;
}

test("Persona Quang: draft -> edit -> confirm -> stale -> rollback -> notifications", async ({ page }, testInfo) => {
  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const email = `quang-${testInfo.project.name}-${unique}@test.edumind.local`;
  const password = "matkhau-quang-123";

  const api = await request.newContext({ baseURL: "http://127.0.0.1:3100" });
  const reg = await api.post("/api/auth/register", { data: { email, password } });
  expect(reg.status()).toBe(201);
  await api.dispose();

  await page.goto("/login");

  const pageErrors: string[] = [];
  const consoleErrors: Array<{ text: string; url: string }> = [];
  let currentStep = "login";
  const collector = createResponseCollector({
    apiOrigin: API_ORIGIN,
    testName: testInfo.title,
    getStep: () => currentStep,
  });
  page.on("pageerror", (err) => {
    if (page.url().includes("/dashboard")) pageErrors.push(err.message);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error" && page.url().includes("/dashboard")) {
      consoleErrors.push({ text: msg.text(), url: msg.location().url });
    }
  });
  page.on("response", collector.onResponse);

  try {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Mật khẩu").fill(password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  currentStep = "dashboard-loaded";

  // TC-22: 17:30Z on 21/12 is 00:30 on 22/12 in Asia/Ho_Chi_Minh.
  const tc22Event = await page.request.post("/api/calendar-events", {
    data: {
      title: "Ca đêm TC22",
      type: "WORK",
      isLocked: true,
      startAt: "2026-12-21T17:30:00.000Z",
      endAt: "2026-12-21T18:30:00.000Z",
      recurrenceRule: null,
    },
  });
  expect(tc22Event.status()).toBe(201);

  // Persona data: tasks + fixed shift.
  const taskRes = await page.request.post("/api/tasks", {
    data: {
      title: "Học Python",
      subject: "Python",
      deadlineAt: vnIso(5, 20, 0),
      estimatedMinutes: 120,
      priority: "HIGH",
    },
  });
  expect(taskRes.status()).toBe(201);
  const task2Res = await page.request.post("/api/tasks", {
    data: {
      title: "Ôn CSDL",
      subject: "CSDL",
      deadlineAt: vnIso(6, 20, 0),
      estimatedMinutes: 60,
      priority: "MEDIUM",
    },
  });
  expect(task2Res.status()).toBe(201);
  const eventRes = await page.request.post("/api/calendar-events", {
    data: {
      title: "Ca làm tối",
      type: "WORK",
      isLocked: true,
      date: vnDateOnly(2),
      startTime: "18:00",
      endTime: "21:00",
      recurrenceRule: null,
    },
  });
  expect(eventRes.status()).toBe(201);

  await page.reload();
  await page.getByRole("button", { name: "Lịch tuần" }).click();
  const dayColumn = page.locator("div.rounded-lg.border", { hasText: "T3 22/12" });
  await expect(dayColumn).toContainText("Ca đêm TC22");
  await expect(dayColumn).toContainText("00:30");
  const prevDayColumn = page.locator("div.rounded-lg.border", { hasText: "T2 21/12" });
  await expect(prevDayColumn).not.toContainText("Ca đêm TC22");

  // Screen 3: generate draft, mobile layout checks.
  currentStep = "generate-draft";
  await page.getByTestId("generate-draft").click();
  await expect(page.getByTestId("draft-screen")).toBeVisible();
  await expect(page.getByText("Bản nháp — Chưa áp dụng")).toBeVisible();

  if (testInfo.project.name === "mobile") {
    const confirmButtons = page.getByRole("button", { name: "Xác nhận áp dụng", exact: true });
    await expect(confirmButtons).toHaveCount(1);
    const box = await confirmButtons.boundingBox();
    expect(box).not.toBeNull();
    const viewport = page.viewportSize()!;
    expect(box!.y).toBeGreaterThan(viewport.height * 0.5);
    const boxes = await page.getByTestId("draft-screen").locator("button").evaluateAll((els) =>
      els
        .filter((el) => (el as HTMLElement).offsetParent !== null)
        .map((el) => {
          const r = el.getBoundingClientRect();
          return { text: el.textContent ?? "", w: r.width, h: r.height };
        }),
    );
    for (const b of boxes) {
      expect(b.h, `touch height of ${b.text}`).toBeGreaterThanOrEqual(44);
      expect(b.w, `touch width of ${b.text}`).toBeGreaterThanOrEqual(44);
    }
    await expect(page.getByTestId("discard-draft")).toBeVisible();
  }

  // Manual edits: invalid sleep conflict keeps old valid time, valid move saves.
  currentStep = "open-draft-editor";
  await page.getByTestId("open-edit").click();
  await expect(page.getByTestId("edit-dialog")).toBeVisible();
  await expect(page.getByTestId("update-draft")).toHaveText("Cập nhật bản nháp");
  const startInput = page.locator('[data-testid^="edit-start-"]').first();
  const endInput = page.locator('[data-testid^="edit-end-"]').first();
  await startInput.fill(vnInput(3, 23, 30));
  await endInput.fill(vnInput(3, 23, 50));
  currentStep = "edit-invalid-sleep";
  await page.getByTestId("update-draft").click();
  await expect(page.getByTestId("edit-error")).toBeVisible();
  await expect(page.getByTestId("edit-error")).toContainText("Không thể cập nhật bản nháp");
  await expect(page.getByTestId("edit-dialog")).toBeVisible();

  currentStep = "edit-valid-move";
  await startInput.fill(vnInput(3, 10, 0));
  await endInput.fill(vnInput(3, 11, 0));
  await page.getByTestId("update-draft").click();
  await expect(page.getByTestId("edit-dialog")).toBeHidden();
  await expect(page.getByTestId("diff-list")).toContainText("10:00");
  await expect(page.getByTestId("diff-list")).toContainText("MỚI");
  await expect(page.getByTestId("diff-list")).toContainText("Lý do:");

  // Confirm apply.
  currentStep = "confirm-draft";
  await page.getByTestId("confirm-apply").click();
  await expect(page.getByText(/Đã áp dụng lịch học mới/)).toBeVisible();
  await expect(page.getByRole("heading", { name: /Lịch tuần/ })).toBeVisible();

  // Toast "Hoàn tác" navigates straight to Screen 4.
  currentStep = "open-history-from-toast";
  await page.getByRole("button", { name: "Hoàn tác", exact: true }).click();
  await expect(page.getByTestId("history-screen")).toBeVisible();
  const activeItem = page.locator('[data-testid="history-item"][data-status="ACTIVE"]');
  await expect(activeItem).toHaveCount(1);
  await expect(activeItem.getByTestId("restore-version")).toHaveCount(0);
  await expect(activeItem.getByRole("button", { name: "Xem", exact: true })).toBeVisible();

  // Stale draft: change background data (task) after draft creation -> 409 STALE_DRAFT UI.
  currentStep = "generate-stale-draft";
  await page.getByTestId("generate-draft").click();
  await expect(page.getByTestId("draft-screen")).toBeVisible();
  currentStep = "open-stale-draft-editor";
  await page.getByTestId("open-edit").click();
  await expect(page.getByTestId("edit-dialog")).toBeVisible();
  const start2 = page.locator('[data-testid^="edit-start-"]').first();
  const end2 = page.locator('[data-testid^="edit-end-"]').first();
  currentStep = "edit-stale-draft";
  await start2.fill(vnInput(4, 14, 0));
  await end2.fill(vnInput(4, 15, 0));
  await page.getByTestId("update-draft").click();
  await expect(page.getByTestId("edit-dialog")).toBeHidden();
  await expect(page.getByTestId("diff-list")).toContainText("ĐÃ DỜI");
  currentStep = "mutate-task-after-draft";
  const extraTask = await page.request.post("/api/tasks", {
    data: {
      title: "Việc phát sinh",
      deadlineAt: vnIso(7, 20, 0),
      estimatedMinutes: 30,
      priority: "LOW",
    },
  });
  expect(extraTask.status()).toBe(201);
  currentStep = "confirm-stale-draft";
  await page.getByTestId("confirm-apply").click();
  await expect(page.getByTestId("stale-draft")).toBeVisible();
  await expect(page.getByText("Bản nháp này đã cũ vì lịch hoặc dữ liệu nền đã thay đổi")).toBeVisible();
  currentStep = "recreate-draft";
  await page.getByRole("button", { name: "Tạo lại bản nháp mới" }).click();
  await expect(page.getByTestId("draft-screen")).toBeVisible();
  await expect(page.getByTestId("stale-draft")).toHaveCount(0);
  // Acknowledging warnings/conflicts is a separate checkbox from the action button.
  currentStep = "confirm-recreated-draft";
  const ack = page.getByTestId("ack-checkbox");
  if (await ack.isVisible()) {
    await ack.check();
  }
  await page.getByTestId("confirm-apply").click();
  await expect(page.getByText(/Đã áp dụng lịch học mới/)).toBeVisible();

  // Screen 4 rollback to a specific earlier version (TC-19).
  currentStep = "open-history";
  await page.getByRole("button", { name: "Lịch sử", exact: true }).click();
  await expect(page.getByTestId("history-screen")).toBeVisible();
  const activeNow = page.locator('[data-testid="history-item"][data-status="ACTIVE"]');
  await expect(activeNow).toHaveCount(1);
  await expect(activeNow.getByTestId("restore-version")).toHaveCount(0);
  const restoreButtons = page.getByTestId("restore-version").filter({ hasText: "Khôi phục" });
  const enabledRestore = restoreButtons.and(page.locator(":enabled")).first();
  await expect(enabledRestore).toBeVisible();
  currentStep = "restore-version";
  await enabledRestore.click();
  await expect(page.getByText(/Đã khôi phục từ/)).toBeVisible();
  await expect(page.locator('[data-testid="history-item"]').first()).toContainText(/Khôi phục từ #/);

  // Notifications tab.
  currentStep = "open-notifications";
  await page.getByRole("button", { name: "Thông báo", exact: true }).click();
  await expect(page.getByTestId("notifications-panel")).toBeVisible();
  const note = page.getByTestId("notification-item").first();
  await expect(note).toBeVisible();
  const markRead = note.getByRole("button", { name: "Đánh dấu đã đọc", exact: true });
  if (await markRead.isVisible()) {
    await markRead.click();
  }
  await expect(page.getByTestId("notification-item").first()).toBeVisible();

  // coerceError gate: no pageerror / unexpected console.error on /dashboard after login.
  // Only these two exact 409 request/response/step tuples are allowlisted:
  // invalid manual edit (PATCH draft) and stale draft confirm (POST confirm).
  const expected409 = [
    {
      method: "PATCH",
      pathname: "/api/planner/draft",
      search: "",
      status: 409,
      step: "edit-invalid-sleep",
      testName: testInfo.title,
    },
    {
      method: "POST",
      pathname: "/api/planner/confirm",
      search: "",
      status: 409,
      step: "confirm-stale-draft",
      testName: testInfo.title,
    },
  ];
  expect(
    collector.responses409,
    `unexpected 409 responses: ${JSON.stringify(collector.responses409)}`,
  ).toEqual(expected409);
  expect(
    collector.responses5xx,
    `unexpected 5xx responses: ${JSON.stringify(collector.responses5xx)}`,
  ).toEqual([]);
  const remainingExpected409 = expected409.map((e) => ({ ...e, remaining: 1 }));
  const expectedUrl = (e: (typeof expected409)[number]) => `${API_ORIGIN}${e.pathname}${e.search}`;
  const unexpectedConsoleErrors = consoleErrors.filter((entry) => {
    if (!/status of 409/.test(entry.text)) return true;
    const match = remainingExpected409.find(
      (e) => expectedUrl(e) === entry.url && e.remaining > 0,
    );
    if (!match) return true;
    match.remaining -= 1;
    return false;
  });
  const missingExpected409 = remainingExpected409.filter((e) => e.remaining > 0);
  expect(pageErrors, `pageerror: ${pageErrors.join(" | ")}`).toEqual([]);
  expect(unexpectedConsoleErrors, `console.error: ${unexpectedConsoleErrors.map((e) => `${e.text} @ ${e.url}`).join(" | ")}`).toEqual([]);
  expect(missingExpected409, `missing expected 409 console errors: ${JSON.stringify(missingExpected409)}`).toEqual([]);
  } finally {
    testInfo.annotations.push({
      type: "coerceError",
      description: JSON.stringify({
        pageErrors,
        consoleErrors,
        responses409: collector.responses409,
        responses5xx: collector.responses5xx,
      }),
    });
  }
});

test("Conflict collector records unexpected 409/5xx with method, path, query, step and test name", async ({ page }, testInfo) => {
  await page.goto("/login");
  const origin = new URL(page.url()).origin;
  let currentStep = "mock-conflict";
  const collector = createResponseCollector({
    apiOrigin: origin,
    testName: testInfo.title,
    getStep: () => currentStep,
  });
  page.on("response", collector.onResponse);
  await page.route("**/api/collector-test/**", async (route) => {
    const status = new URL(route.request().url()).searchParams.get("status") === "409" ? 409 : 500;
    await route.fulfill({ status, contentType: "application/json", body: "{}" });
  });

  await page.evaluate(() =>
    fetch("/api/collector-test/draft?status=409&tag=a").then((r) => r.status),
  );
  currentStep = "mock-server-error";
  await page.evaluate(() =>
    fetch("/api/collector-test/confirm?status=500&tag=b").then((r) => r.status),
  );

  expect(collector.responses409).toEqual([
    {
      method: "GET",
      pathname: "/api/collector-test/draft",
      search: "?status=409&tag=a",
      status: 409,
      step: "mock-conflict",
      testName: testInfo.title,
    },
  ]);
  expect(collector.responses5xx).toEqual([
    {
      method: "GET",
      pathname: "/api/collector-test/confirm",
      search: "?status=500&tag=b",
      status: 500,
      step: "mock-server-error",
      testName: testInfo.title,
    },
  ]);
  // With an empty allowlist these entries make the collector assertion fail.
  expect(collector.responses409).not.toEqual([]);
  expect(collector.responses5xx).not.toEqual([]);
});

test("Notifications: load error has retry, mark-read failure rolls back", async ({ page }, testInfo) => {
  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const email = `notif-${testInfo.project.name}-${unique}@test.edumind.local`;
  const password = "matkhau-notif-123";
  const api = await request.newContext({ baseURL: "http://127.0.0.1:3100" });
  const reg = await api.post("/api/auth/register", { data: { email, password } });
  expect(reg.status()).toBe(201);
  await api.dispose();

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Mật khẩu").fill(password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard/);

  const taskRes = await page.request.post("/api/tasks", {
    data: {
      title: "Việc tạo thông báo",
      deadlineAt: vnIso(5, 20, 0),
      estimatedMinutes: 30,
      priority: "MEDIUM",
    },
  });
  expect(taskRes.status()).toBe(201);
  const draftRes = await page.request.post("/api/planner/draft", { data: {} });
  expect(draftRes.status()).toBe(201);
  const draftBody = (await draftRes.json()) as {
    draft: { id: string; basedOnVersionId: string | null };
    profileRevision: number;
  };
  const confirmRes = await page.request.post("/api/planner/confirm", {
    data: {
      draftId: draftBody.draft.id,
      expectedBaseVersionId: draftBody.draft.basedOnVersionId,
      expectedPlanningRevision: draftBody.profileRevision,
      idempotencyKey: `e2e-notif-${unique}-confirm`,
      acknowledgedWarnings: true,
    },
  });
  expect(confirmRes.status()).toBe(200);

  let failNotificationLoad = true;
  const notificationsListUrl = /\/api\/notifications$/;
  await page.route(notificationsListUrl, async (route) => {
    if (route.request().method() === "GET" && failNotificationLoad) {
      failNotificationLoad = false;
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: { code: "INTERNAL_ERROR", message: "Không thể tải thông báo thử nghiệm." } }),
      });
      return;
    }
    await route.continue();
  });
  await page.getByRole("button", { name: "Thông báo", exact: true }).click();
  await expect(page.getByTestId("notifications-error")).toBeVisible();
  await expect(page.getByText("Chưa có thông báo nào.")).toHaveCount(0);
  await page.getByRole("button", { name: "Thử lại", exact: true }).click();
  await expect(page.getByTestId("notifications-panel")).toBeVisible();
  await expect(page.getByTestId("notifications-error")).toHaveCount(0);
  await page.unroute(notificationsListUrl);

  const note = page.getByTestId("notification-item").first();
  await expect(note).toBeVisible();
  const markRead = note.getByRole("button", { name: "Đánh dấu đã đọc", exact: true });
  await expect(markRead).toBeVisible();
  const markReadUrl = /\/api\/notifications\/[^/]+$/;
  let failMarkRead = true;
  await page.route(markReadUrl, async (route) => {
    if (route.request().method() === "PATCH" && failMarkRead) {
      failMarkRead = false;
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: { code: "INTERNAL_ERROR", message: "Không thể đánh dấu đã đọc thử nghiệm." } }),
      });
      return;
    }
    await route.continue();
  });
  await markRead.click();
  await expect(page.getByTestId("notifications-error")).toBeVisible();
  await expect(markRead).toBeVisible();
  await page.unroute(markReadUrl);
  await markRead.click();
  await expect(note.getByRole("button", { name: "Đánh dấu đã đọc", exact: true })).toHaveCount(0);
});

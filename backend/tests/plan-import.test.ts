import ExcelJS from "exceljs";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/** What the next S3 read answers with: a file, or the error it throws. */
let nextFile: { contentType: string; bytes: Buffer } | Error = new Error("unset");
const deleted: string[] = [];

vi.mock("../src/features/upload/service.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/features/upload/service.js")>();
  return {
    ...actual,
    getObjectBytes: vi.fn(async () => {
      if (nextFile instanceof Error) throw nextFile;
      return nextFile;
    }),
    deleteObject: vi.fn(async (key: string) => {
      deleted.push(key);
    }),
  };
});

const { api, cleanupUser, grantAiConsent, registerPendingCoach, registerUser } = await import("./helpers.js");
const { nullAiProvider, setAiProviderForTesting } = await import("../src/features/ai/index.js");
const { gridToText, parseCsv } = await import("../src/features/plan-import/extract.js");
type TestUser = Awaited<ReturnType<typeof registerUser>>;
type AiProvider = import("../src/features/ai/index.js").AiProvider;

function auth(user: TestUser) {
  return { Authorization: `Bearer ${user.token}` };
}

/** A provider that answers with `data` and records what it was sent. */
function stubProvider(data: unknown, supportsImages = true) {
  const calls: { user: string; images: string[] }[] = [];
  const provider: AiProvider = {
    name: "stub",
    supportsImages,
    async complete(request, validate) {
      calls.push({ user: request.user, images: (request.images ?? []).map((image) => image.contentType) });
      try {
        return { status: "ok", data: validate(data) };
      } catch {
        return { status: "unusable", reason: "invalid_shape" };
      }
    },
  };
  setAiProviderForTesting(provider);
  return calls;
}

/** A one-page PDF whose text layer holds `lines`; none makes it a "scan". */
function pdfWithText(lines: string[]): Buffer {
  const stream = lines.length
    ? `BT /F1 10 Tf 14 TL 40 760 Td ${lines.map((line) => `(${line.replace(/[()\\]/g, "")}) Tj T*`).join(" ")} ET`
    : "";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(out.length);
    out += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

const WORKOUT_REPLY = {
  title: "  Push pull legs ",
  focus: "Strength",
  summary: "Three days a week.",
  difficulty: "Intermediate",
  cycleLengthDays: 3,
  days: [
    {
      label: "Push",
      isRestDay: false,
      duration: "60 min",
      calories: "2,000",
      exercises: [
        { name: "Bench press", note: "", sets: "4", reps: "8-10", rest: "90s" },
        { name: "  ", note: "", sets: "3", reps: "", rest: "" },
        { name: "Dips", note: "Slow", sets: "", reps: "AMRAP", rest: "" },
      ],
      meals: [{ label: "Not part of a workout plan" }],
    },
    { label: "Rest", isRestDay: true, duration: "", calories: "", exercises: [], meals: [] },
  ],
  warnings: ["Week 2 was hard to read."],
};

const DIET_REPLY = {
  title: "Cut",
  focus: "Fat loss",
  summary: "Same meals daily.",
  difficulty: "Hard",
  cycleLengthDays: 1,
  days: [
    {
      label: "Every day",
      isRestDay: false,
      duration: "",
      calories: "1,800 kcal",
      exercises: [{ name: "Walk", note: "", sets: "1", reps: "", rest: "" }],
      meals: [{ label: "Breakfast: 2 eggs, 1 toast" }, { label: "" }],
    },
  ],
  warnings: [],
};

describe("plan import", () => {
  let coach: TestUser;
  let otherCoach: TestUser;
  let pendingCoach: TestUser;
  let client: TestUser;
  const key = (name: string) => `users/${coach.id}/plan-import/${name}`;

  beforeAll(async () => {
    coach = await registerUser("COACH", "importcoach");
    otherCoach = await registerUser("COACH", "importother");
    pendingCoach = await registerPendingCoach("importpending");
    client = await registerUser("CLIENT", "importclient");
    await grantAiConsent(coach);
  });

  afterEach(() => {
    setAiProviderForTesting(null);
    deleted.length = 0;
    nextFile = new Error("unset");
  });

  afterAll(async () => {
    for (const user of [coach, otherCoach, pendingCoach, client]) await cleanupUser(user.id);
  });

  function importFile(fileKey: string, type: "WORKOUT" | "DIET" = "WORKOUT", user: TestUser = coach) {
    return api.post("/v1/coach/plan-imports").set(auth(user)).send({ key: fileKey, type });
  }

  describe("reading files", () => {
    it("sends a CSV as text, and tidies the reply into the builder's shape", async () => {
      nextFile = {
        contentType: "text/csv",
        bytes: Buffer.from('Day,Exercise,Sets,Reps\nPush,"Bench press, flat",4,8-10\n,,,\nRest,,,\n'),
      };
      const calls = stubProvider(WORKOUT_REPLY);

      const res = await importFile(key("plan.csv"));

      expect(res.status).toBe(200);
      expect(calls).toHaveLength(1);
      expect(calls[0]!.images).toEqual([]);
      expect(calls[0]!.user).toContain("Push | Bench press, flat | 4 | 8-10");
      // Read once, then gone.
      expect(deleted).toEqual([key("plan.csv")]);

      const { draft } = res.body;
      expect(draft).toMatchObject({ type: "WORKOUT", title: "Push pull legs", difficulty: "Intermediate", cycleLengthDays: 3 });
      expect(draft.days).toHaveLength(3);
      expect(draft.days[0].exercises).toEqual([
        { name: "Bench press", note: "", sets: "4", reps: "8-10", rest: "90s" },
        { name: "Dips", note: "Slow", sets: "", reps: "AMRAP", rest: "" },
      ]);
      expect(draft.days[0]).toMatchObject({ duration: "60 min", calories: "", meals: [] });
      expect(draft.days[1].isRestDay).toBe(true);
      expect(draft.days[2]).toEqual({ label: "", isRestDay: false, duration: "", calories: "", exercises: [], meals: [] });
      expect(draft.warnings).toEqual([
        "1 of the 3 days has nothing in it yet.",
        "Some exercises have no sets in the file. They save as 1 set unless you change them.",
        "Week 2 was hard to read.",
      ]);
      // No ids: the builder makes them on save.
      expect(JSON.stringify(draft)).not.toContain('"id"');
    });

    it("sends a workbook as a text grid, sheet by sheet", async () => {
      const workbook = new ExcelJS.Workbook();
      workbook.addWorksheet("Week 1").addRows([
        ["Day", "Meal"],
        ["Mon", "Breakfast: 2 eggs"],
      ]);
      nextFile = {
        contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        bytes: Buffer.from(await workbook.xlsx.writeBuffer()),
      };
      const calls = stubProvider(DIET_REPLY);

      const res = await importFile(key("plan.xlsx"), "DIET");

      expect(res.status).toBe(200);
      expect(calls[0]!.user).toContain("Sheet: Week 1\nDay | Meal\nMon | Breakfast: 2 eggs");
      expect(res.body.draft.days[0]).toMatchObject({
        calories: "1,800 kcal",
        exercises: [],
        meals: [{ label: "Breakfast: 2 eggs, 1 toast" }],
      });
      expect(res.body.draft.difficulty).toBe("");
    });

    it("sends a PDF's text layer as text", async () => {
      const lines = Array.from({ length: 12 }, (_, index) => `Day ${index + 1}: Squat 5 x 5, Bench press 3 x 8, Row 3 x 10`);
      nextFile = { contentType: "application/pdf", bytes: pdfWithText(lines) };
      const calls = stubProvider(WORKOUT_REPLY);

      expect((await importFile(key("plan.pdf"))).status).toBe(200);
      expect(calls[0]!.images).toEqual([]);
      expect(calls[0]!.user).toContain("Day 3: Squat 5 x 5");
      expect(calls[0]!.user).not.toMatch(/-- \d+ of \d+ --/);
    });

    it("sends a scanned PDF as page images", async () => {
      nextFile = { contentType: "application/pdf", bytes: pdfWithText([]) };
      const calls = stubProvider(WORKOUT_REPLY);

      expect((await importFile(key("scan.pdf"))).status).toBe(200);
      expect(calls[0]!.images).toEqual(["image/png"]);
    });

    it("sends a photo as it is", async () => {
      nextFile = { contentType: "image/jpeg", bytes: Buffer.from("not really a jpeg") };
      const calls = stubProvider(WORKOUT_REPLY);

      expect((await importFile(key("photo.jpg"))).status).toBe(200);
      expect(calls[0]!.images).toEqual(["image/jpeg"]);
    });

    it("keeps to the cycle limits", async () => {
      nextFile = { contentType: "text/csv", bytes: Buffer.from("Day,Exercise\n1,Squat\n") };
      const day = WORKOUT_REPLY.days[0]!;
      stubProvider({ ...WORKOUT_REPLY, cycleLengthDays: 60, days: Array.from({ length: 40 }, () => day) });

      const res = await importFile(key("long.csv"));

      expect(res.body.draft.cycleLengthDays).toBe(31);
      expect(res.body.draft.days).toHaveLength(31);
      expect(res.body.draft.warnings[0]).toBe("Only the first 31 days of the file are here.");
    });
  });

  describe("files it can't use", () => {
    it("answers 400 for a type it doesn't read, and for a workbook that won't open", async () => {
      const calls = stubProvider(WORKOUT_REPLY);
      nextFile = { contentType: "text/html", bytes: Buffer.from("<p>plan</p>") };
      expect((await importFile(key("page.html"))).status).toBe(400);
      nextFile = {
        contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        bytes: Buffer.from("not a zip"),
      };
      expect((await importFile(key("broken.xlsx"))).status).toBe(400);
      expect(calls).toHaveLength(0);
    });

    it("answers 400 for a file over 10 MB, and deletes it", async () => {
      nextFile = new Error("OBJECT_TOO_LARGE");
      expect((await importFile(key("huge.pdf"))).status).toBe(400);
      expect(deleted).toEqual([key("huge.pdf")]);
    });

    it("answers 404 when nothing was uploaded at the key", async () => {
      nextFile = Object.assign(new Error("The specified key does not exist."), { name: "NoSuchKey" });
      expect((await importFile(key("missing.pdf"))).status).toBe(404);
    });

    it("answers 422 when the file or the reply has nothing in it", async () => {
      const calls = stubProvider(WORKOUT_REPLY);
      nextFile = { contentType: "text/csv", bytes: Buffer.from(",,,\n,,\n") };
      expect((await importFile(key("blank.csv"))).status).toBe(422);
      expect(calls).toHaveLength(0);

      stubProvider({ ...WORKOUT_REPLY, days: [{ ...WORKOUT_REPLY.days[0]!, exercises: [] }] });
      nextFile = { contentType: "text/csv", bytes: Buffer.from("Day,Exercise\n1,Squat\n") };
      expect((await importFile(key("empty.csv"))).status).toBe(422);

      stubProvider({ nothing: "useful" });
      nextFile = { contentType: "text/csv", bytes: Buffer.from("Day,Exercise\n1,Squat\n") };
      expect((await importFile(key("odd.csv"))).status).toBe(422);
    });

    it("answers 503 when no model is available, or none that reads images", async () => {
      setAiProviderForTesting(nullAiProvider);
      nextFile = { contentType: "text/csv", bytes: Buffer.from("Day,Exercise\n1,Squat\n") };
      expect((await importFile(key("a.csv"))).status).toBe(503);

      const calls = stubProvider(WORKOUT_REPLY, false);
      nextFile = { contentType: "image/png", bytes: Buffer.from("png") };
      expect((await importFile(key("b.png"))).status).toBe(503);
      expect(calls).toHaveLength(0);
    });
  });

  describe("AI consent", () => {
    it("answers 403 without consent, before reading the file or calling the provider, and works once allowed", async () => {
      const consenting = await registerUser("COACH", "importconsent");
      try {
        nextFile = { contentType: "text/csv", bytes: Buffer.from("Day,Exercise\n1,Squat\n") };
        const calls = stubProvider(WORKOUT_REPLY);
        const fileKey = `users/${consenting.id}/plan-import/plan.csv`;

        expect((await importFile(fileKey, "WORKOUT", consenting)).status).toBe(403);
        expect(calls).toHaveLength(0);
        expect(deleted).toEqual([]);

        await grantAiConsent(consenting);
        expect((await importFile(fileKey, "WORKOUT", consenting)).status).toBe(200);
        expect(calls).toHaveLength(1);
      } finally {
        await cleanupUser(consenting.id);
      }
    });
  });

  describe("who may import", () => {
    it("answers 403 for another coach's file or a file outside the import folder, without reading it", async () => {
      nextFile = { contentType: "text/csv", bytes: Buffer.from("Day,Exercise\n1,Squat\n") };
      stubProvider(WORKOUT_REPLY);
      expect((await importFile(`users/${otherCoach.id}/plan-import/theirs.csv`)).status).toBe(403);
      expect((await importFile(`users/${coach.id}/avatar/me.jpg`)).status).toBe(403);
      expect(deleted).toEqual([]);
    });

    it("answers 403 for a client, 423 for a pending coach, 400 for a bad body and 401 without a token", async () => {
      expect((await importFile(`users/${client.id}/plan-import/x.csv`, "WORKOUT", client)).status).toBe(403);
      expect((await importFile(`users/${pendingCoach.id}/plan-import/x.csv`, "WORKOUT", pendingCoach)).status).toBe(423);
      expect((await api.post("/v1/coach/plan-imports").set(auth(coach)).send({ key: key("x.csv"), type: "MEAL" })).status).toBe(400);
      expect((await api.post("/v1/coach/plan-imports").send({ key: key("x.csv"), type: "DIET" })).status).toBe(401);
    });
  });
});

describe("CSV and grids", () => {
  it("reads quoted cells, doubled quotes, CRLF and a semicolon delimiter", () => {
    expect(parseCsv('a,"b, c","say ""hi"""\r\n1,2,3')).toEqual([
      ["a", "b, c", 'say "hi"'],
      ["1", "2", "3"],
    ]);
    expect(parseCsv("﻿Day;Meal\nMon;Eggs")).toEqual([
      ["Day", "Meal"],
      ["Mon", "Eggs"],
    ]);
  });

  it("drops empty rows and trailing empty cells", () => {
    expect(gridToText([["Mon", " Squat ", "", ""], ["", ""], ["Tue", "", "Rest"]])).toBe("Mon | Squat\nTue |  | Rest");
  });
});

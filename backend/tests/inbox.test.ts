import { afterAll, describe, expect, it } from "vitest";

import { prisma } from "../src/config/prisma.config.js";
import { INBOX_PAGE_SIZE, pruneInbox } from "../src/features/notification/inbox.js";
import { notifyUsers } from "../src/features/notification/service.js";
import { api, cleanupUser, registerUser, type TestUser } from "./helpers.js";

function auth(user: TestUser) {
  return { Authorization: `Bearer ${user.token}` };
}

const users: string[] = [];
async function user(prefix: string) {
  const created = await registerUser("CLIENT", prefix);
  users.push(created.id);
  return created;
}

/** Items with distinct, ascending createdAt: index 0 is the oldest. */
async function seedItems(userId: string, count: number, start = Date.now() - 60 * 60 * 1000) {
  await prisma.inboxItem.createMany({
    data: Array.from({ length: count }, (_, index) => ({
      userId,
      title: `Item ${index}`,
      body: "Body",
      createdAt: new Date(start + index * 1000),
    })),
  });
}

describe("notification inbox", () => {
  afterAll(async () => {
    for (const id of users) await cleanupUser(id);
  });

  it("keeps every notification, even for someone with no push token", async () => {
    const client = await user("inbox-keep");
    expect(await prisma.pushToken.count({ where: { userId: client.id } })).toBe(0);

    await notifyUsers([client.id, client.id], { title: "New workout plan", body: "Asha assigned you a plan.", url: "/workout" });

    const rows = await prisma.inboxItem.findMany({ where: { userId: client.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ title: "New workout plan", body: "Asha assigned you a plan.", url: "/workout", readAt: null });
  });

  it("never throws when the inbox write fails", async () => {
    await expect(notifyUsers(["no-such-user"], { title: "T", body: "B" })).resolves.toBeUndefined();
  });

  it("lists newest first, a page at a time, with the unread count", async () => {
    const client = await user("inbox-page");
    await seedItems(client.id, INBOX_PAGE_SIZE + 2);

    const first = await api.get("/v1/me/inbox").set(auth(client));
    expect(first.status).toBe(200);
    expect(first.body.items).toHaveLength(INBOX_PAGE_SIZE);
    expect(first.body.items[0].title).toBe(`Item ${INBOX_PAGE_SIZE + 1}`);
    expect(first.body.hasMore).toBe(true);
    expect(first.body.unreadCount).toBe(INBOX_PAGE_SIZE + 2);

    const before = first.body.items[INBOX_PAGE_SIZE - 1].createdAt as string;
    const second = await api.get("/v1/me/inbox").query({ before }).set(auth(client));
    expect(second.body.items.map((item: { title: string }) => item.title)).toEqual(["Item 1", "Item 0"]);
    expect(second.body.hasMore).toBe(false);

    const count = await api.get("/v1/me/inbox/unread-count").set(auth(client));
    expect(count.status).toBe(200);
    expect(count.body.unreadCount).toBe(INBOX_PAGE_SIZE + 2);
  });

  it("marks the given items read, or all of them, and only the caller's own", async () => {
    const owner = await user("inbox-owner");
    const other = await user("inbox-other");
    await seedItems(owner.id, 3);
    const ids = (await prisma.inboxItem.findMany({ where: { userId: owner.id }, orderBy: { createdAt: "asc" } })).map((row) => row.id);

    const foreign = await api.post("/v1/me/inbox/read").set(auth(other)).send({ ids });
    expect(foreign.status).toBe(200);
    expect(foreign.body.marked).toBe(0);
    expect(await prisma.inboxItem.count({ where: { userId: owner.id, readAt: null } })).toBe(3);

    const one = await api.post("/v1/me/inbox/read").set(auth(owner)).send({ ids: [ids[0]] });
    expect(one.body).toMatchObject({ marked: 1, unreadCount: 2 });

    const listed = await api.get("/v1/me/inbox").set(auth(owner));
    const oldest = listed.body.items.find((item: { id: string }) => item.id === ids[0]);
    expect(oldest.readAt).not.toBeNull();

    const all = await api.post("/v1/me/inbox/read").set(auth(owner));
    expect(all.body).toMatchObject({ marked: 2, unreadCount: 0 });
  });

  it("refuses anonymous callers and bad input", async () => {
    const client = await user("inbox-bad");
    expect((await api.get("/v1/me/inbox")).status).toBe(401);
    expect((await api.get("/v1/me/inbox/unread-count")).status).toBe(401);
    expect((await api.post("/v1/me/inbox/read").send({})).status).toBe(401);
    expect((await api.get("/v1/me/inbox").query({ before: "yesterday" }).set(auth(client))).status).toBe(400);
    expect((await api.post("/v1/me/inbox/read").set(auth(client)).send({ ids: "all" })).status).toBe(400);
    expect((await api.post("/v1/me/inbox/read").set(auth(client)).send({ ids: [] })).status).toBe(400);
  });

  it("prunes only items older than 90 days", async () => {
    const client = await user("inbox-prune");
    const now = new Date();
    const day = 24 * 60 * 60 * 1000;
    await prisma.inboxItem.createMany({
      data: [
        { userId: client.id, title: "Old", body: "B", createdAt: new Date(now.getTime() - 91 * day) },
        { userId: client.id, title: "Edge", body: "B", createdAt: new Date(now.getTime() - 89 * day) },
        { userId: client.id, title: "New", body: "B", createdAt: now },
      ],
    });

    await pruneInbox(now);

    const titles = (await prisma.inboxItem.findMany({ where: { userId: client.id } })).map((row) => row.title).sort();
    expect(titles).toEqual(["Edge", "New"]);
  });
});

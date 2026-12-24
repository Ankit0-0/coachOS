import type { CallRequest, CallRequestStatus, Prisma } from "@prisma/client";

import { getLogger } from "../../config/logger.js";
import { prisma } from "../../config/prisma.config.js";
import { addDays, daysBetween, INDIA_TIME_ZONE, shortDayLabel, todayIn } from "../../utils/calendar.js";
import { findAcceptedInvite } from "../../utils/coach-access.js";
import { assertCoachApproved } from "../../utils/coach-approval.js";
import { profilePhoneDigits } from "../../utils/phone.js";
import { LISTED_COACH_WHERE } from "../explore/service.js";
import * as messages from "../notification/messages.js";
import { nameOf, notifyInBackground } from "../notification/service.js";
import { getSignedReadUrl } from "../upload/service.js";
import { OPEN_CALL_STATUSES } from "./open.js";

/** A call can be asked for tomorrow through this many days ahead. */
export const CALL_DAYS_AHEAD = 5;
/** Open requests a client may have at once, across coaches. */
export const MAX_OPEN_CALL_REQUESTS = 3;
/** How far back a client's own list reaches. */
const CLIENT_HISTORY_DAYS = 30;

const MOVES: Record<CallRequestStatus, CallRequestStatus[]> = {
  PENDING: ["CONFIRMED", "DECLINED"],
  CONFIRMED: ["DONE", "DECLINED"],
  DECLINED: [],
  DONE: [],
  CANCELLED: [],
};

export function isAllowedCallMove(from: CallRequestStatus, to: CallRequestStatus): boolean {
  return MOVES[from].includes(to);
}

/** Tomorrow through CALL_DAYS_AHEAD days from `today`. */
export function isCallDateAllowed(date: string, today: string): boolean {
  const ahead = daysBetween(today, date);
  return ahead >= 1 && ahead <= CALL_DAYS_AHEAD;
}

function serializeForClient(row: CallRequest & { coach: { id: string; name: string } }) {
  return {
    id: row.id,
    coachId: row.coachId,
    coach: row.coach,
    date: row.date,
    message: row.message,
    phone: row.phone,
    status: row.status,
    createdAt: row.createdAt,
    respondedAt: row.respondedAt,
  };
}

/** Fills an empty profile phone, never replaces one. */
async function savePhoneIfEmpty(tx: Prisma.TransactionClient, clientId: string, phone: string) {
  const profile = await tx.clientProfile.findUnique({ where: { userId: clientId }, select: { phone: true } });
  if (profile?.phone) return;
  const digits = profilePhoneDigits(phone);
  await tx.clientProfile.upsert({ where: { userId: clientId }, create: { userId: clientId, phone: digits }, update: { phone: digits } });
}

export async function createCallRequest(
  clientId: string,
  input: { coachId: string; date: string; message: string; phone: string; savePhone?: boolean | undefined },
) {
  const coach = await prisma.user.findFirst({
    where: { id: input.coachId, ...LISTED_COACH_WHERE },
    select: { id: true, name: true, coachProfile: { select: { acceptsCallRequests: true } } },
  });
  if (!coach) {
    getLogger().debug({ clientId, coachId: input.coachId }, "createCallRequest: rejected — coach not listed in Explore");
    throw new Error("COACH_NOT_FOUND");
  }
  if (!coach.coachProfile?.acceptsCallRequests) {
    getLogger().debug({ clientId, coachId: coach.id }, "createCallRequest: rejected — coach takes no call requests");
    throw new Error("CALLS_OFF");
  }
  const today = todayIn(INDIA_TIME_ZONE);
  if (!isCallDateAllowed(input.date, today)) {
    getLogger().debug({ clientId, date: input.date, today }, "createCallRequest: rejected — day outside the window");
    throw new Error("INVALID_CALL_DATE");
  }
  if (await findAcceptedInvite(coach.id, clientId)) {
    getLogger().debug({ clientId, coachId: coach.id }, "createCallRequest: rejected — already their coach");
    throw new Error("ALREADY_YOUR_COACH");
  }
  const open = await prisma.callRequest.findMany({
    where: { clientId, status: { in: [...OPEN_CALL_STATUSES] }, date: { gte: today } },
    select: { coachId: true },
  });
  if (open.some((request) => request.coachId === coach.id)) {
    getLogger().debug({ clientId, coachId: coach.id }, "createCallRequest: rejected — one already open with this coach");
    throw new Error("CALL_ALREADY_REQUESTED");
  }
  if (open.length >= MAX_OPEN_CALL_REQUESTS) {
    getLogger().debug({ clientId, open: open.length }, "createCallRequest: rejected — too many open requests");
    throw new Error("TOO_MANY_CALL_REQUESTS");
  }

  const created = await prisma.$transaction(async (tx) => {
    const row = await tx.callRequest.create({
      data: { clientId, coachId: coach.id, date: input.date, message: input.message, phone: input.phone },
    });
    if (input.savePhone) await savePhoneIfEmpty(tx, clientId, input.phone);
    return row;
  });
  getLogger().info({ clientId, coachId: coach.id, callRequestId: created.id }, "createCallRequest: request created");
  notifyInBackground(async () => ({
    userIds: [coach.id],
    notification: messages.callRequested(await nameOf(clientId), shortDayLabel(created.date), created.date),
  }));
  return serializeForClient({ ...created, coach: { id: coach.id, name: coach.name } });
}

/** The last 30 days and everything ahead, soonest first. */
export async function listClientCallRequests(clientId: string) {
  const rows = await prisma.callRequest.findMany({
    where: { clientId, date: { gte: addDays(todayIn(INDIA_TIME_ZONE), -CLIENT_HISTORY_DAYS) } },
    include: { coach: { select: { id: true, name: true } } },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
  });
  return rows.map(serializeForClient);
}

export async function cancelCallRequest(clientId: string, callRequestId: string) {
  const row = await prisma.callRequest.findUnique({ where: { id: callRequestId } });
  // Someone else's reads as not found, so ids can't be probed.
  if (!row || row.clientId !== clientId) throw new Error("CALL_REQUEST_NOT_FOUND");
  const open = (OPEN_CALL_STATUSES as readonly CallRequestStatus[]).includes(row.status) && row.date >= todayIn(INDIA_TIME_ZONE);
  if (!open) {
    getLogger().debug({ clientId, callRequestId, status: row.status }, "cancelCallRequest: rejected — not open");
    throw new Error("INVALID_STATUS");
  }
  const updated = await prisma.callRequest.update({
    where: { id: callRequestId },
    data: { status: "CANCELLED" },
    include: { coach: { select: { id: true, name: true } } },
  });
  getLogger().info({ clientId, callRequestId }, "cancelCallRequest: request cancelled");
  notifyInBackground(async () => ({
    userIds: [updated.coachId],
    notification: messages.callRequestCancelled(await nameOf(clientId), shortDayLabel(updated.date), updated.date),
  }));
  return serializeForClient(updated);
}

type CoachRow = CallRequest & { client: { id: string; name: string; clientProfile: { avatarKey: string | null } | null } };

async function serializeForCoach(row: CoachRow) {
  return {
    id: row.id,
    client: { id: row.client.id, name: row.client.name, avatarUrl: await getSignedReadUrl(row.client.clientProfile?.avatarKey ?? null) },
    date: row.date,
    message: row.message,
    /** The number the client chose to share with this coach. */
    phone: row.phone,
    status: row.status,
    createdAt: row.createdAt,
    respondedAt: row.respondedAt,
  };
}

const COACH_ROW_INCLUDE = {
  client: { select: { id: true, name: true, clientProfile: { select: { avatarKey: true } } } },
} as const;

/** Requests on days from `from` to `to`, soonest first. Cancelled ones are left out. */
export async function listCoachCallRequests(coachId: string, window: { from: string; to: string }) {
  const rows = await prisma.callRequest.findMany({
    where: { coachId, date: { gte: window.from, lte: window.to }, status: { not: "CANCELLED" } },
    include: COACH_ROW_INCLUDE,
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
  });
  return Promise.all(rows.map(serializeForCoach));
}

export async function updateCallRequestStatus(coachId: string, callRequestId: string, status: "CONFIRMED" | "DECLINED" | "DONE") {
  await assertCoachApproved(coachId);
  const row = await prisma.callRequest.findUnique({ where: { id: callRequestId } });
  if (!row || row.coachId !== coachId) throw new Error("CALL_REQUEST_NOT_FOUND");
  if (!isAllowedCallMove(row.status, status)) {
    getLogger().debug({ coachId, callRequestId, from: row.status, to: status }, "updateCallRequestStatus: rejected — move not allowed");
    throw new Error("INVALID_STATUS");
  }
  // Conditional on the status read above, so two quick taps can't both apply.
  const { count } = await prisma.callRequest.updateMany({
    where: { id: callRequestId, status: row.status },
    data: { status, respondedAt: new Date() },
  });
  if (count !== 1) throw new Error("INVALID_STATUS");
  const updated = await prisma.callRequest.findUniqueOrThrow({ where: { id: callRequestId }, include: COACH_ROW_INCLUDE });
  getLogger().info({ coachId, callRequestId, status }, "updateCallRequestStatus: status changed");
  if (status !== "DONE") {
    notifyInBackground(async () => ({
      userIds: [updated.clientId],
      notification: messages.callAnswered(await nameOf(coachId), shortDayLabel(updated.date), coachId, status === "CONFIRMED"),
    }));
  }
  return serializeForCoach(updated);
}

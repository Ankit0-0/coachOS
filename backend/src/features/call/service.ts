import { getLogger } from "../../config/logger.js";
import { prisma } from "../../config/prisma.config.js";
import { findAcceptedInvite } from "../../utils/coach-access.js";
import { assertCoachApproved } from "../../utils/coach-approval.js";

export const DEFAULT_CALL_MINUTES = 30;
/** A call booked a few minutes late (slow network, slow tap) still counts as now. */
const PAST_GRACE_MS = 5 * 60 * 1000;
/** Far enough for any real booking; further out is a typo. */
const MAX_DAYS_AHEAD = 366;

const callInclude = { client: { select: { id: true, name: true, email: true } } } as const;

type CallRow = {
  id: string;
  clientId: string;
  startsAt: Date;
  durationMinutes: number;
  createdAt: Date;
  client: { id: string; name: string; email: string };
};

function toCall(row: CallRow) {
  return {
    id: row.id,
    clientId: row.clientId,
    client: row.client,
    startsAt: row.startsAt.toISOString(),
    durationMinutes: row.durationMinutes,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * The coach's calls from `from` on, soonest first. Only with clients they
 * still coach: when a relationship ends, its calls drop out with it.
 */
export async function listCalls(coachId: string, from: Date = new Date()) {
  const rows = await prisma.scheduledCall.findMany({
    where: {
      coachId,
      startsAt: { gte: from },
      client: { receivedInvites: { some: { coachId, status: "ACCEPTED" } } },
    },
    orderBy: { startsAt: "asc" },
    take: 200,
    include: callInclude,
  });
  return rows.map(toCall);
}

export async function createCall(
  coachId: string,
  input: { clientId: string; startsAt: Date; durationMinutes?: number },
) {
  await assertCoachApproved(coachId);

  if (!(await findAcceptedInvite(coachId, input.clientId))) {
    getLogger().warn({ coachId, clientId: input.clientId }, "createCall: rejected — not this coach's client");
    throw new Error("NOT_YOUR_CLIENT");
  }

  const now = Date.now();
  const startsAt = input.startsAt.getTime();
  if (startsAt < now - PAST_GRACE_MS || startsAt > now + MAX_DAYS_AHEAD * 24 * 60 * 60 * 1000) {
    getLogger().debug({ coachId }, "createCall: rejected — start time in the past or too far ahead");
    throw new Error("INVALID_CALL_TIME");
  }

  const row = await prisma.scheduledCall.create({
    data: {
      coachId,
      clientId: input.clientId,
      startsAt: input.startsAt,
      durationMinutes: input.durationMinutes ?? DEFAULT_CALL_MINUTES,
    },
    include: callInclude,
  });
  getLogger().info({ coachId, clientId: input.clientId, callId: row.id }, "createCall: call scheduled");
  return toCall(row);
}

/** A call is a booking, not client history, so cancelling removes it. */
export async function cancelCall(coachId: string, callId: string) {
  const call = await prisma.scheduledCall.findUnique({ where: { id: callId }, select: { coachId: true } });
  if (!call) {
    getLogger().debug({ coachId, callId }, "cancelCall: rejected — no such call");
    throw new Error("CALL_NOT_FOUND");
  }
  if (call.coachId !== coachId) {
    getLogger().warn({ coachId, callId }, "cancelCall: rejected — another coach's call");
    throw new Error("FORBIDDEN");
  }

  await prisma.scheduledCall.delete({ where: { id: callId } });
  getLogger().info({ coachId, callId }, "cancelCall: call cancelled");
}

import { prisma } from "../../config/prisma.config.js";
import { INDIA_TIME_ZONE, todayIn } from "../../utils/calendar.js";

/** A request still waiting on its day: open requests count toward the limits. */
export const OPEN_CALL_STATUSES = ["PENDING", "CONFIRMED"] as const;

/** The client's open request with this coach, for the coach's Explore page. */
export async function openCallRequestFor(clientId: string, coachId: string) {
  return prisma.callRequest.findFirst({
    where: { clientId, coachId, status: { in: [...OPEN_CALL_STATUSES] }, date: { gte: todayIn(INDIA_TIME_ZONE) } },
    select: { id: true, date: true, status: true },
    orderBy: { date: "asc" },
  });
}

import type { Plan, PlanAssignment, PlanType, Prisma } from "@prisma/client";

import { getLogger } from "../../config/logger.js";
import { prisma } from "../../config/prisma.config.js";
import { assertCoachApproved } from "../../utils/coach-approval.js";
import { findAcceptedInvite } from "../../utils/coach-access.js";
import { parseDateKey } from "../../utils/calendar.js";
import { normalizePlanContent } from "./content.js";
import * as messages from "../notification/messages.js";
import { nameOf, notifyInBackground } from "../notification/service.js";

const PLAN_LIMIT_PER_TYPE = 10;

/**
 * `activeAssignmentCount` is only sent where it has been counted — the plan
 * screens use it to warn that an edit reaches clients today, and an absent
 * count means "not asked", not "none".
 */
function serializePlan(plan: Plan, activeAssignmentCount?: number) {
  // Normalized on the way out, so a plan written before cycles existed reads as
  // a one-day cycle whether or not the backfill has run.
  const content = normalizePlanContent(plan.type, plan.content);
  return {
    id: plan.id,
    type: plan.type,
    title: plan.title,
    description: plan.description,
    content,
    cycleLengthDays: content.days.length,
    isDefault: plan.isDefault,
    createdById: plan.createdById,
    /** Set on a copy tailored for one client; such a plan is edited from that client's page. */
    customForClientId: plan.customForClientId,
    createdAt: plan.createdAt,
    updatedAt: plan.updatedAt,
    ...(activeAssignmentCount === undefined ? {} : { activeAssignmentCount }),
  };
}

/** How many clients are on each of these plans right now, keyed by plan id. */
async function countActiveAssignments(planIds: string[]): Promise<Map<string, number>> {
  if (planIds.length === 0) return new Map();
  const rows = await prisma.planAssignment.groupBy({
    by: ["planId"],
    where: { planId: { in: planIds }, status: "ACTIVE" },
    _count: { _all: true },
  });
  return new Map(rows.map((row) => [row.planId, row._count._all]));
}

function serializeAssignment(row: PlanAssignment & { plan: Plan }) {
  return {
    id: row.id,
    planId: row.planId,
    plan: serializePlan(row.plan),
    coachId: row.coachId,
    clientId: row.clientId,
    status: row.status,
    assignedAt: row.assignedAt,
    startDate: row.startDate,
    endDate: row.endDate,
  };
}

/**
 * A plan the coach may read/assign: their own, or any default plan. Never
 * another coach's plan, and never an archived one.
 */
async function findAccessiblePlan(coachId: string, planId: string): Promise<Plan | null> {
  const plan = await prisma.plan.findUnique({ where: { id: planId } });
  if (!plan || plan.archivedAt) return null;
  if (plan.isDefault) return plan;
  if (plan.createdById === coachId) return plan;
  return null;
}

/**
 * Which kind of plan a content object describes. A cycle says so in its days;
 * legacy content says so at the top level.
 */
function contentTypeOf(content: unknown): PlanType | null {
  if (!content || typeof content !== "object") return null;
  const record = content as Record<string, unknown>;
  const days = Array.isArray(record.days) ? (record.days as Record<string, unknown>[]) : null;
  if (days) {
    if (days.some((day) => Array.isArray(day?.exercises))) return "WORKOUT";
    if (days.some((day) => Array.isArray(day?.meals))) return "DIET";
    return null;
  }
  if ("exercises" in record) return "WORKOUT";
  if ("meals" in record) return "DIET";
  return null;
}

export async function createPlan(
  coachId: string,
  input: {
    type: PlanType;
    title: string;
    description?: string | undefined;
    cycleLengthDays: number;
    content: Prisma.InputJsonValue;
  },
) {
  await assertCoachApproved(coachId);

  // Copies made for one client don't count: a coach with many clients would hit the limit at once.
  const count = await prisma.plan.count({
    where: { createdById: coachId, type: input.type, isDefault: false, customForClientId: null, archivedAt: null },
  });
  if (count >= PLAN_LIMIT_PER_TYPE) {
    getLogger().debug({ coachId, type: input.type, count, limit: PLAN_LIMIT_PER_TYPE }, "createPlan: rejected — plan limit reached");
    throw new Error("PLAN_LIMIT_REACHED");
  }

  const plan = await prisma.plan.create({
    data: {
      type: input.type,
      title: input.title,
      description: input.description ?? null,
      content: input.content,
      cycleLengthDays: input.cycleLengthDays,
      createdById: coachId,
    },
  });
  getLogger().info({ coachId, planId: plan.id, type: plan.type }, "createPlan: plan created");
  return serializePlan(plan);
}

export async function listCoachPlans(coachId: string, type: PlanType) {
  const [own, defaults] = await Promise.all([
    // A copy made for one client is that client's, so it stays out of the library.
    prisma.plan.findMany({
      where: { createdById: coachId, type, isDefault: false, customForClientId: null, archivedAt: null },
      orderBy: { createdAt: "desc" },
    }),
    prisma.plan.findMany({ where: { isDefault: true, type, archivedAt: null }, orderBy: { createdAt: "desc" } }),
  ]);
  const active = await countActiveAssignments(own.map((plan) => plan.id));
  return {
    own: own.map((plan) => serializePlan(plan, active.get(plan.id) ?? 0)),
    // A default is shared across every coach, so a count of "clients on it"
    // would be someone else's number, not this coach's.
    defaults: defaults.map((plan) => serializePlan(plan)),
  };
}

export async function getPlan(coachId: string, planId: string) {
  const plan = await findAccessiblePlan(coachId, planId);
  if (!plan) {
    getLogger().debug({ coachId, planId }, "getPlan: rejected — not found or not accessible to this coach");
    throw new Error("PLAN_NOT_FOUND");
  }
  if (plan.isDefault) return serializePlan(plan);
  const active = await countActiveAssignments([plan.id]);
  return serializePlan(plan, active.get(plan.id) ?? 0);
}

export async function updatePlan(
  coachId: string,
  planId: string,
  input: {
    title?: string | undefined;
    description?: string | undefined;
    cycleLengthDays?: number | undefined;
    content?: Prisma.InputJsonValue | undefined;
  },
) {
  const plan = await prisma.plan.findUnique({ where: { id: planId } });
  if (!plan || plan.archivedAt) {
    getLogger().debug({ coachId, planId }, "updatePlan: rejected — plan not found");
    throw new Error("PLAN_NOT_FOUND");
  }
  if (plan.isDefault || plan.createdById !== coachId) {
    getLogger().warn(
      { coachId, planId, isDefault: plan.isDefault, ownerId: plan.createdById },
      "updatePlan: rejected — not the owner, or plan is a default",
    );
    throw new Error("FORBIDDEN");
  }

  if (input.content !== undefined) {
    const contentType = contentTypeOf(input.content);
    if (contentType !== plan.type) {
      getLogger().debug(
        { coachId, planId, planType: plan.type, contentType },
        "updatePlan: rejected — content shape does not match the plan's type",
      );
      throw new Error("CONTENT_TYPE_MISMATCH");
    }
  }

  const updated = await prisma.plan.update({
    where: { id: planId },
    data: {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.content !== undefined ? { content: input.content } : {}),
      ...(input.cycleLengthDays !== undefined ? { cycleLengthDays: input.cycleLengthDays } : {}),
    },
  });
  getLogger().info({ coachId, planId }, "updatePlan: plan updated");
  return serializePlan(updated);
}

export async function deletePlan(coachId: string, planId: string) {
  const plan = await prisma.plan.findUnique({ where: { id: planId } });
  if (!plan || plan.archivedAt) {
    getLogger().debug({ coachId, planId }, "deletePlan: rejected — plan not found");
    throw new Error("PLAN_NOT_FOUND");
  }
  if (plan.isDefault || plan.createdById !== coachId) {
    getLogger().warn(
      { coachId, planId, isDefault: plan.isDefault, ownerId: plan.createdById },
      "deletePlan: rejected — not the owner, or plan is a default",
    );
    throw new Error("FORBIDDEN");
  }

  const activeAssignment = await prisma.planAssignment.findFirst({ where: { planId, status: "ACTIVE" } });
  if (activeAssignment) {
    getLogger().debug(
      { coachId, planId, assignmentId: activeAssignment.id },
      "deletePlan: rejected — a client is currently active on this plan",
    );
    throw new Error("PLAN_IN_USE");
  }

  if (await removeOrArchivePlan(planId) === "archived") {
    getLogger().info({ coachId, planId }, "deletePlan: plan archived, history kept");
  } else {
    getLogger().info({ coachId, planId }, "deletePlan: plan deleted");
  }
}

/**
 * Deletes a plan no client has ever been on. One with any assignment is
 * archived instead: deleting it would cascade to those assignments and wipe
 * their check-ins. The caller has already refused an ACTIVE one.
 */
export async function removeOrArchivePlan(planId: string): Promise<"archived" | "deleted"> {
  const used = await prisma.planAssignment.findFirst({ where: { planId }, select: { id: true } });
  if (used) {
    await prisma.plan.update({ where: { id: planId }, data: { archivedAt: new Date() } });
    return "archived";
  }
  await prisma.plan.delete({ where: { id: planId } });
  return "deleted";
}

export async function createAssignment(
  coachId: string,
  input: { clientId: string; planId: string; startDate?: string | undefined },
) {
  await assertCoachApproved(coachId);

  const invite = await findAcceptedInvite(coachId, input.clientId);
  if (!invite) {
    getLogger().warn(
      { coachId, clientId: input.clientId },
      "createAssignment: rejected — no accepted invite between this coach and client",
    );
    throw new Error("NOT_YOUR_CLIENT");
  }

  const plan = await findAccessiblePlan(coachId, input.planId);
  // A copy tailored for one client is never handed to another.
  if (!plan || (plan.customForClientId !== null && plan.customForClientId !== input.clientId)) {
    getLogger().debug({ coachId, planId: input.planId }, "createAssignment: rejected — plan not found or not accessible");
    throw new Error("PLAN_NOT_FOUND");
  }

  // A client can only have one ACTIVE assignment per plan type — completing
  // the previous one is a service-layer rule, not a DB constraint.
  await prisma.planAssignment.updateMany({
    where: { clientId: input.clientId, status: "ACTIVE", plan: { type: plan.type } },
    data: { status: "COMPLETED", endDate: new Date() },
  });

  const assignment = await prisma.planAssignment.create({
    data: {
      planId: plan.id,
      coachId,
      clientId: input.clientId,
      status: "ACTIVE",
      // The date the cycle counts from. A coach who wants day 1 on a Monday
      // assigns with that Monday; today is the sensible default.
      startDate: input.startDate ? parseDateKey(input.startDate) : new Date(),
    },
    include: { plan: true },
  });
  getLogger().info(
    { coachId, clientId: input.clientId, planId: plan.id, assignmentId: assignment.id },
    "createAssignment: plan assigned, any prior active assignment of the same type was completed",
  );
  notifyInBackground(async () => ({
    userIds: [input.clientId],
    notification: messages.planAssigned(await nameOf(coachId), plan.type, plan.title),
  }));
  return serializeAssignment(assignment);
}

/**
 * Takes a plan off a client. A status change, never a delete: CheckIn cascades
 * from the assignment, so deleting one would take the client's whole history
 * for that plan with it.
 */
export async function cancelAssignment(coachId: string, assignmentId: string) {
  const assignment = await prisma.planAssignment.findUnique({ where: { id: assignmentId } });
  if (!assignment) throw new Error("ASSIGNMENT_NOT_FOUND");

  const invite = await findAcceptedInvite(coachId, assignment.clientId);
  if (!invite || assignment.coachId !== coachId) {
    getLogger().warn({ coachId, assignmentId }, "cancelAssignment: rejected — not this coach's client");
    throw new Error("NOT_YOUR_CLIENT");
  }
  if (assignment.status !== "ACTIVE" && assignment.status !== "PAUSED") {
    getLogger().debug({ coachId, assignmentId, status: assignment.status }, "cancelAssignment: rejected — already finished");
    throw new Error("ASSIGNMENT_NOT_ACTIVE");
  }

  const updated = await prisma.planAssignment.update({
    where: { id: assignmentId },
    data: { status: "CANCELLED", endDate: new Date() },
    include: { plan: true },
  });
  getLogger().info({ coachId, assignmentId, clientId: assignment.clientId }, "cancelAssignment: plan removed from client");
  return serializeAssignment(updated);
}

/**
 * "Customise for this client": gives an active assignment its own copy of the
 * plan, so the coach can change it for this client without touching anyone
 * else on the original. The assignment is repointed at the copy rather than
 * replaced, and the copy keeps every item id, so the client's check-ins — and
 * their place in the cycle — carry straight on. Already a copy: returned as is.
 */
export async function customizeAssignment(coachId: string, assignmentId: string) {
  await assertCoachApproved(coachId);

  const assignment = await prisma.planAssignment.findUnique({ where: { id: assignmentId }, include: { plan: true } });
  if (!assignment) throw new Error("ASSIGNMENT_NOT_FOUND");

  const invite = await findAcceptedInvite(coachId, assignment.clientId);
  if (!invite || assignment.coachId !== coachId) {
    getLogger().warn({ coachId, assignmentId }, "customizeAssignment: rejected — not this coach's client");
    throw new Error("NOT_YOUR_CLIENT");
  }
  if (assignment.status !== "ACTIVE") {
    getLogger().debug({ coachId, assignmentId, status: assignment.status }, "customizeAssignment: rejected — not active");
    throw new Error("ASSIGNMENT_NOT_ACTIVE");
  }
  if (assignment.plan.customForClientId === assignment.clientId) return serializeAssignment(assignment);

  const source = assignment.plan;
  const updated = await prisma.$transaction(async (tx) => {
    const copy = await tx.plan.create({
      data: {
        type: source.type,
        // The client sees the title, so it stays the same; the coach's app marks it as theirs.
        title: source.title,
        description: source.description,
        content: source.content as Prisma.InputJsonValue,
        cycleLengthDays: source.cycleLengthDays,
        createdById: coachId,
        customForClientId: assignment.clientId,
      },
    });
    return tx.planAssignment.update({ where: { id: assignmentId }, data: { planId: copy.id }, include: { plan: true } });
  });
  getLogger().info(
    { coachId, assignmentId, clientId: assignment.clientId, sourcePlanId: source.id, copyPlanId: updated.planId },
    "customizeAssignment: plan copied for this client",
  );
  return serializeAssignment(updated);
}

export async function listClientAssignments(coachId: string, clientId: string) {
  const invite = await findAcceptedInvite(coachId, clientId);
  if (!invite) {
    getLogger().warn({ coachId, clientId }, "listClientAssignments: rejected — no accepted invite between this coach and client");
    throw new Error("NOT_YOUR_CLIENT");
  }

  const rows = await prisma.planAssignment.findMany({
    where: { clientId },
    include: { plan: true },
    orderBy: { assignedAt: "desc" },
  });
  return rows.map(serializeAssignment);
}

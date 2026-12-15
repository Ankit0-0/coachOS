import { MAX_CYCLE_LENGTH_DAYS, MIN_CYCLE_LENGTH_DAYS } from "../plan/content.js";
import type { DraftReply } from "./schemas.js";

/**
 * What the coach app's plan builder holds, so it loads without translation.
 * No item ids: the builder makes them on save, and ids minted here would
 * match nothing.
 */
export type PlanDraft = {
  type: "WORKOUT" | "DIET";
  title: string;
  focus: string;
  summary: string;
  difficulty: string;
  cycleLengthDays: number;
  days: {
    label: string;
    isRestDay: boolean;
    duration: string;
    calories: string;
    exercises: { name: string; note: string; sets: string; reps: string; rest: string }[];
    meals: { label: string }[];
  }[];
  /** Anything the extractor was unsure about, for the builder to show. */
  warnings: string[];
};

/** The plan schema's limits, so a saved draft never fails on length. */
const MAX_ITEMS_PER_DAY = 30;
const MAX_SETS = 20;
const MAX_WARNINGS = 10;

/** Whitespace collapsed, trimmed and cut to `max`. */
function clip(value: string, max: number): string {
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

/** "4", "4 sets" or "3-4" as a whole number of sets; empty when the file had none. */
function setsOf(value: string): string {
  const count = Number.parseInt(value.trim(), 10);
  return Number.isFinite(count) && count >= 1 ? String(Math.min(count, MAX_SETS)) : "";
}

function emptyDay(): PlanDraft["days"][number] {
  return { label: "", isRestDay: false, duration: "", calories: "", exercises: [], meals: [] };
}

/** The model's reply, tidied to what the builder and the plan schema accept. */
export function normalizeDraft(reply: DraftReply, type: PlanDraft["type"]): PlanDraft {
  const isWorkout = type === "WORKOUT";
  const asked = Math.round(reply.cycleLengthDays) || reply.days.length || MIN_CYCLE_LENGTH_DAYS;
  const cycleLengthDays = Math.min(MAX_CYCLE_LENGTH_DAYS, Math.max(MIN_CYCLE_LENGTH_DAYS, asked));
  const warnings: string[] = [];

  const days = reply.days.slice(0, cycleLengthDays).map((day) => {
    const exercises = isWorkout
      ? day.exercises
          .map((exercise) => ({
            name: clip(exercise.name, 200),
            note: clip(exercise.note, 500),
            sets: setsOf(exercise.sets),
            reps: clip(exercise.reps, 50),
            rest: clip(exercise.rest, 50),
          }))
          .filter((exercise) => exercise.name)
          .slice(0, MAX_ITEMS_PER_DAY)
      : [];
    const meals = isWorkout
      ? []
      : day.meals
          .map((meal) => ({ label: clip(meal.label, 200) }))
          .filter((meal) => meal.label)
          .slice(0, MAX_ITEMS_PER_DAY);
    return {
      label: clip(day.label, 80),
      // A rest day with exercises listed is a working day.
      isRestDay: isWorkout && day.isRestDay && exercises.length === 0,
      duration: isWorkout ? clip(day.duration, 50) : "",
      calories: isWorkout ? "" : clip(day.calories, 50),
      exercises,
      meals,
    };
  });

  if (reply.days.length > cycleLengthDays) {
    warnings.push(`Only the first ${cycleLengthDays} days of the file are here.`);
  }
  while (days.length < cycleLengthDays) days.push(emptyDay());

  const empty = days.filter((day) => !day.isRestDay && day.exercises.length === 0 && day.meals.length === 0).length;
  if (empty > 0) {
    warnings.push(`${empty} of the ${cycleLengthDays} days ${empty === 1 ? "has" : "have"} nothing in ${empty === 1 ? "it" : "them"} yet.`);
  }
  if (days.some((day) => day.exercises.some((exercise) => !exercise.sets))) {
    warnings.push("Some exercises have no sets in the file. They save as 1 set unless you change them.");
  }

  return {
    type,
    title: clip(reply.title, 150),
    focus: clip(reply.focus, 300),
    summary: clip(reply.summary, 500),
    difficulty: isWorkout ? clip(reply.difficulty, 50) : "",
    cycleLengthDays,
    days,
    // Ours first: they are facts about the draft, and the list is capped.
    warnings: [...warnings, ...reply.warnings.map((warning) => clip(warning, 200)).filter(Boolean)].slice(0, MAX_WARNINGS),
  };
}

/** Whether the draft holds anything worth opening the builder with. */
export function draftHasContent(draft: PlanDraft): boolean {
  return draft.days.some((day) => day.exercises.length > 0 || day.meals.length > 0);
}

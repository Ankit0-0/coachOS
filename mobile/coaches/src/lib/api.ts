import { Platform } from 'react-native';

import { contextForRequest, messageForStatus } from '@/lib/api-errors';
import type { Macros, MealItem, MealMacrosRow, NutritionDay, ParsedMealItem } from '@/lib/macros';
import type { PaymentStatus } from '@/lib/payment';
import { loadAccessToken } from '@/lib/token-storage';

export type Role = 'CLIENT' | 'COACH';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  /** False until they confirm they are 18 or older; the app holds them at that screen. */
  ageConfirmed: boolean;
  /** Whether they allowed AI features. */
  aiConsent: boolean;
}

export interface AuthPayload {
  user: AuthUser;
  accessToken: string;
}

/**
 * Resolve the backend base URL.
 * - Uses EXPO_PUBLIC_API_URL from the app's `.env` when provided.
 * - Falls back to a sensible local default per platform.
 * - On Android emulators, `localhost` / `127.0.0.1` point at the emulator
 *   itself, so they are rewritten to the host loopback alias `10.0.2.2`.
 */
export const API_BASE_URL = (() => {
  const configured = (process.env.EXPO_PUBLIC_API_URL ?? '').trim().replace(/\/+$/, '');
  const fallback =
    Platform.OS === 'android' ? 'http://10.0.2.2:4000/v1' : 'http://localhost:4000/v1';
  let base = configured || fallback;
  if (Platform.OS === 'android') {
    base = base.replace(/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?/, 'http://10.0.2.2$2');
  }
  return base;
})();

export class ApiError extends Error {
  readonly status: number;
  readonly payload: unknown;

  constructor(status: number, message: string, payload?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Attach the stored bearer token. Defaults to true. */
  auth?: boolean;
}

async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, auth = true } = options;

  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth) {
    const token = await loadAccessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    console.log(`[api] ${method} ${path} failed before a response`, error);
    throw new ApiError(0, messageForStatus(0, contextForRequest(method, path)));
  }

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    // Non-JSON response body — leave data null.
  }

  if (!response.ok) {
    // The status is for whoever is debugging; the person using the app gets
    // words chosen for this request (lib/api-errors.ts), never the number.
    console.log(`[api] ${method} ${path} failed with ${response.status}`, data);
    throw new ApiError(response.status, messageForStatus(response.status, contextForRequest(method, path)), data);
  }

  return data as T;
}

export const authApi = {
  signIn(input: { email: string; password: string }): Promise<AuthPayload> {
    return apiRequest<AuthPayload>('/auth/login', {
      method: 'POST',
      body: input,
      auth: false,
    });
  },

  /** `ageConfirmed` is the sign-up checkbox: "I'm 18 or older". */
  signUp(input: { name: string; email: string; password: string; ageConfirmed: true }): Promise<AuthPayload> {
    return apiRequest<AuthPayload>('/auth/register', {
      method: 'POST',
      body: { ...input, role: 'COACH' as Role },
      auth: false,
    });
  },

  forgotPassword(email: string): Promise<{ message: string }> {
    return apiRequest<{ message: string }>('/auth/forgot-password', {
      method: 'POST',
      body: { email },
      auth: false,
    });
  },

  resetPassword(input: { email: string; code: string; newPassword: string }): Promise<{ message: string }> {
    return apiRequest<{ message: string }>('/auth/reset-password', {
      method: 'POST',
      body: input,
      auth: false,
    });
  },

  signInWithGoogle(idToken: string): Promise<AuthPayload> {
    return apiRequest<AuthPayload>('/auth/google', {
      method: 'POST',
      // The role only applies when this sign-in creates the account.
      body: { idToken, role: 'COACH' as Role },
      auth: false,
    });
  },

  /**
   * `name` is Apple's one-time gift on the first sign-in; the token never carries it.
   * `authorizationCode` lets the server revoke Apple access on account deletion.
   */
  signInWithApple(identityToken: string, name?: string, authorizationCode?: string): Promise<AuthPayload> {
    return apiRequest<AuthPayload>('/auth/apple', {
      method: 'POST',
      body: {
        identityToken,
        role: 'COACH' as Role,
        ...(name ? { name } : {}),
        ...(authorizationCode ? { authorizationCode } : {}),
      },
      auth: false,
    });
  },
};

export const accountApi = {
  /** Deletes the signed-in account and all of its data, for good. */
  delete(): Promise<{ message: string }> {
    return apiRequest<{ message: string }>('/account', { method: 'DELETE' });
  },
};

export const pushTokenApi = {
  register(token: string, platform: 'IOS' | 'ANDROID'): Promise<{ message: string }> {
    return apiRequest<{ message: string }>('/push-tokens', { method: 'POST', body: { token, platform } });
  },

  unregister(token: string): Promise<{ message: string }> {
    return apiRequest<{ message: string }>('/push-tokens', { method: 'DELETE', body: { token } });
  },
};

/** Fetch the current user from the backend using the stored token. */
export async function fetchCurrentUser(): Promise<AuthUser> {
  const data = await apiRequest<{ user: AuthUser }>('/me');
  return data.user;
}

export const meApi = {
  /** "I'm 18 or older", for accounts made without the sign-up checkbox. */
  async confirmAge(): Promise<AuthUser> {
    const data = await apiRequest<{ user: AuthUser }>('/me/age-confirmation', { method: 'POST' });
    return data.user;
  },

  async setAiConsent(granted: boolean): Promise<AuthUser> {
    const data = await apiRequest<{ user: AuthUser }>('/me/ai-consent', { method: 'PUT', body: { granted } });
    return data.user;
  },
};

// ---------------------------------------------------------------------------
// Coach ↔ client invites
// ---------------------------------------------------------------------------

/** ENDED: the relationship happened and is over, because the client accepted another coach. */
export type InviteStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED' | 'ENDED';

/** A first subscription period, as the API takes it. Null anywhere means open-ended. */
export interface SubscriptionPeriodInput {
  subscriptionStartDate: string;
  subscriptionEndDate: string;
}

export interface InvitePerson {
  id: string;
  name: string;
  email: string;
  /** The client's photo as a signed URL. Only on an ACCEPTED invite; null when they have none. */
  avatarUrl?: string | null;
}

export interface CoachInvite {
  id: string;
  coachId: string;
  clientEmail: string;
  clientId: string | null;
  client?: InvitePerson;
  status: InviteStatus;
  /** Legacy length from before explicit dates; null on every invite sent since. */
  durationMonths: number | null;
  /** The first period the coach chose; null for an open-ended relationship. */
  subscriptionPeriod: { startDate: string; endDate: string } | null;
  /** Null when this client has no subscription record — an open-ended relationship. */
  subscriptionStatus: 'ACTIVE' | 'EXPIRED' | 'CANCELLED' | null;
  subscriptionEndDate: string | null;
  /** The last day (YYYY-MM-DD) the client ticked anything off on your plans; null if never or not a client yet. */
  lastCheckInDate: string | null;
  /** Why this client may need you today, most pressing first. Empty when all is well. */
  attention: AttentionReason[];
  createdAt: string;
  respondedAt: string | null;
}

/**
 * PAYMENT_TO_CONFIRM: they say they paid; check and mark it. PAYMENT_OVERDUE:
 * a fee still unpaid 3 days in. EXPIRED: their subscription ran out. QUIET: no check-in for 3+ days on an
 * active plan. NO_PLAN: nothing assigned. RENEWAL_DUE: the subscription ends
 * within a week.
 */
export type AttentionReason =
  | 'PAYMENT_TO_CONFIRM'
  | 'EXPIRED'
  | 'PAYMENT_OVERDUE'
  | 'QUIET'
  | 'NO_PLAN'
  | 'RENEWAL_DUE';

export const coachInviteApi = {
  list(status?: InviteStatus): Promise<CoachInvite[]> {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    return apiRequest<{ invites: CoachInvite[] }>(`/coach/invites${query}`).then(
      (data) => data.invites,
    );
  },

  /** `period` null is an open-ended relationship with no subscription record. */
  create(clientEmail: string, period: SubscriptionPeriodInput | null): Promise<CoachInvite> {
    return apiRequest<{ invite: CoachInvite }>('/coach/invites', {
      method: 'POST',
      body: { clientEmail, ...period },
    }).then((data) => data.invite);
  },

  /** Withdraws an invite the client hasn't answered yet. */
  cancel(inviteId: string): Promise<CoachInvite> {
    return apiRequest<{ invite: CoachInvite }>(`/coach/invites/${encodeURIComponent(inviteId)}/cancel`, {
      method: 'POST',
    }).then((data) => data.invite);
  },
};

// ---------------------------------------------------------------------------
// Sessions: one-off calls and weekly classes (the coach's calendar)
// ---------------------------------------------------------------------------

export type SessionRecurrence = 'NONE' | 'WEEKLY';

export interface SessionAttendee {
  id: string;
  name: string;
  email: string;
}

/** The rule: a one-off on `startDate`, or weekly on `daysOfWeek` (0 = Sunday). */
export interface CoachSession {
  id: string;
  title: string;
  recurrence: SessionRecurrence;
  daysOfWeek: number[];
  /** YYYY-MM-DD. */
  startDate: string;
  endDate: string | null;
  /** Minutes from midnight in `timeZone`: 8:00 am is 480. */
  startMinute: number;
  durationMinutes: number;
  timeZone: string;
  /** YYYY-MM-DD the series stopped from, or null while it runs. */
  cancelledAt: string | null;
  /** Clients the coach still coaches. */
  attendees: SessionAttendee[];
  createdAt: string;
  updatedAt: string;
}

/** One time a session happens. */
export interface SessionOccurrence {
  sessionId: string;
  /** The date the rule put it on: the key for cancelling or moving it. */
  originalDate: string;
  /** Where it lands, after any move. */
  date: string;
  /** ISO instants; show them in the device's local time. */
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  isMoved: boolean;
  session: { id: string; title: string; recurrence: SessionRecurrence };
  attendees: SessionAttendee[];
}

export interface SessionInput {
  title: string;
  recurrence: SessionRecurrence;
  daysOfWeek: number[];
  startDate: string;
  /** Weekly only; null is open-ended. */
  endDate?: string | null;
  startMinute: number;
  durationMinutes?: number;
  timeZone: string;
  clientIds: string[];
}

export interface OccurrenceOverride {
  overrideDate?: string;
  overrideMinute?: number;
  overrideDuration?: number;
}

const sessionPath = (sessionId: string) => `/coach/sessions/${encodeURIComponent(sessionId)}`;

export const sessionApi = {
  /** Occurrences between two dates (inclusive), with the rules behind them. */
  list(from: string, to: string): Promise<{ sessions: CoachSession[]; occurrences: SessionOccurrence[] }> {
    return apiRequest<{ sessions: CoachSession[]; occurrences: SessionOccurrence[] }>(
      `/coach/sessions?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    ).then((data) => ({ sessions: data.sessions, occurrences: data.occurrences }));
  },

  create(input: SessionInput): Promise<CoachSession> {
    return apiRequest<{ session: CoachSession }>('/coach/sessions', { method: 'POST', body: input }).then(
      (data) => data.session,
    );
  },

  /** `clientIds`, when sent, replaces the attendee list. */
  update(sessionId: string, input: Partial<SessionInput>): Promise<CoachSession> {
    return apiRequest<{ session: CoachSession }>(sessionPath(sessionId), { method: 'PATCH', body: input }).then(
      (data) => data.session,
    );
  },

  /** Only for a session that has never happened; otherwise end it. */
  remove(sessionId: string): Promise<void> {
    return apiRequest<void>(sessionPath(sessionId), { method: 'DELETE' });
  },

  /** Stops a series from `date` (local today); anything already started stays. */
  end(sessionId: string, date: string): Promise<CoachSession> {
    return apiRequest<{ session: CoachSession }>(`${sessionPath(sessionId)}/end`, {
      method: 'POST',
      body: { date },
    }).then((data) => data.session);
  },

  cancelOccurrence(sessionId: string, originalDate: string): Promise<CoachSession> {
    return apiRequest<{ session: CoachSession }>(
      `${sessionPath(sessionId)}/occurrences/${encodeURIComponent(originalDate)}/cancel`,
      { method: 'POST' },
    ).then((data) => data.session);
  },

  moveOccurrence(sessionId: string, originalDate: string, input: OccurrenceOverride): Promise<CoachSession> {
    return apiRequest<{ session: CoachSession }>(
      `${sessionPath(sessionId)}/occurrences/${encodeURIComponent(originalDate)}`,
      { method: 'PATCH', body: input },
    ).then((data) => data.session);
  },
};

// ---------------------------------------------------------------------------
// Coaching requests (clients asking to join, from Explore)
// ---------------------------------------------------------------------------

export interface CoachingRequest {
  id: string;
  coachId: string;
  clientId: string;
  client?: InvitePerson;
  /** Optional note the client wrote when asking. */
  message: string | null;
  status: InviteStatus;
  createdAt: string;
  respondedAt: string | null;
}

export const coachingRequestApi = {
  list(status: InviteStatus = 'PENDING'): Promise<CoachingRequest[]> {
    return apiRequest<{ requests: CoachingRequest[] }>(
      `/coach/coach-requests?status=${encodeURIComponent(status)}`,
    ).then((data) => data.requests);
  },

  /** Forms the coach–client relationship, exactly as an accepted invite would. */
  accept(requestId: string, period: SubscriptionPeriodInput | null): Promise<CoachingRequest> {
    return apiRequest<{ request: CoachingRequest }>(
      `/coach/coach-requests/${encodeURIComponent(requestId)}/accept`,
      { method: 'POST', body: { ...period } },
    ).then((data) => data.request);
  },

  decline(requestId: string): Promise<CoachingRequest> {
    return apiRequest<{ request: CoachingRequest }>(
      `/coach/coach-requests/${encodeURIComponent(requestId)}/decline`,
      { method: 'POST' },
    ).then((data) => data.request);
  },
};

// ---------------------------------------------------------------------------
// Image uploads
// ---------------------------------------------------------------------------

/** Must match the backend allowlist in features/upload/schemas.ts. Documents are for a plan import only. */
export type UploadContentType =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'application/pdf'
  | 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  | 'text/csv';

export type UploadPurpose = 'weight' | 'diet' | 'avatar' | 'plan-import';

export interface PresignedUpload {
  /** Valid for five minutes, and only for this one object and content type. */
  uploadUrl: string;
  /** What gets stored on the record. The API never returns raw keys on reads. */
  key: string;
}

export const uploadApi = {
  presign(input: { contentType: UploadContentType; purpose: UploadPurpose }): Promise<PresignedUpload> {
    // No key is sent: the server builds it under the caller's own id, so one
    // user can never aim an upload at another user's photo.
    return apiRequest<PresignedUpload>('/uploads/presign', { method: 'POST', body: input });
  },
};

// ---------------------------------------------------------------------------
// Coach profile
// ---------------------------------------------------------------------------

export type CoachApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface CoachProfile {
  id: string;
  name: string;
  email: string;
  role: Role;
  memberSince: string;
  /** Null only on accounts that predate the approval workflow. */
  approvalStatus: CoachApprovalStatus | null;
  /** A freshly signed URL, not the stored key. Null when there is no avatar. */
  avatarUrl: string | null;
  bio: string | null;
  specialties: string[];
  yearsExperience: number | null;
  phone: string | null;
  /** Whether clients can find this coach in Explore. Off until the coach opts in. */
  listedInExplore: boolean;
  /** Where clients pay you ("name@bank"); null until you add one. */
  upiId: string | null;
  /** Self-declared; Explore shows them "as listed by the coach". Optional: older servers leave them out. */
  certifications?: string[];
  languages?: string[];
  /** Whether clients can ask for an intro call from Explore. */
  acceptsCallRequests?: boolean;
}

export interface CoachProfileUpdate {
  name?: string;
  bio?: string;
  specialties?: string[];
  yearsExperience?: number | null;
  /** Digits only with the country code (see lib/phone). An empty string removes it. */
  phone?: string;
  /** An S3 key from uploadApi.presign. Null removes the avatar. */
  avatarKey?: string | null;
  listedInExplore?: boolean;
  /** Blank removes it. */
  upiId?: string;
  certifications?: string[];
  languages?: string[];
  acceptsCallRequests?: boolean;
}

export interface CoachReview {
  id: string;
  clientFirstName: string;
  rating: number;
  /** Only this coach sees it. */
  comment: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CoachReviews {
  /** Cut to one decimal, never rounded up; null with no ratings. */
  average: number | null;
  count: number;
  reviews: CoachReview[];
}

export const coachReviewApi = {
  list(): Promise<CoachReviews> {
    return apiRequest<CoachReviews>('/coach/profile/reviews');
  },
};

export const coachProfileApi = {
  get(): Promise<CoachProfile> {
    return apiRequest<{ profile: CoachProfile }>('/coach/profile').then((data) => data.profile);
  },

  update(input: CoachProfileUpdate): Promise<CoachProfile> {
    return apiRequest<{ profile: CoachProfile }>('/coach/profile', {
      method: 'PATCH',
      body: input,
    }).then((data) => data.profile);
  },
};

// ---------------------------------------------------------------------------
// Plans & assignments
// ---------------------------------------------------------------------------

export type PlanType = 'WORKOUT' | 'DIET';

export interface ExerciseContent {
  id: string;
  name: string;
  note: string;
  sets: number;
  /** Free text, e.g. "8-10" or "AMRAP". Absent on plans written before these fields existed. */
  reps?: string;
  /** Free text, e.g. "90s". Absent on older plans. */
  rest?: string;
}

/**
 * One day of a plan's rotating cycle. `content.days[dayIndex]` is what a client
 * does on a date; which index a date maps to is the backend's to work out
 * (`/coach/clients/:id/schedule`), never this app's.
 */
export interface WorkoutDayContent {
  dayIndex: number;
  label: string;
  isRestDay: boolean;
  duration: string;
  exercises: ExerciseContent[];
}

export interface WorkoutContent {
  focus: string;
  summary: string;
  difficulty: string;
  days: WorkoutDayContent[];
}

export interface MealContent {
  id: string;
  label: string;
  /** The meal's totals. Absent on meals no one worked out, and on every older plan. */
  macros?: Macros;
  /** The foods the totals were worked out from. Absent when the coach typed the totals. */
  items?: MealItem[];
}

export interface DietDayContent {
  dayIndex: number;
  label: string;
  calories: string;
  meals: MealContent[];
}

export interface DietContent {
  focus: string;
  summary: string;
  days: DietDayContent[];
}

export interface Plan {
  id: string;
  type: PlanType;
  title: string;
  description: string | null;
  content: WorkoutContent | DietContent;
  /** How many days the cycle rotates through, 1-31. Always matches `content.days.length`. */
  cycleLengthDays: number;
  isDefault: boolean;
  createdById: string | null;
  /** Set on your copy of a plan made for one client; it lives on that client's page, not in your library. */
  customForClientId: string | null;
  createdAt: string;
  updatedAt: string;
  /**
   * Clients on this plan right now. Only sent for the coach's own plans, and
   * only where the backend counted it — absent means "not asked", not "none".
   */
  activeAssignmentCount?: number;
}

/** CANCELLED: the coach removed it — not the same as the client finishing it. */
export type AssignmentStatus = 'ACTIVE' | 'COMPLETED' | 'PAUSED' | 'CANCELLED';

export interface PlanAssignment {
  id: string;
  planId: string;
  plan: Plan;
  coachId: string;
  clientId: string;
  status: AssignmentStatus;
  assignedAt: string;
  startDate: string | null;
  endDate: string | null;
}

export const planApi = {
  list(type: PlanType): Promise<{ own: Plan[]; defaults: Plan[] }> {
    return apiRequest<{ own: Plan[]; defaults: Plan[] }>(`/coach/plans?type=${type}`);
  },

  get(id: string): Promise<Plan> {
    return apiRequest<{ plan: Plan }>(`/coach/plans/${id}`).then((data) => data.plan);
  },

  create(input: {
    type: PlanType;
    title: string;
    description?: string;
    cycleLengthDays: number;
    content: WorkoutContent | DietContent;
  }): Promise<Plan> {
    return apiRequest<{ plan: Plan }>('/coach/plans', { method: 'POST', body: input }).then(
      (data) => data.plan,
    );
  },

  update(
    id: string,
    input: {
      title?: string;
      description?: string;
      /** Required whenever `content` is sent: the two have to agree. */
      cycleLengthDays?: number;
      content?: WorkoutContent | DietContent;
    },
  ): Promise<Plan> {
    return apiRequest<{ plan: Plan }>(`/coach/plans/${id}`, { method: 'PATCH', body: input }).then(
      (data) => data.plan,
    );
  },

  remove(id: string): Promise<void> {
    return apiRequest<void>(`/coach/plans/${id}`, { method: 'DELETE' });
  },
};

export const assignmentApi = {
  create(input: { clientId: string; planId: string; startDate?: string }): Promise<PlanAssignment> {
    return apiRequest<{ assignment: PlanAssignment }>('/coach/assignments', {
      method: 'POST',
      body: input,
    }).then((data) => data.assignment);
  },

  /** Takes the plan off the client. The assignment and its check-ins are kept. */
  cancel(assignmentId: string): Promise<PlanAssignment> {
    return apiRequest<{ assignment: PlanAssignment }>(`/coach/assignments/${encodeURIComponent(assignmentId)}`, {
      method: 'DELETE',
    }).then((data) => data.assignment);
  },

  /**
   * Gives this client their own copy of the plan, so editing it changes nothing
   * for anyone else. Returns the assignment, now on the copy.
   */
  customize(assignmentId: string): Promise<PlanAssignment> {
    return apiRequest<{ assignment: PlanAssignment }>(
      `/coach/assignments/${encodeURIComponent(assignmentId)}/customize`,
      { method: 'POST' },
    ).then((data) => data.assignment);
  },

  listForClient(clientId: string): Promise<PlanAssignment[]> {
    return apiRequest<{ assignments: PlanAssignment[] }>(
      `/coach/assignments?clientId=${encodeURIComponent(clientId)}`,
    ).then((data) => data.assignments);
  },
};

// ---------------------------------------------------------------------------
// Exercise and diet-item library
// ---------------------------------------------------------------------------

/**
 * An input aid for the plan editor. Plans store the chosen name as a plain
 * string, never a library id, so nothing here can change a saved plan.
 */

export type MuscleGroup =
  | 'CHEST'
  | 'UPPER_BACK'
  | 'LATS'
  | 'TRAPS'
  | 'SHOULDERS'
  | 'BICEPS'
  | 'TRICEPS'
  | 'FOREARMS'
  | 'QUADS'
  | 'HAMSTRINGS'
  | 'GLUTES'
  | 'CALVES'
  | 'CORE'
  | 'OBLIQUES'
  | 'FULL_BODY'
  | 'CARDIO';

export type TrainingDay =
  | 'PUSH'
  | 'PULL'
  | 'LEGS'
  | 'CHEST'
  | 'BACK'
  | 'SHOULDERS'
  | 'ARMS'
  | 'CORE'
  | 'CARDIO'
  | 'FULL_BODY';

export type MealType = 'BREAKFAST' | 'LUNCH' | 'SNACK' | 'DINNER' | 'PRE_WORKOUT' | 'POST_WORKOUT';

export interface LibraryExercise {
  id: string;
  name: string;
  primaryMuscles: MuscleGroup[];
  secondaryMuscles: MuscleGroup[];
  trainingDay: TrainingDay | null;
  /** Signed and short-lived; null when there is no image. */
  imageUrl: string | null;
  /** False for the coach's own entries. */
  isGlobal: boolean;
}

export interface LibraryDietItem {
  id: string;
  name: string;
  mealType: MealType | null;
  calories: number | null;
  proteinG: number | null;
  imageUrl: string | null;
  isGlobal: boolean;
}

/** A name from the coach's latest plans, with its library entry when there is one. */
export interface RecentLibraryName<T> {
  name: string;
  entry: T | null;
}

export interface LibrarySearch<T> {
  /** Best match first: the coach's own entries, then the closest names. */
  results: T[];
  /** Only filled for a blank search with no filter. */
  recent: RecentLibraryName<T>[];
}

/** Blank values are left out rather than sent empty. */
function libraryQuery(params: Record<string, string | null | undefined>): string {
  const pairs = Object.entries(params).filter((pair): pair is [string, string] => Boolean(pair[1]?.trim()));
  return pairs.length > 0 ? `?${queryString(Object.fromEntries(pairs))}` : '';
}

export const exerciseLibraryApi = {
  search(params: { q?: string; trainingDay?: TrainingDay | null }): Promise<LibrarySearch<LibraryExercise>> {
    return apiRequest<{ exercises: LibraryExercise[]; recent: { name: string; exercise: LibraryExercise | null }[] }>(
      `/coach/exercises${libraryQuery(params)}`,
    ).then((data) => ({
      results: data.exercises,
      recent: data.recent.map((item) => ({ name: item.name, entry: item.exercise })),
    }));
  },

  /** Adds a name to the coach's own list. 409 when it is already in their library. */
  create(input: { name: string }): Promise<LibraryExercise> {
    return apiRequest<{ exercise: LibraryExercise }>('/coach/exercises', { method: 'POST', body: input }).then(
      (data) => data.exercise,
    );
  },
};

export const dietItemLibraryApi = {
  search(params: { q?: string; mealType?: MealType | null }): Promise<LibrarySearch<LibraryDietItem>> {
    return apiRequest<{ dietItems: LibraryDietItem[]; recent: { name: string; dietItem: LibraryDietItem | null }[] }>(
      `/coach/diet-items${libraryQuery(params)}`,
    ).then((data) => ({
      results: data.dietItems,
      recent: data.recent.map((item) => ({ name: item.name, entry: item.dietItem })),
    }));
  },

  create(input: { name: string }): Promise<LibraryDietItem> {
    return apiRequest<{ dietItem: LibraryDietItem }>('/coach/diet-items', { method: 'POST', body: input }).then(
      (data) => data.dietItem,
    );
  },
};

// ---------------------------------------------------------------------------
// Coach-scoped reads of a client's own data
// ---------------------------------------------------------------------------

/** One set as performed. Either number may be missing: bodyweight work has no weight. */
export interface SetLog {
  weightKg: number | null;
  reps: number | null;
}

/** One day's sets of one exercise. */
export interface ExerciseSession {
  date: string;
  sets: SetLog[];
  /** The heaviest set that day; null when no set had a number. */
  topSet: SetLog | null;
  volumeKg: number;
}

/** Everything a client lifted on one exercise (matched by name), oldest session first. */
export interface ExerciseHistory {
  name: string;
  sessions: ExerciseSession[];
  best: (SetLog & { date: string }) | null;
}

export interface CheckIn {
  id: string;
  assignmentId: string;
  date: string;
  completedItemIds: string[];
  notes: string | null;
  /** { [itemId]: comment } — what the client wrote to you about one set or meal. */
  itemNotes: Record<string, string> | null;
  /** { [setId]: { weightKg, reps } } — what the client actually lifted; null when nothing was logged. */
  setLogs: Record<string, SetLog> | null;
  /**
   * { [itemId]: signedUrl } for the client's meal photos. Read-only here —
   * coaches never upload against a client's own records.
   */
  photoUrls: Record<string, string> | null;
  /** What each eaten meal came to, where it was worked out. Absent before meal macros existed. */
  mealMacros?: MealMacrosRow[];
  createdAt: string;
}

export interface WeightEntry {
  id: string;
  clientId: string;
  date: string;
  weightKg: number;
  /** A freshly signed URL, not the stored key. Expires in about an hour. */
  photoUrl: string | null;
  createdAt: string;
}

export interface ClientProfile {
  name: string;
  email: string;
  /** A freshly signed URL for the client's own avatar, or null. */
  avatarUrl: string | null;
  heightCm: number | null;
  /** Self-reported starting weight; the tracked history is WeightEntry. */
  weightKg: number | null;
  goals: string | null;
  /** Null until the client answers. */
  dietPreference: 'VEGETARIAN' | 'NON_VEGETARIAN' | null;
  /** Digits only with the country code. Empty or null when the client hasn't added one. */
  phone: string | null;
  onboardedAt: string | null;
  /** Latest logged weight and the mean of the 7 days ending on it; null with none logged. Absent on an older API. */
  weightSummary?: { latest: { weightKg: number; date: string }; sevenDayAverageKg: number } | null;
  /** Why the roster flags this client, most pressing first. Absent on an older API. */
  attention?: AttentionReason[];
  /** Null when there is no subscription on record. Absent on an older API. */
  subscriptionStatus?: SubscriptionStatus | null;
}

/** One photo in a client's gallery. */
export interface ClientPhoto {
  /** Stable across pages and refreshes. */
  id: string;
  kind: 'physique' | 'meal';
  date: string;
  /** A freshly signed URL, good for about an hour. */
  url: string;
  /** "62 kg" for a physique update, the meal's name for a meal photo. */
  title: string;
}

export type ClientPhotoKind = 'all' | 'physique' | 'meal';

function queryString(params: Record<string, string>): string {
  return Object.entries(params)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');
}

export const coachClientApi = {
  /** Removes the client from your roster: plans and subscription end, their history stays. */
  end(clientId: string): Promise<void> {
    return apiRequest<void>(`/coach/clients/${encodeURIComponent(clientId)}/end`, { method: 'POST' });
  },

  /** Omit `assignmentId` to get every check-in in the range, across all assignments. */
  listCheckIns(
    clientId: string,
    params: { assignmentId?: string; from: string; to: string },
  ): Promise<CheckIn[]> {
    return apiRequest<{ checkIns: CheckIn[] }>(
      `/coach/clients/${encodeURIComponent(clientId)}/checkins?${queryString(params)}`,
    ).then((data) => data.checkIns);
  },

  listWeights(clientId: string, params: { from: string; to: string }): Promise<WeightEntry[]> {
    return apiRequest<{ weightEntries: WeightEntry[] }>(
      `/coach/clients/${encodeURIComponent(clientId)}/weight?${queryString(params)}`,
    ).then((data) => data.weightEntries);
  },

  /** What the client lifted, per exercise, between two dates; most recently trained first. */
  exerciseProgress(clientId: string, params: { from: string; to: string }): Promise<ExerciseHistory[]> {
    return apiRequest<{ exercises: ExerciseHistory[] }>(
      `/coach/clients/${encodeURIComponent(clientId)}/exercise-progress?${queryString(params)}`,
    ).then((data) => data.exercises);
  },

  getProfile(clientId: string): Promise<ClientProfile> {
    return apiRequest<{ profile: ClientProfile }>(
      `/coach/clients/${encodeURIComponent(clientId)}/profile`,
    ).then((data) => data.profile);
  },

  /** A page of the client's photos, newest first. Pass the last page's `nextCursor` as `before`. */
  listPhotos(
    clientId: string,
    params: { kind: ClientPhotoKind; before?: string; limit?: number },
  ): Promise<{ photos: ClientPhoto[]; nextCursor: string | null }> {
    const query: Record<string, string> = { kind: params.kind };
    if (params.before) query.before = params.before;
    if (params.limit) query.limit = String(params.limit);
    return apiRequest<{ photos: ClientPhoto[]; nextCursor: string | null }>(
      `/coach/clients/${encodeURIComponent(clientId)}/photos?${queryString(query)}`,
    ).then((data) => ({ photos: data.photos, nextCursor: data.nextCursor }));
  },

  /** What the client is scheduled to do on each date in the range, one entry per active plan. */
  listSchedule(clientId: string, params: { from: string; to: string }): Promise<ScheduleEntry[]> {
    return apiRequest<{ schedule: ScheduleEntry[] }>(
      `/coach/clients/${encodeURIComponent(clientId)}/schedule?${queryString(params)}`,
    ).then((data) => data.schedule);
  },
};

/** One plan on one date, with the cycle already resolved by the backend. */
export interface ScheduleEntry {
  date: string;
  assignmentId: string;
  planId: string;
  type: PlanType;
  title: string;
  dayIndex: number;
  cycleLengthDays: number;
  label: string;
  isRestDay: boolean;
  itemCount: number;
  itemIds: string[];
  /** That day of the plan. Null only if the plan's content is unreadable. */
  content: WorkoutDayContent | DietDayContent | null;
}

// ---------------------------------------------------------------------------
// Subscriptions
// ---------------------------------------------------------------------------

export type SubscriptionStatus = 'ACTIVE' | 'EXPIRED' | 'CANCELLED';

export type { PaymentStatus };

export interface Subscription {
  id: string;
  coachId: string;
  clientId: string;
  startDate: string;
  endDate: string;
  /** Computed at read time, so a lapsed period reports EXPIRED on its own. */
  status: SubscriptionStatus;
  /** What the row literally stores, which can lag behind `status`. */
  storedStatus: SubscriptionStatus;
  daysRemaining: number;
  notes: string | null;
  /** The fee in whole rupees; null when none is set. */
  amountInr: number | null;
  paymentStatus: PaymentStatus;
  paidAt: string | null;
  clientReportedPaidAt: string | null;
  /** The UPI reference the client gave when they said they paid. */
  paymentReference: string | null;
  /** Set once paid. */
  receiptNumber: string | null;
  createdAt: string;
  updatedAt: string;
}

export const subscriptionApi = {
  list(clientId: string): Promise<Subscription[]> {
    return apiRequest<{ subscriptions: Subscription[] }>(
      `/coach/clients/${encodeURIComponent(clientId)}/subscriptions`,
    ).then((data) => data.subscriptions);
  },

  create(
    clientId: string,
    input: { startDate: string; endDate: string; notes?: string; amountInr?: number | null; alreadyPaid?: boolean },
  ): Promise<Subscription> {
    return apiRequest<{ subscription: Subscription }>(
      `/coach/clients/${encodeURIComponent(clientId)}/subscriptions`,
      { method: 'POST', body: input },
    ).then((data) => data.subscription);
  },

  update(
    clientId: string,
    subscriptionId: string,
    input: {
      startDate?: string;
      endDate?: string;
      status?: SubscriptionStatus;
      notes?: string;
      amountInr?: number | null;
      alreadyPaid?: boolean;
    },
  ): Promise<Subscription> {
    return apiRequest<{ subscription: Subscription }>(
      `/coach/clients/${encodeURIComponent(clientId)}/subscriptions/${encodeURIComponent(subscriptionId)}`,
      { method: 'PATCH', body: input },
    ).then((data) => data.subscription);
  },

  /** Marks the period's fee received (paid: true), or takes that back. */
  setPayment(clientId: string, subscriptionId: string, paid: boolean): Promise<Subscription> {
    return apiRequest<{ subscription: Subscription }>(
      `/coach/clients/${encodeURIComponent(clientId)}/subscriptions/${encodeURIComponent(subscriptionId)}/payment`,
      { method: 'POST', body: { paid } },
    ).then((data) => data.subscription);
  },
};

// ---------------------------------------------------------------------------
// Nutrition
// ---------------------------------------------------------------------------

/** One meal label worked out: its foods, and the totals of those the table knew. */
export interface ParsedMeal {
  label: string;
  items: ParsedMealItem[];
  /** Null when the table knew none of the foods. */
  macros: Macros | null;
  /** False when any food needs a number. */
  complete: boolean;
}

export const nutritionApi = {
  /** Meal labels to foods and totals, from the food table. Saves nothing. */
  parseMeals(labels: string[]): Promise<ParsedMeal[]> {
    return apiRequest<{ meals: ParsedMeal[] }>('/coach/nutrition/parse-meals', {
      method: 'POST',
      body: { labels },
    }).then((data) => data.meals);
  },

  /** A client's diet day: targets, what was eaten, per meal. Null when no diet plan covered the date. */
  day(params: { clientId: string; date: string; assignmentId?: string }): Promise<NutritionDay | null> {
    return apiRequest<{ day: NutritionDay | null }>(`/coach/nutrition/day?${queryString(params)}`).then(
      (data) => data.day,
    );
  },

  /** Your own numbers for one meal the client logged. Final: later photo estimates leave them alone. */
  setMacros(checkInId: string, mealItemId: string, macros: Macros): Promise<MealMacrosRow> {
    return apiRequest<{ mealMacros: MealMacrosRow }>(
      `/coach/nutrition/${encodeURIComponent(checkInId)}/${encodeURIComponent(mealItemId)}`,
      { method: 'PATCH', body: macros },
    ).then((data) => data.mealMacros);
  },
};

// ---------------------------------------------------------------------------
// Plan import
// ---------------------------------------------------------------------------

/** A plan read from a coach's file, in the plan builder's own shape. No ids: the builder makes them on save. */
export interface PlanDraft {
  type: PlanType;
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
  /** What the reader was unsure of, for the coach to check. */
  warnings: string[];
}

export const planImportApi = {
  /** Reads an uploaded plan file (purpose `plan-import`) into a draft. Saves nothing, and the file is deleted. */
  read(key: string, type: PlanType): Promise<PlanDraft> {
    return apiRequest<{ draft: PlanDraft }>('/coach/plan-imports', { method: 'POST', body: { key, type } }).then(
      (data) => data.draft,
    );
  },
};

// ---------------------------------------------------------------------------
// Intro call requests
// ---------------------------------------------------------------------------

export type CallRequestStatus = 'PENDING' | 'CONFIRMED' | 'DECLINED' | 'DONE' | 'CANCELLED';

export interface CoachCallRequest {
  id: string;
  client: { id: string; name: string; avatarUrl: string | null };
  /** YYYY-MM-DD, the day the client picked. */
  date: string;
  message: string;
  /** +91XXXXXXXXXX: shared with this coach only. */
  phone: string;
  status: CallRequestStatus;
  createdAt: string;
  respondedAt: string | null;
}

export const callRequestApi = {
  /** Requests for days in [from, to] (at most 92 days), cancelled ones left out. */
  list(from: string, to: string): Promise<CoachCallRequest[]> {
    const query = `?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
    return apiRequest<{ callRequests: CoachCallRequest[] }>(`/coach/call-requests${query}`).then((data) => data.callRequests);
  },

  update(id: string, status: 'CONFIRMED' | 'DECLINED' | 'DONE'): Promise<CoachCallRequest> {
    return apiRequest<{ callRequest: CoachCallRequest }>(`/coach/call-requests/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { status },
    }).then((data) => data.callRequest);
  },
};

// ---------------------------------------------------------------------------
// Notification inbox
// ---------------------------------------------------------------------------

export interface InboxItem {
  id: string;
  title: string;
  body: string;
  /** A route in this app, as on the push. */
  url: string | null;
  createdAt: string;
  readAt: string | null;
}

export interface InboxPage {
  items: InboxItem[];
  hasMore: boolean;
  unreadCount: number;
}

export const inboxApi = {
  /** Newest first; `before` is the last shown item's createdAt. */
  list(before?: string): Promise<InboxPage> {
    const query = before ? `?before=${encodeURIComponent(before)}` : '';
    return apiRequest<InboxPage>(`/me/inbox${query}`);
  },

  unreadCount(): Promise<number> {
    return apiRequest<{ unreadCount: number }>('/me/inbox/unread-count').then((data) => data.unreadCount);
  },

  /** The given items, or all of them. */
  markRead(ids?: string[]): Promise<{ marked: number; unreadCount: number }> {
    return apiRequest<{ marked: number; unreadCount: number }>('/me/inbox/read', {
      method: 'POST',
      body: ids ? { ids } : {},
    });
  },
};

import { Platform } from 'react-native';

import { contextForRequest, messageForStatus } from '@/lib/api-errors';
import type { MacroBreakdownRow, MealMacrosRow, NutritionDay } from '@/lib/macros';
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
      body: { ...input, role: 'CLIENT' as Role },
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
      body: { idToken, role: 'CLIENT' as Role },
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
        role: 'CLIENT' as Role,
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
// Image uploads
// ---------------------------------------------------------------------------

/** Must match the backend allowlist in features/upload/schemas.ts. */
export type UploadContentType = 'image/jpeg' | 'image/png' | 'image/webp';

export type UploadPurpose = 'weight' | 'diet' | 'avatar';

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
// Tracking
// ---------------------------------------------------------------------------

export type PlanType = 'WORKOUT' | 'DIET';

export interface TrackingAssignment {
  id: string;
  planId: string;
  type: PlanType;
  title: string;
  /** Cycle-shaped: `{ focus, summary, days: [...] }`. Which day applies today comes from the schedule. */
  content: Record<string, unknown>;
  cycleLengthDays: number;
  /** The date the cycle counts from, YYYY-MM-DD. */
  startDate: string;
}

/**
 * What the client is scheduled to do on one date, for one plan. The backend
 * resolves the rotation — the app never works out which day of a cycle a date
 * lands on.
 */
export interface ScheduleEntry {
  date: string;
  assignmentId: string;
  planId: string;
  type: PlanType;
  title: string;
  /** 0-based, with the cycle length beside it, so a screen can say "Day 3 of 7". */
  dayIndex: number;
  cycleLengthDays: number;
  label: string;
  isRestDay: boolean;
  /** Sets for a workout day, meals for a diet day: the denominator for that date. */
  itemCount: number;
  itemIds: string[];
  /** That day of the plan, ready to render. Null if the plan has no such day. */
  content: Record<string, unknown> | null;
}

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

/** Everything lifted on one exercise (matched by name), oldest session first. */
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
  /** { [itemId]: comment } — the client's note to their coach on one set or meal. */
  itemNotes: Record<string, string> | null;
  /** { [setId]: { weightKg, reps } } — what was actually lifted; null when nothing was logged. */
  setLogs: Record<string, SetLog> | null;
  /**
   * { [itemId]: signedUrl }, one per plan item that has a photo. Signed on
   * every read and valid for about an hour — never store or cache these.
   */
  photoUrls: Record<string, string> | null;
  /** What each meal came to, where a photo estimate or the coach set it. Absent from older servers. */
  mealMacros?: MealMacrosRow[];
}

export interface WeightEntry {
  id: string;
  clientId: string;
  date: string;
  weightKg: number;
  /** A freshly signed URL, not the stored key. Expires in about an hour. */
  photoUrl: string | null;
}

function queryString(params: Record<string, string>): string {
  return Object.entries(params)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');
}

// ---------------------------------------------------------------------------
// Coach ↔ client invites
// ---------------------------------------------------------------------------

/** ENDED: the relationship happened and is over, because the client accepted another coach. */
export type InviteStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED' | 'ENDED';

/** The coach a client is with now, sent wherever accepting someone else would replace them. */
export interface CurrentCoach {
  id: string;
  name: string;
  hasActivePlan: boolean;
}

export interface InvitePerson {
  id: string;
  name: string;
  email: string;
  /**
   * The coach's number, digits only with the country code. Present only on an
   * ACCEPTED invite, and null when the coach hasn't added one.
   */
  phone?: string | null;
  /** The coach's photo as a signed URL. Present only on an ACCEPTED invite; null without a photo. */
  avatarUrl?: string | null;
  /** The coach's profile, for the Your Coach page. Present only on an ACCEPTED invite. */
  bio?: string | null;
  specialties?: string[];
  yearsExperience?: number | null;
}

export interface ClientInvite {
  id: string;
  coachId: string;
  coach?: InvitePerson;
  clientEmail: string;
  clientId: string | null;
  status: InviteStatus;
  createdAt: string;
  respondedAt: string | null;
  /**
   * On a pending invite: the coach accepting it would replace, so the app can
   * warn by name first. Null when the client has no coach.
   */
  currentCoach: CurrentCoach | null;
}

// ---------------------------------------------------------------------------
// Client profile
// ---------------------------------------------------------------------------

export type DietPreference = 'VEGETARIAN' | 'NON_VEGETARIAN';

export interface ClientProfile {
  id: string;
  name: string;
  email: string;
  role: Role;
  memberSince: string;
  /** A freshly signed URL, not the stored key. Null when there is no avatar. */
  avatarUrl: string | null;
  heightCm: number | null;
  /** Self-reported. Separate from WeightEntry, which is the tracked history. */
  weightKg: number | null;
  goals: string | null;
  /** Null until answered. */
  dietPreference: DietPreference | null;
  /** Digits only with the country code, e.g. 919876543210. Empty or null when not added. */
  phone: string | null;
}

export interface ClientProfileUpdate {
  name?: string;
  heightCm?: number | null;
  weightKg?: number | null;
  goals?: string;
  dietPreference?: DietPreference | null;
  /** Digits only with the country code (see lib/phone). An empty string removes it. */
  phone?: string;
  /** An S3 key from uploadApi.presign. Null removes the avatar. */
  avatarKey?: string | null;
}

export const clientProfileApi = {
  get(): Promise<ClientProfile> {
    return apiRequest<{ profile: ClientProfile }>('/client/profile').then((data) => data.profile);
  },

  update(input: ClientProfileUpdate): Promise<ClientProfile> {
    return apiRequest<{ profile: ClientProfile }>('/client/profile', {
      method: 'PATCH',
      body: input,
    }).then((data) => data.profile);
  },
};

export const clientInviteApi = {
  list(status?: InviteStatus): Promise<ClientInvite[]> {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    return apiRequest<{ invites: ClientInvite[] }>(`/client/invites${query}`).then(
      (data) => data.invites,
    );
  },

  accept(inviteId: string): Promise<ClientInvite> {
    return apiRequest<{ invite: ClientInvite }>(`/client/invites/${inviteId}/accept`, {
      method: 'POST',
    }).then((data) => data.invite);
  },

  decline(inviteId: string): Promise<ClientInvite> {
    return apiRequest<{ invite: ClientInvite }>(`/client/invites/${inviteId}/decline`, {
      method: 'POST',
    }).then((data) => data.invite);
  },
};

export const trackingApi = {
  listAssignments(): Promise<TrackingAssignment[]> {
    return apiRequest<{ assignments: TrackingAssignment[] }>('/tracking/assignments').then(
      (data) => data.assignments,
    );
  },

  saveCheckIn(input: {
    assignmentId: string;
    date: string;
    completedItemIds: string[];
    notes?: string;
    /**
     * Merged into the stored map per item, so send only what changed. Omit it
     * to leave photos alone; a null value removes that one item's photo.
     */
    photoKeys?: Record<string, string | null> | null;
    /** Merged per item like photoKeys; an empty or null comment removes that item's note. */
    itemNotes?: Record<string, string | null>;
    /** Merged per set like itemNotes; null removes that set's numbers. */
    setLogs?: Record<string, SetLog | null>;
  }): Promise<CheckIn> {
    return apiRequest<{ checkIn: CheckIn }>('/tracking/checkin', {
      method: 'POST',
      body: input,
    }).then((data) => data.checkIn);
  },

  listCheckIns(params: { assignmentId: string; from: string; to: string }): Promise<CheckIn[]> {
    return apiRequest<{ checkIns: CheckIn[] }>(`/tracking/checkin?${queryString(params)}`).then(
      (data) => data.checkIns,
    );
  },

  /** What you lifted, per exercise, between two dates — for "last time" and your progress. */
  exerciseHistory(params: { from: string; to: string }): Promise<ExerciseHistory[]> {
    return apiRequest<{ exercises: ExerciseHistory[] }>(`/tracking/exercise-history?${queryString(params)}`).then(
      (data) => data.exercises,
    );
  },

  saveWeight(input: { date: string; weightKg: number; photoKey?: string | null }): Promise<WeightEntry> {
    return apiRequest<{ weightEntry: WeightEntry }>('/tracking/weight', {
      method: 'POST',
      body: input,
    }).then((data) => data.weightEntry);
  },

  listWeights(params: { from: string; to: string }): Promise<WeightEntry[]> {
    return apiRequest<{ weightEntries: WeightEntry[] }>(`/tracking/weight?${queryString(params)}`).then(
      (data) => data.weightEntries,
    );
  },
};

// ---------------------------------------------------------------------------
// Explore: coach directory and coaching requests
// ---------------------------------------------------------------------------

/**
 * Where you stand with a coach. The directory reports it, so the profile screen
 * shows the one action that fits and never has to decode a 409.
 */
export type ExploreRelationship = 'COACHING' | 'INVITED' | 'REQUESTED' | 'NONE';

/** A coach who opted in to Explore and is approved. Never includes contact details. */
export interface DirectoryCoach {
  id: string;
  name: string;
  bio: string | null;
  specialties: string[];
  yearsExperience: number | null;
  /** A freshly signed URL, not the stored key. Null when there is no avatar. */
  avatarUrl: string | null;
  /** Clients whose relationship is still running: a current subscription, or none (open-ended). */
  activeClientCount: number;
  /** Every client the coach has ever accepted. */
  totalClientCount: number;
  relationship: ExploreRelationship;
  /** Set when `relationship` is REQUESTED, so the request can be cancelled. */
  pendingRequestId: string | null;
  /** Null under 3 real ratings: the app says "New coach" instead. */
  rating: CoachRating | null;
  reviewCount: number;
  /** Self-declared by the coach. */
  certifications: string[];
  languages: string[];
  acceptsCallRequests: boolean;
  badges: CoachBadge[];
  /**
   * Detail only: the coach this one would replace if they accept a request,
   * so the app can warn before it's sent. Null when there's no one.
   */
  currentCoach?: CurrentCoach | null;
  /** Detail only: this client's pending or confirmed call with the coach, still ahead. */
  openCallRequest?: OpenCallRequest | null;
}

/** Average to one decimal (never rounded up) and how many ratings it's from. */
export interface CoachRating {
  average: number;
  count: number;
}

export type CoachBadge = 'TOP_RATED' | 'CERTIFIED' | 'NEW_COACH' | 'FREE_CALL';

export type CallRequestStatus = 'PENDING' | 'CONFIRMED' | 'DECLINED' | 'DONE' | 'CANCELLED';

export interface OpenCallRequest {
  id: string;
  date: string;
  status: CallRequestStatus;
}

export interface ClientCallRequest {
  id: string;
  coachId: string;
  coach: { id: string; name: string };
  /** YYYY-MM-DD. */
  date: string;
  message: string;
  /** +91XXXXXXXXXX: shown only to this coach. */
  phone: string;
  status: CallRequestStatus;
  createdAt: string;
  respondedAt: string | null;
}

export const callRequestApi = {
  create(input: { coachId: string; date: string; message: string; phone: string; savePhone?: boolean }): Promise<ClientCallRequest> {
    return apiRequest<{ callRequest: ClientCallRequest }>('/client/call-requests', { method: 'POST', body: input }).then(
      (data) => data.callRequest,
    );
  },

  /** The last 30 days and everything ahead, soonest first. */
  list(): Promise<ClientCallRequest[]> {
    return apiRequest<{ callRequests: ClientCallRequest[] }>('/client/call-requests').then((data) => data.callRequests);
  },

  cancel(id: string): Promise<ClientCallRequest> {
    return apiRequest<{ callRequest: ClientCallRequest }>(`/client/call-requests/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }).then((data) => data.callRequest);
  },
};

export interface OwnReview {
  rating: number;
  /** Seen only by the coach. */
  comment: string | null;
  createdAt: string;
  updatedAt: string;
}

export const reviewApi = {
  get(coachId: string): Promise<{ review: OwnReview | null; canReview: boolean }> {
    return apiRequest<{ review: OwnReview | null; canReview: boolean }>(`/client/coaches/${encodeURIComponent(coachId)}/review`);
  },

  save(coachId: string, input: { rating: number; comment?: string }): Promise<OwnReview> {
    return apiRequest<{ review: OwnReview }>(`/client/coaches/${encodeURIComponent(coachId)}/review`, {
      method: 'PUT',
      body: input,
    }).then((data) => data.review);
  },
};

export interface CoachRequest {
  id: string;
  coachId: string;
  clientId: string;
  coach?: { id: string; name: string };
  message: string | null;
  status: InviteStatus;
  createdAt: string;
  respondedAt: string | null;
}

export const exploreApi = {
  listCoaches(): Promise<DirectoryCoach[]> {
    return apiRequest<{ coaches: DirectoryCoach[] }>('/client/coaches').then((data) => data.coaches);
  },

  getCoach(coachId: string): Promise<DirectoryCoach> {
    return apiRequest<{ coach: DirectoryCoach }>(`/client/coaches/${encodeURIComponent(coachId)}`).then(
      (data) => data.coach,
    );
  },
};

export const coachRequestApi = {
  create(input: { coachId: string; message?: string }): Promise<CoachRequest> {
    return apiRequest<{ request: CoachRequest }>('/client/coach-requests', {
      method: 'POST',
      body: input,
    }).then((data) => data.request);
  },

  list(status?: InviteStatus): Promise<CoachRequest[]> {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    return apiRequest<{ requests: CoachRequest[] }>(`/client/coach-requests${query}`).then(
      (data) => data.requests,
    );
  },

  cancel(requestId: string): Promise<CoachRequest> {
    return apiRequest<{ request: CoachRequest }>(
      `/client/coach-requests/${encodeURIComponent(requestId)}/cancel`,
      { method: 'POST' },
    ).then((data) => data.request);
  },
};

// ---------------------------------------------------------------------------
// Subscription
// ---------------------------------------------------------------------------

export type SubscriptionStatus = 'ACTIVE' | 'EXPIRED' | 'CANCELLED';

export interface ClientSubscription {
  id: string;
  coachId: string;
  clientId: string;
  startDate: string;
  endDate: string;
  status: SubscriptionStatus;
  storedStatus: SubscriptionStatus;
  daysRemaining: number;
  notes: string | null;
  /** The fee in whole rupees; null when your coach hasn't set one. */
  amountInr: number | null;
  paymentStatus: PaymentStatus;
  paidAt: string | null;
  clientReportedPaidAt: string | null;
  paymentReference: string | null;
  /** Set once your coach confirms the payment. */
  receiptNumber: string | null;
  /** `upiId` is where to pay; null when your coach hasn't added one. */
  coach: { id: string; name: string; email: string; upiId: string | null };
}

export type EstimatedMeal = MealMacrosRow & { breakdown: MacroBreakdownRow[] | null };

export const nutritionApi = {
  /** The day's targets from the plan, and what was eaten. */
  day(params: { assignmentId: string; date: string }): Promise<NutritionDay> {
    return apiRequest<{ day: NutritionDay }>(`/client/nutrition/day?${queryString(params)}`).then((data) => data.day);
  },

  /** Works one meal out from the photo already saved on the day's check-in. */
  estimate(input: { assignmentId: string; date: string; mealItemId: string }): Promise<EstimatedMeal> {
    return apiRequest<{ mealMacros: EstimatedMeal }>('/client/nutrition/estimate', {
      method: 'POST',
      body: input,
    }).then((data) => data.mealMacros);
  },
};

export const scheduleApi = {
  /** Every active plan's day for each date in the range, inclusive. */
  list(params: { from: string; to: string }): Promise<ScheduleEntry[]> {
    return apiRequest<{ schedule: ScheduleEntry[] }>(`/client/schedule?${queryString(params)}`).then(
      (data) => data.schedule,
    );
  },
};

export const clientSubscriptionApi = {
  /** Null when the relationship is open-ended — a normal state, not an error. */
  get(): Promise<ClientSubscription | null> {
    return apiRequest<{ subscription: ClientSubscription | null }>('/client/subscription').then(
      (data) => data.subscription,
    );
  },

  /** Tells your coach you've paid this period's fee; they confirm it once they see the money. */
  reportPaid(subscriptionId: string, reference?: string): Promise<ClientSubscription> {
    return apiRequest<{ subscription: ClientSubscription }>(
      `/client/subscription/${encodeURIComponent(subscriptionId)}/report-paid`,
      { method: 'POST', body: reference ? { reference } : {} },
    ).then((data) => data.subscription);
  },
};

// ---------------------------------------------------------------------------
// Sessions the coach booked with this client: read-only
// ---------------------------------------------------------------------------

/** One time a session happens. Never lists who else is on it. */
export interface SessionOccurrence {
  sessionId: string;
  originalDate: string;
  /** Where it lands, after any move by the coach. */
  date: string;
  /** ISO instants; show them in the device's local time. */
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  isMoved: boolean;
  session: { id: string; title: string; recurrence: 'NONE' | 'WEEKLY' };
  coach: { id: string; name: string };
}

export const sessionApi = {
  /** Occurrences between two dates (inclusive), soonest first, from the coach the client is with now. */
  list(from: string, to: string): Promise<SessionOccurrence[]> {
    return apiRequest<{ occurrences: SessionOccurrence[] }>(`/client/sessions?${queryString({ from, to })}`).then(
      (data) => data.occurrences,
    );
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

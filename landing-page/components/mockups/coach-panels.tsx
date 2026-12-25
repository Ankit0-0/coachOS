import type { ReactNode } from 'react';

import { Button, Card, Chevron, Chip, Row } from '@/components/mockups/app-parts';
import { Initials } from '@/components/mockups/phone';

/*
  Pieces of the coach app outside a phone frame, one per hour of the coaching
  day (sections/coaching-day.tsx). Same rules as app-screens.tsx: the apps'
  layout and wording, made-up people and numbers.
*/

/** The app's page colour around a fragment. `label` describes it; the drawing is hidden from assistive tech. */
function AppPanel({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="img" aria-label={label} className="rounded-[1.75rem] bg-app-bg p-3 text-[14px] leading-[1.35] text-app-text ring-1 ring-forest/10 sm:p-5 sm:text-[15px]">
      <div aria-hidden="true">{children}</div>
    </div>
  );
}

export const roster = [
  { name: 'Rahul Verma', last: 'Checked in 4 days ago', dot: true },
  { name: 'Priya Sharma', last: 'Checked in today', dot: true },
  { name: 'Karan Joshi', last: 'Checked in yesterday', dot: true },
  { name: 'Anita Desai', last: 'Checked in today', dot: false },
];

/** Clients who need the coach come first, with a red dot on the avatar. */
export function RosterRows() {
  return (
    <div className="flex flex-col gap-[0.55em]">
      {roster.map((client) => (
        <Row key={client.name} className="flex items-center gap-[0.8em] px-[0.9em] py-[0.7em]">
          <span className="relative">
            <Initials name={client.name} size={2.8} />
            {client.dot ? <span className="absolute -right-[0.05em] -top-[0.05em] h-[0.75em] w-[0.75em] rounded-full border-[0.13em] border-app-surface bg-app-danger" /> : null}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-display text-[1em] font-bold text-app-heading">{client.name}</span>
            <span className="block truncate text-[0.82em] text-app-secondary">{client.last}</span>
          </span>
          <Chevron />
        </Row>
      ))}
    </div>
  );
}

export function RosterPanel() {
  return (
    <AppPanel label="Coach app roster: 12 clients, 3 need attention. Rahul Verma, who last checked in 4 days ago, Priya Sharma and Karan Joshi are at the top with a red dot; Anita Desai, who checked in today, comes after them.">
      <div className="mb-[0.8em] flex items-center gap-[0.5em]">
        <p className="mr-auto font-display text-[1.25em] font-bold text-app-heading">Roster</p>
        <Chip tone="warm">3 need attention</Chip>
        <Chip>12</Chip>
      </div>
      <RosterRows />
    </AppPanel>
  );
}

export function PlanPanel() {
  const exercises = [
    ['Flat bench press', '4 sets of 8, rest 120s'],
    ['Incline dumbbell press', '3 sets of 12, rest 60s'],
  ];
  return (
    <AppPanel label="Coach app plan editor: a note that 3 clients are on this plan and saving changes what they see today, a strip of the plan's days with day 1 selected, and that day's exercises with sets, reps and rest.">
      <Card className="p-[1.1em]">
        <p className="text-[0.95em] font-semibold">3 clients are on this plan</p>
        <p className="mt-[0.2em] text-[0.88em] text-app-secondary">Saving changes what they see today.</p>
      </Card>
      <Card className="mt-[0.7em] p-[1.1em]">
        <div className="flex gap-[0.4em]">
          {[1, 2, 3, 4, 5, 6, 7].map((day) => (
            <span
              key={day}
              className={`flex min-w-0 flex-1 flex-col items-center gap-[0.3em] rounded-[0.8em] border py-[0.45em] text-[0.9em] font-semibold ${
                day === 1 ? 'border-app-primary bg-app-chip' : 'border-app-border'
              }`}
            >
              {day}
              {/* A dot for a day with exercises, a dash for a rest day. */}
              <span className={day === 4 || day === 7 ? 'h-[0.15em] w-[0.7em] rounded-full bg-app-secondary' : 'h-[0.4em] w-[0.4em] rounded-full bg-app-secondary'} />
            </span>
          ))}
        </div>
        <p className="mt-[1em] text-[0.95em] font-semibold">Day 1 of 7</p>
        <div className="mt-[0.5em] flex flex-col gap-[0.45em]">
          {exercises.map(([name, detail]) => (
            <Row key={name} className="px-[0.9em] py-[0.6em]">
              <p className="text-[0.95em] font-semibold">{name}</p>
              <p className="text-[0.82em] text-app-secondary">{detail}</p>
            </Row>
          ))}
        </div>
      </Card>
    </AppPanel>
  );
}

export function PaymentPanel() {
  return (
    <AppPanel label="Coach app payment card: ₹4,500, client says paid. Priya says they paid on 12 Oct 2026. Buttons to confirm the payment or say it was not received.">
      <Card className="p-[1.2em]">
        <div className="flex items-center justify-between gap-[0.6em]">
          <p className="font-display text-[1.5em] font-bold text-app-heading">₹4,500</p>
          <Chip tone="warm">Client says paid</Chip>
        </div>
        <p className="mt-[0.5em] text-[0.92em] leading-normal text-app-secondary">
          Priya Sharma says they paid on 12 Oct 2026. Check your UPI app, then confirm.
        </p>
        <div className="mt-[1em] flex flex-wrap items-center gap-[0.6em]">
          <Button>Confirm payment</Button>
          <span className="px-[0.6em] text-[0.9em] font-semibold text-app-primary">Not received</span>
        </div>
      </Card>
    </AppPanel>
  );
}

export function SessionsPanel() {
  const sessions = [
    ['Mobility class', '6:00 – 6:45 pm · Rahul, Priya +4'],
    ['Check-in call', '7:15 – 7:30 pm · Karan'],
  ];
  return (
    <AppPanel label="Coach app calendar for today: a mobility class from 6:00 to 6:45 pm with Rahul, Priya and 4 more, then a check-in call with Karan from 7:15 to 7:30 pm.">
      <p className="mb-[0.6em] font-display text-[1.25em] font-bold text-app-heading">Today</p>
      <Card>
        {sessions.map(([title, detail], index) => (
          <div key={title} className={`flex items-center gap-[0.8em] px-[1.1em] py-[0.85em] ${index > 0 ? 'border-t border-app-border' : ''}`}>
            <span className="min-w-0 flex-1">
              <span className="block text-[0.95em] font-semibold">{title}</span>
              <span className="block text-[0.85em] text-app-secondary">{detail}</span>
            </span>
            <Chevron />
          </div>
        ))}
      </Card>
    </AppPanel>
  );
}

export function MonthPanel() {
  return (
    <AppPanel label="Coach app, one client's progress: a weight trend over the past month, down from 67.4 to 66.1 kg, and a calendar of September with a workout ring and a diet ring on each day.">
      <div className="grid gap-[0.8em] lg:grid-cols-[1fr_1.15fr]">
        <WeightTrendCard />
        {/* Larger beside the chart, so the two cards come out level. */}
        <div className="grid lg:text-[1.22em]">
          <MonthCard />
        </div>
      </div>
    </AppPanel>
  );
}

function WeightTrendCard() {
  // Six weeks of weigh-ins: a gentle, uneven trend — nothing dramatic.
  const weights = [67.4, 67.5, 67.1, 67.2, 66.8, 66.9, 66.5, 66.6, 66.3, 66.1];
  // The apps' padded axis (packages/theme weightAxis) for these values.
  const ticks = [69, 68, 67, 66, 65];
  const [top, bottom] = [ticks[0], ticks[ticks.length - 1]];
  const y = (kg: number) => ((top - kg) / (top - bottom)) * 60;
  const x = (index: number) => 12 + (index / (weights.length - 1)) * 86;
  const points = weights.map((kg, index) => `${x(index)},${y(kg)}`).join(' ');

  return (
    <Card className="p-[1.1em]">
      <div className="flex items-baseline justify-between">
        <p className="font-display text-[1.1em] font-bold text-app-heading">Weight trend</p>
        <p className="font-display text-[1.5em] font-bold text-app-text">
          66.1<span className="ml-[0.1em] text-[0.55em] font-medium text-app-muted">kg</span>
        </p>
      </div>
      <div className="mt-[0.6em] grid grid-cols-4 rounded-[0.9em] border border-app-border bg-app-inset p-[0.25em] text-center text-[0.78em]">
        {['1 week', '1 month', '3 months', '1 year'].map((range) => (
          <span
            key={range}
            className={`rounded-[0.7em] py-[0.45em] ${range === '1 month' ? 'bg-app-primary font-semibold text-app-on-primary' : 'text-app-text'}`}
          >
            {range}
          </span>
        ))}
      </div>
      <svg viewBox="0 -6 100 76" className="mt-[0.5em] h-auto w-full">
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1="12" x2="100" y1={y(tick)} y2={y(tick)} stroke="rgba(24, 59, 50, 0.10)" strokeWidth="0.5" />
            <text x="8" y={y(tick) + 1.6} textAnchor="end" fontSize="3.6" fill="#5E6963">
              {tick}
            </text>
          </g>
        ))}
        <polyline points={points} fill="none" stroke="#46625B" strokeWidth="1.3" strokeLinejoin="round" strokeLinecap="round" />
        {weights.map((kg, index) => (
          <circle key={index} cx={x(index)} cy={y(kg)} r="1.5" fill="#46625B" />
        ))}
        {[
          ['26 Aug', 12],
          ['9 Sep', 55],
          ['23 Sep', 98],
        ].map(([label, at]) => (
          <text key={label} x={at} y="69" textAnchor={at === 98 ? 'end' : at === 12 ? 'start' : 'middle'} fontSize="3.6" fill="#5E6963">
            {label}
          </text>
        ))}
      </svg>
    </Card>
  );
}

function MonthCard() {
  // September, Sunday first: [workout, diet] completion per day, null for a rest day.
  const month: ([number, number] | null)[] = [
    [1, 1], [0.6, 1], [1, 0.5], null, [1, 1], [1, 0.75], [0.8, 1],
    [1, 1], null, [1, 1], [1, 0.5], [1, 1], [0.5, 0.75], null,
    [1, 1], [1, 1], [0.7, 1], [1, 0.5], null, [1, 1], [1, 1],
    [1, 0.75], [1, 1], [0.4, 0.5], [0, 0], [0, 0], [0, 0], null,
    [0, 0], [0, 0],
  ];
  const firstWeekday = 2; // 1 September 2026 is a Tuesday.

  return (
    <Card className="p-[1.1em]">
      <div className="flex items-center justify-between">
        <span className="flex h-[2.4em] w-[2.4em] items-center justify-center rounded-full border border-app-border">
          <Chevron direction="left" className="text-app-text" />
        </span>
        <p className="font-display text-[1.1em] font-bold text-app-heading">September 2026</p>
        <span className="flex h-[2.4em] w-[2.4em] items-center justify-center rounded-full border border-app-border opacity-40">
          <Chevron />
        </span>
      </div>
      <p className="mt-[0.6em] text-[0.8em] text-app-secondary">19 of 25 training days logged</p>
      <div className="mt-[0.3em] flex justify-end gap-[0.9em] text-[0.75em] text-app-secondary">
        <span className="flex items-center gap-[0.35em]">
          <i className="inline-block h-[0.6em] w-[0.6em] rounded-full bg-app-chart-bar" />
          Workout
        </span>
        <span className="flex items-center gap-[0.35em]">
          <i className="inline-block h-[0.6em] w-[0.6em] rounded-full bg-app-chart-diet" />
          Diet
        </span>
      </div>
      <div className="mt-[0.5em] grid grid-cols-7 gap-y-[0.35em] text-center text-[0.72em] text-app-secondary">
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((weekday, index) => (
          <span key={index}>{weekday}</span>
        ))}
        {Array.from({ length: firstWeekday }, (_, index) => (
          <span key={`blank-${index}`} />
        ))}
        {month.map((day, index) => (
          <span key={index} className="flex flex-col items-center gap-[0.1em]">
            <DayRings day={day} />
            <span className="text-app-text">{index + 1}</span>
          </span>
        ))}
      </div>
    </Card>
  );
}

/** One calendar day, as MonthlyActivityCalendar draws it: workout ring outside, diet inside. */
function DayRings({ day }: { day: [number, number] | null }) {
  if (!day) {
    return (
      <span className="flex h-[1.9em] w-[1.9em] items-center justify-center">
        <span className="h-[0.15em] w-[0.9em] rounded-full bg-app-chart-empty" />
      </span>
    );
  }
  const ring = (r: number, share: number, color: string) => {
    const circumference = 2 * Math.PI * r;
    return (
      <>
        <circle cx="14" cy="14" r={r} fill="none" stroke="#E8EBEA" strokeWidth="2" />
        {share > 0 ? (
          <circle
            cx="14"
            cy="14"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeDasharray={`${circumference * share} ${circumference}`}
            transform="rotate(-90 14 14)"
          />
        ) : null}
      </>
    );
  };
  return (
    <svg viewBox="0 0 28 28" className="h-[1.9em] w-[1.9em]">
      {ring(9, day[0], '#46625B')}
      {ring(6, day[1], '#C96F4A')}
    </svg>
  );
}

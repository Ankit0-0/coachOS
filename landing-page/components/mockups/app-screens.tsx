import { Button, Card, Chevron, Chip, DetailHeader, Inset, Progress, Row, ScreenTitle, SectionTitle } from '@/components/mockups/app-parts';
import { RosterRows } from '@/components/mockups/coach-panels';
import { Initials, PhoneFrame, ScreenBody, TabBar } from '@/components/mockups/phone';

/*
  The CoachFolio screens, redrawn from the real apps (mobile/coaches and
  mobile/clients, reference captures in docs/theme-screens/*\/light): same
  layout, same wording, the apps' light theme. The people and numbers are
  made up.
*/

type ScreenProps = { className?: string };

/** Coach app → Clients tab: a request, then the roster with whoever needs the coach first. */
export function CoachClientsScreen({ className }: ScreenProps) {
  return (
    <PhoneFrame
      className={className}
      label="CoachFolio coach app, Clients screen: a request from Neha Kapoor with a message and Accept or Decline, then a roster where three clients who need attention come first, each marked with a red dot."
    >
      <ScreenBody>
        <ScreenTitle>Clients</ScreenTitle>
        <p className="mt-[0.25em] text-[0.88em] leading-snug text-app-secondary">
          Everyone you coach, and anyone you&apos;ve invited who hasn&apos;t replied yet.
        </p>

        <SectionTitle
          aside={
            <span className="flex h-[1.5em] w-[1.5em] items-center justify-center rounded-full bg-app-badge text-[0.75em] font-bold text-white">1</span>
          }
        >
          Requests
        </SectionTitle>
        <Card className="p-[1.1em]">
          <div className="flex items-center gap-[0.75em]">
            <Initials name="Neha Kapoor" size={2.9} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[0.95em] font-semibold text-app-text">Neha Kapoor</p>
              <p className="truncate text-[0.82em] text-app-secondary">neha.kapoor@example.com</p>
            </div>
            <span className="shrink-0 text-[0.8em] text-app-secondary">Sep 25</span>
          </div>
          <p className="mt-[0.8em] rounded-[0.9em] bg-app-inset px-[0.85em] py-[0.65em] text-[0.85em] leading-snug text-app-text">
            Training for my first half marathon in March. Can do 4 sessions a week.
          </p>
          <div className="mt-[0.8em] grid grid-cols-2 gap-[0.5em]">
            <Button variant="outline">Decline</Button>
            <Button>Accept</Button>
          </div>
        </Card>

        <SectionTitle
          aside={
            <span className="flex gap-[0.4em]">
              <Chip tone="warm">3 need attention</Chip>
              <Chip>12</Chip>
            </span>
          }
        >
          Roster
        </SectionTitle>
        <RosterRows />
      </ScreenBody>
      <TabBar app="coach" active="Clients" />
    </PhoneFrame>
  );
}

function PlanCard({
  kind,
  day,
  title,
  body,
  chips,
  done,
  percent,
  kcal,
}: {
  kind: 'Workout' | 'Diet';
  day: string;
  title: string;
  body: string;
  chips: string[];
  done: string;
  percent: number;
  /** Calories eaten, when the plan has numbers: adds the macro ring. */
  kcal?: string;
}) {
  const isDiet = kind === 'Diet';
  return (
    <Card className="p-[1.1em]">
      <div className="flex items-center gap-[0.6em]">
        <span
          className={`flex h-[2.6em] w-[2.6em] shrink-0 items-center justify-center rounded-[0.8em] ${
            isDiet ? 'bg-app-warm text-app-warm-text' : 'bg-app-chip text-app-chip-text'
          }`}
        >
          {isDiet ? (
            <svg viewBox="0 0 24 24" className="h-[1.2em] w-[1.2em]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M7 3v8M4.5 3v5a2.5 2.5 0 005 0V3M7 11v10M17 21V3c-2.5 1.5-3.5 4-3.5 7.5h3.5" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" className="h-[1.2em] w-[1.2em] -rotate-45" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M3 9v6M6 6v12M18 6v12M21 9v6M6 12h12" />
            </svg>
          )}
        </span>
        {/* The icon tile already says workout or diet; the pill only names the day. */}
        <Chip tone={isDiet ? 'warm' : 'green'} className="min-w-0 truncate">
          {day}
        </Chip>
        <span className="ml-auto">
          <Chevron />
        </span>
      </div>
      <p className="mt-[0.7em] font-display text-[1.1em] font-bold text-app-heading">{title}</p>
      <p className="mt-[0.15em] text-[0.85em] leading-snug text-app-secondary">{body}</p>
      <div className="mt-[0.6em] flex flex-wrap gap-[0.35em]">
        {chips.map((chip) => (
          <Chip key={chip}>{chip}</Chip>
        ))}
      </div>
      <div className="mt-[0.75em] flex items-center gap-[0.9em]">
        <div className="min-w-0 flex-1">
          <div className="mb-[0.35em] flex justify-between text-[0.8em] text-app-secondary">
            <span>{done}</span>
            <span>{percent}%</span>
          </div>
          <Progress percent={percent} color={isDiet ? 'bg-app-chart-diet' : 'bg-app-chart-bar'} />
        </div>
        {kcal ? <MacroRing value={kcal} label="kcal" size="3.9em" /> : null}
      </div>
    </Card>
  );
}

/** Today's macros eaten of planned: protein outside, then carbs, then fat. */
const macros = [
  { key: 'protein', eaten: 44, planned: 96, stroke: '#C96F4A', dot: 'bg-app-chart-diet' },
  { key: 'carbs', eaten: 104, planned: 225, stroke: '#46625B', dot: 'bg-app-chart-bar' },
  { key: 'fat', eaten: 25, planned: 57, stroke: '#5E6963', dot: 'bg-app-muted' },
];

function MacroRing({ value, label, size }: { value: string; label: string; size: string }) {
  return (
    <span className="relative flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg viewBox="0 0 56 56" className="absolute inset-0 h-full w-full">
        {macros.map((macro, index) => {
          const radius = 26 - index * 4;
          const circumference = 2 * Math.PI * radius;
          return (
            <g key={macro.key} fill="none" strokeWidth="2.5">
              <circle cx="28" cy="28" r={radius} stroke="#E8EBEA" />
              <circle
                cx="28"
                cy="28"
                r={radius}
                stroke={macro.stroke}
                strokeLinecap="round"
                strokeDasharray={`${(circumference * macro.eaten) / macro.planned} ${circumference}`}
                transform="rotate(-90 28 28)"
              />
            </g>
          );
        })}
      </svg>
      <span className="text-center leading-tight">
        <span className="block text-[0.75em] font-bold text-app-heading">{value}</span>
        <span className="block text-[0.58em] text-app-muted">{label}</span>
      </span>
    </span>
  );
}

/** Client app → Home: the coach, what they've lined up today, and today's update. */
export function ClientTodayScreen({ className }: ScreenProps) {
  return (
    <PhoneFrame
      className={className}
      label="CoachFolio client app, Home screen: her coach Aman Kapoor at the top, then today's workout, Push, with 6 of 16 sets done, and today's diet with 2 of 4 meals done."
    >
      <ScreenBody>
        <Card className="mt-[0.3em] flex items-center gap-[0.7em] px-[0.9em] py-[0.7em]">
          <Initials name="Aman Kapoor" tone="sage" size={2.6} />
          <div className="min-w-0 flex-1">
            <p className="text-[0.78em] text-app-secondary">Your coach</p>
            <p className="truncate text-[0.92em] font-semibold text-app-text">Aman Kapoor</p>
          </div>
          <Chevron />
        </Card>

        <ScreenTitle>Ready for today?</ScreenTitle>
        <p className="mt-[0.2em] text-[0.88em] text-app-secondary">Here is what your coach has lined up for today.</p>

        <SectionTitle>Today</SectionTitle>
        <div className="flex flex-col gap-[0.75em]">
          <PlanCard
            kind="Workout"
            day="Day 3 of 7 · Push"
            title="Push / pull / legs"
            body="Three lifting days, a walk and a mobility day."
            chips={['45 min', '5 exercises', '16 sets']}
            done="6 of 16 sets done today"
            percent={38}
          />
          <PlanCard
            kind="Diet"
            day="Day 3 of 7 · Training day"
            title="Home-style veg"
            body="Simple vegetarian meals, protein at every one."
            chips={['1,800 kcal', '4 meals']}
            done="2 of 4 meals done today"
            percent={50}
            kcal="820"
          />
          <Card className="p-[1.1em]">
            <p className="font-display text-[1.1em] font-bold text-app-heading">Today&apos;s update</p>
            <p className="mt-[0.15em] text-[0.85em] text-app-secondary">Log a weigh-in or a physique photo. Your coach sees it.</p>
          </Card>
        </div>
      </ScreenBody>
      <TabBar app="client" active="Home" />
    </PhoneFrame>
  );
}

/** Client app → today's workout: each exercise's sets to tick, with a note per set. */
export function ClientWorkoutScreen({ className }: ScreenProps) {
  const exercises = [
    { name: 'Flat bench press', note: 'Warm-up set first', reps: '8', rest: '120s', lifted: ['40 kg × 8', '42.5 kg × 8', '42.5 kg × 8', '42.5 kg × 7'], sets: 4 },
    { name: 'Incline dumbbell press', note: 'Slow on the way down', reps: '12', rest: '60s', lifted: ['14 kg × 12', '14 kg × 11'], sets: 3 },
  ];

  return (
    <PhoneFrame
      className={className}
      label="CoachFolio client app, today's workout: Push, with 6 of 16 sets checked. Flat bench press has all 4 sets ticked off and Incline dumbbell press 2 of 3, each finished set showing the weight and reps lifted, with a button to leave the coach a comment."
    >
      <ScreenBody>
        <DetailHeader title="Workout" subtitle="Push / pull / legs" />

        <Card className="mt-[0.9em] p-[1.1em]">
          <div className="flex flex-wrap gap-[0.35em]">
            <Chip tone="green">Workout · Day 3 of 7 · Push</Chip>
            <Chip>45 min</Chip>
          </div>
          <p className="mt-[0.6em] font-display text-[1.1em] font-bold text-app-heading">Push</p>
          <p className="mb-[0.35em] mt-[0.3em] text-[0.8em] text-app-secondary">6 of 16 sets checked</p>
          <Progress percent={38} color="bg-app-chart-bar" />
          <p className="mt-[0.6em] text-[0.82em] leading-snug text-app-secondary">
            Tap a set to log the weight and reps, or to leave your coach a comment.
          </p>
        </Card>

        <div className="mt-[0.8em] flex flex-col gap-[0.8em]">
          {exercises.map((exercise) => (
            <Card key={exercise.name} className="p-[1.1em]">
              <div className="flex items-start justify-between gap-[0.5em]">
                <div className="min-w-0">
                  <p className="font-display text-[1.05em] font-bold text-app-heading">{exercise.name}</p>
                  <p className="text-[0.82em] text-app-secondary">{exercise.note}</p>
                </div>
                <Chip>
                  {exercise.lifted.length}/{exercise.sets}
                </Chip>
              </div>
              <Inset className="mt-[0.6em] flex flex-col gap-[0.4em]">
                {Array.from({ length: exercise.sets }, (_, index) => {
                  const lifted = exercise.lifted[index];
                  const isDone = Boolean(lifted);
                  return (
                    <Row key={index} className="flex items-center gap-[0.7em] px-[0.7em] py-[0.5em]">
                      <Tick isDone={isDone} />
                      <span className="min-w-0 flex-1 leading-tight">
                        <span className={`block text-[0.85em] font-semibold ${isDone ? 'text-app-muted line-through' : 'text-app-text'}`}>
                          Set {index + 1} · {exercise.reps} reps
                        </span>
                        <span className={`block text-[0.78em] ${isDone ? 'text-app-text' : 'text-app-secondary'}`}>
                          {lifted ? `Lifted ${lifted}` : `Rest ${exercise.rest}`}
                        </span>
                      </span>
                      <svg viewBox="0 0 24 24" className="h-[1.1em] w-[1.1em] shrink-0 text-app-secondary" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M4 4h16v12H9l-5 4z" />
                        <path d="M12 7.5v5M9.5 10h5" />
                      </svg>
                    </Row>
                  );
                })}
              </Inset>
            </Card>
          ))}
        </div>
      </ScreenBody>
      <TabBar app="client" active="Home" />
    </PhoneFrame>
  );
}

/** Client app → today's diet: macros eaten of planned, then the meals to tick. */
export function ClientDietScreen({ className }: ScreenProps) {
  const meals = [
    { name: 'Poha with peanuts, curd', done: true },
    { name: 'Dal, 2 roti, sabzi, salad', done: true },
    { name: 'Roasted chana, fruit', done: false },
    { name: 'Paneer bhurji, 2 roti', done: false },
  ];

  return (
    <PhoneFrame
      className={className}
      label="CoachFolio client app, today's diet: 2 of 4 meals done, 820 of 1,800 kcal eaten, with protein, carbs and fat eaten of planned, then the four meals to tick off, each with a photo button."
    >
      <ScreenBody>
        <DetailHeader title="Diet" subtitle="Home-style veg" />

        <Card className="mt-[0.9em] p-[1.1em]">
          <div className="flex flex-wrap gap-[0.35em]">
            <Chip tone="warm">Diet · Day 3 of 7</Chip>
            <Chip>1,800 kcal</Chip>
          </div>
          <p className="mt-[0.6em] font-display text-[1.1em] font-bold text-app-heading">Training day</p>
          <p className="mb-[0.35em] mt-[0.3em] text-[0.8em] text-app-secondary">2 of 4 meals done</p>
          <Progress percent={50} color="bg-app-chart-diet" />
          <div className="mt-[1em] flex justify-center">
            <MacroRing value="820" label="of 1,800 kcal" size="7.6em" />
          </div>
          <div className="mt-[0.8em] flex justify-between gap-[0.4em] px-[0.2em]">
            {macros.map((macro) => (
              <span key={macro.key} className="text-center">
                <span className="flex items-center justify-center gap-[0.3em] text-[0.95em] font-semibold">
                  <i className={`inline-block h-[0.55em] w-[0.55em] rounded-full ${macro.dot}`} />
                  {macro.eaten}
                </span>
                <span className="block text-[0.74em] text-app-secondary">
                  / {macro.planned} g {macro.key}
                </span>
              </span>
            ))}
          </div>
        </Card>

        <Card className="mt-[0.8em] p-[1.1em]">
          <p className="font-display text-[1.1em] font-bold text-app-heading">Meals</p>
          <Inset className="mt-[0.6em] flex flex-col gap-[0.4em]">
            {meals.map((meal) => (
              <Row key={meal.name} className="flex items-center gap-[0.7em] px-[0.7em] py-[0.55em]">
                <Tick isDone={meal.done} />
                <span className={`min-w-0 flex-1 text-[0.85em] font-semibold leading-tight ${meal.done ? 'text-app-muted line-through' : 'text-app-text'}`}>
                  {meal.name}
                </span>
                <span className="rounded-[0.8em] border border-app-border px-[0.7em] py-[0.35em] text-[0.78em] font-medium">Photo</span>
              </Row>
            ))}
          </Inset>
        </Card>
      </ScreenBody>
      <TabBar app="client" active="Home" />
    </PhoneFrame>
  );
}

/** The round checkbox on a set or a meal. */
function Tick({ isDone }: { isDone: boolean }) {
  return (
    <span
      className={`flex h-[1.5em] w-[1.5em] shrink-0 items-center justify-center rounded-full border-2 ${
        isDone ? 'border-app-primary bg-app-primary text-app-on-primary' : 'border-app-border-strong'
      }`}
    >
      {isDone ? (
        <svg viewBox="0 0 12 12" className="h-[0.8em] w-[0.8em]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2.5 6.2l2.2 2.2 4.8-5" />
        </svg>
      ) : null}
    </span>
  );
}

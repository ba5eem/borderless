// The Applications area with what goes along in it: your lists, the timer with its breaks, and your goals. Everything in it is
// in no first screen, so it loads once the page is up (services.ts, #530).

import { createApplications } from './applications.ts';
import { createFocus } from './focus.ts';
import { createGoals } from './goals.ts';
import type { ApplicationsOptions } from './applications.ts';
import type { FocusContext } from './focus.ts';

export type AppsArea = ReturnType<typeof createAppsArea>;
export function createAppsArea({ tracker, ...timer }: FocusContext, lists: Omit<ApplicationsOptions, 'tracker' | 'goals'>) {
  const focus = createFocus({ tracker, ...timer });
  const goals = createGoals({ jobs: () => tracker.data.jobs, goals: focus.goals, setGoals: focus.setGoals, quiet: focus.quiet });
  focus.onChange(goals.draw);
  return { focus, apps: createApplications({ ...lists, tracker, goals }) };
}

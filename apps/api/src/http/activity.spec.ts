import type { Request, Response } from 'express';
import { Activity } from './activity.js';

describe('Activity', () => {
  const visit = (activity: Activity, path: string) =>
    activity.middleware({ path } as Request, {} as Response, () => undefined);

  it('reports a request once', () => {
    const activity = new Activity();
    visit(activity, '/api/v1/ops/legs');
    expect(activity.takeRecent()).toBe(true);
    expect(activity.takeRecent()).toBe(false);
  });

  it('ignores keep-awake visits and clock reads', () => {
    const activity = new Activity();
    for (const path of ['/health', '/ready', '/api/v1/clock'])
      visit(activity, path);
    expect(activity.takeRecent()).toBe(false);
  });
});

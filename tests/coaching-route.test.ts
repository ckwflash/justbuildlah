// Ticket06: HTTP tests for the terminal coaching route — real server, real
// fetch, offline (no generator ⇒ authored fallback, never a model call).
// The route must guard terminal state, degrade to the authored fallback
// without inventing quotes, and never leak truth.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createServer } from '../server/src/index';
import type { CoachingResult } from '../server/src/coaching-service';

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  server = createServer({ coachingGenerator: null });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

afterAll(
  () =>
    new Promise<void>((resolve) => {
      server.close(() => resolve());
    }),
);

type View = { missionId: string; state: string };

async function startMission(): Promise<View> {
  const res = await fetch(`${baseUrl}/api/mission`, { method: 'POST' });
  expect(res.status).toBe(201);
  return (await res.json()) as View;
}

async function post(missionId: string, action: string): Promise<number> {
  const res = await fetch(`${baseUrl}/api/mission/${missionId}/${action}`, { method: 'POST' });
  return res.status;
}

/** Drive the scheduler: ring, decline, next — all four encounters offered. */
async function deliverAll(missionId: string): Promise<void> {
  await post(missionId, 'tick');
  for (let i = 0; i < 4; i++) {
    await post(missionId, 'hang-up');
    await post(missionId, 'tick');
  }
}

/** End the exercise so the session is terminal (partial result is allowed). */
async function endMission(missionId: string): Promise<void> {
  expect(await post(missionId, 'end')).toBe(200);
}

async function getCoaching(missionId: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${baseUrl}/api/mission/${missionId}/coaching`, { method: 'POST' });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, body };
}

describe('ticket06 coaching route (terminal-only, offline)', () => {
  it('denies coaching on an unfinished (running) session', async () => {
    const started = await startMission();
    await deliverAll(started.missionId); // all four offered, still running
    const { status, body } = await getCoaching(started.missionId);
    expect(status).toBe(400);
    expect(String(body['error'])).toMatch(/terminal/i);
  });

  it('returns 404 for an unknown mission (route never invents a session)', async () => {
    const { status } = await getCoaching('mission-no-such-mission');
    expect(status).toBe(404);
  });

  it('serves the authored fallback with NO quotes on a terminal session', async () => {
    const started = await startMission();
    await deliverAll(started.missionId);
    await endMission(started.missionId);
    const { status, body } = await getCoaching(started.missionId);
    expect(status).toBe(200);
    const result = body as unknown as CoachingResult;
    // Offline (null generator): authored fallback, quote-free by construction.
    expect(result.source).toBe('fallback');
    expect(result.quotes).toEqual([]);
    expect(result.explanations.length).toBeGreaterThan(0);
    expect(result.nextAction.length).toBeGreaterThan(0);
  });

  it('is idempotent and cacheable: two calls agree', async () => {
    const started = await startMission();
    await deliverAll(started.missionId);
    await endMission(started.missionId);
    const first = await getCoaching(started.missionId);
    const second = await getCoaching(started.missionId);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
  });

  it('never leaks truth in the coaching payload', async () => {
    const started = await startMission();
    await deliverAll(started.missionId);
    await endMission(started.missionId);
    const { status, body } = await getCoaching(started.missionId);
    expect(status).toBe(200);
    const raw = JSON.stringify(body);
    expect(raw).not.toContain('hiddenTruth');
    expect(raw).not.toContain('allowedDialogueFacts');
    expect(raw).not.toContain('rationale');
    expect(raw).not.toContain('"scam"');
  });
});

import type { MediaEvent, MediaLogPart } from '@/api';

/** The node's media log as read so far, with its times in this browser's clock. */
export interface MediaLog {
  log: number;
  seq: number;
  events: MediaEvent[];
}

const KEPT = 300;

/** Adds what a read brought. Events that repeated replace their earlier selves; a restarted hub's log replaces everything. */
export function mergeMediaLog(known: MediaLog | undefined, part: MediaLogPart, localMs: number): MediaLog {
  const events = new Map((known && known.log === part.log ? known.events : []).map((event) => [event.id, event]));
  for (const event of part.events) {
    // Moved to the end: the log is in the order things last happened.
    events.delete(event.id);
    events.set(event.id, { ...event, atMs: event.atMs - part.nowMs + localMs });
  }
  return { log: part.log, seq: part.seq, events: [...events.values()].slice(-KEPT) };
}

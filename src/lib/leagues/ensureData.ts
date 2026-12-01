import { after } from 'next/server';
import { runJobs } from '../ingest/jobs';
import { adminClient, type Db } from '../supabase/admin';
import type { LeagueFormat } from '../types';
import { resolveFormatId } from './sync';

/**
 * After a league is linked or its format changes, make sure FantasyCalc values and scores exist
 * for that format instead of waiting for the next scheduled run. Runs after the response is sent.
 * Safe to call freely: the FantasyCalc job itself refuses a second request inside 3 hours, and the
 * scores job is pure database work.
 */
export async function scheduleFormatData(userDb: Db, format: LeagueFormat): Promise<void> {
  const formatId = await resolveFormatId(userDb, format);
  if (formatId == null) return;
  after(async () => {
    try {
      await runJobs(adminClient(), ['fantasycalc', 'scores'], { formatId });
    } catch (e) {
      console.error('ensure format data failed', e);
    }
  });
}

/**
 * Asks the host to fetch datasets from OpenStreetMap (`POST /api/data/osm`, #310) without
 * holding one request open for minutes (#794).
 *
 * Overpass can take two or three minutes when it is busy, and the app window's web view gives
 * up on a long request well before that. So the host runs the fetch on its own and each request
 * here waits at most `WAIT_S` seconds: 202 means "still asking", with what the host is doing in
 * words, and the next request joins the same fetch. A request the web view drops is asked again,
 * as the fetch goes on at the host either way.
 */

import type { ImportReport } from './importer.ts';

export type OsmDataset = { dataset: string; ok: boolean; count?: number; report?: ImportReport };

/** What the host says while it is still asking: its words ("Asking overpass-api.de, try 2 of 4") and for how long. */
export type OsmWaiting = { words: string; seconds: number };

/** Seconds each request waits at the host for the answer, well inside the minute a web view allows. */
const WAIT_S = 15;
/** Requests in a row that may fail to reach the host before the fetch is given up. */
const LOST_TRIES = 3;

/** The datasets' answers, in the order asked. Throws with words for the author when the host cannot be reached or refuses. */
export async function fetchOsm(targets: string[], onWaiting?: (waiting: OsmWaiting) => void): Promise<OsmDataset[]> {
  const url = `/api/data/osm?${new URLSearchParams({ targets: targets.join(','), wait: String(WAIT_S) })}`;
  let lost = 0;
  for (;;) {
    let response: Response;
    try {
      response = await fetch(url, { method: 'POST', body: '' });
    } catch (error) {
      // The request was dropped (the web view gave up, or the computer slept): the fetch goes on at the host.
      if (++lost >= LOST_TRIES) throw new Error(`OpenStreetMap could not be asked: ${(error as Error).message}`);
      await new Promise((done) => setTimeout(done, 1000));
      continue;
    }
    lost = 0;
    const answer = (await response.json().catch(() => null)) as
      | { datasets?: OsmDataset[]; pending?: boolean; words?: string; seconds?: number; error?: string }
      | null;
    if (response.status === 202 && answer?.pending) {
      onWaiting?.({ words: answer.words ?? '', seconds: answer.seconds ?? 0 });
      continue;
    }
    if (response.ok && answer?.datasets) return answer.datasets;
    throw new Error(answer?.error ?? `The table refused the fetch (${response.status}).`);
  }
}

/** "1 min 20 s", "45 s". */
export function duration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return minutes > 0 ? `${minutes} min ${seconds % 60} s` : `${seconds} s`;
}

// Pictures of the table while a session records (#523). The host keeps one every 30 seconds
// and one at each chapter mark, and says 204 to any that are not due, so a second projector
// or a reload never doubles them. A recording's playback shows them beside the live redraw.
import type { Connection } from '@mrstudio/sdk';
import type { Store } from '../shared/store.ts';

/** How often the table offers a picture while recording; the host decides what it keeps. */
const EVERY_MS = 30_000;
/** A picture smaller than this is one colour: the table had not drawn yet. */
const BLANK_BYTES = 4_000;
/** The first picture waits this long, so a table that opens with the recording has drawn. */
const FIRST_AFTER_MS = 2_000;

export function recordingPictures(store: Store, connection: Connection, snapshot: () => Promise<Blob | null>): void {
  let chapters = -1;
  let sending = false;
  const send = async (chapter: boolean) => {
    const recording = store.state.session.recording;
    if (!recording || store.state.session.playback || sending) return;
    sending = true;
    try {
      const picture = await snapshot();
      if (picture && picture.size >= BLANK_BYTES) {
        await fetch(`/api/recording/picture?view=table${chapter ? '&chapter=true' : ''}`, { method: 'PUT', body: picture });
      }
    } catch {
      // A picture that could not be kept is not worth a warning: the log still has everything.
    } finally {
      sending = false;
    }
  };
  setInterval(() => void send(false), EVERY_MS);
  const changed = () => {
    const recording = store.state.session.recording;
    const count = recording?.chapters.length ?? -1;
    if (recording && chapters === -1) setTimeout(() => void send(false), FIRST_AFTER_MS);
    else if (recording && count > chapters) void send(true);
    chapters = count;
  };
  // The store takes the change first, then this reads it.
  connection.on('session.changed', () => queueMicrotask(changed));
  changed();
}

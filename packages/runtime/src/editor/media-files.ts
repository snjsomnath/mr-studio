// The table's pictures and video, as files in its folder (`data/media/x.png`), for the pickers of
// slides, pages and the welcome screen.

/** The site's pictures and video, as paths inside the site. */
export async function siteMedia(): Promise<string[]> {
  const answer = (await fetch('/api/data/media').then((r) => r.json()).catch(() => ({ media: [] }))) as { media?: string[] };
  return answer.media ?? [];
}

/** Keeps pictures or video in the table; answers their paths, or throws with the host's reason. */
export async function addMedia(files: Iterable<File>): Promise<string[]> {
  const paths: string[] = [];
  for (const file of files) {
    const response = await fetch(`/api/data/media?name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file });
    const answer = (await response.json().catch(() => ({}))) as { path?: string; error?: string };
    if (!response.ok || !answer.path) throw new Error(`${file.name}: ${answer.error ?? `HTTP ${response.status}`}`);
    paths.push(answer.path);
  }
  return paths;
}

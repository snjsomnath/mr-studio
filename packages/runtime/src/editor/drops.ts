/**
 * Files from the desktop (Finder, Explorer) dropped on a part of the editor (#1074, #1079). The
 * part lights up while files are over it and takes them; in-page drags (rows, cards) pass by.
 */
export function takesDrops(target: HTMLElement, take: (files: File[]) => void): void {
  const files = (event: DragEvent) => Boolean(event.dataTransfer?.types.includes('Files'));
  target.addEventListener('dragover', (event) => {
    if (!files(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    target.classList.add('is-over');
  });
  target.addEventListener('dragleave', (event) => {
    if (!target.contains(event.relatedTarget as Node | null)) target.classList.remove('is-over');
  });
  target.addEventListener('drop', (event) => {
    if (!files(event)) return;
    event.preventDefault();
    // Taken here, so the editor's own drop (anywhere else) does not take it again.
    event.stopPropagation();
    target.classList.remove('is-over');
    const dropped = [...(event.dataTransfer?.files ?? [])];
    if (dropped.length) take(dropped);
  });
}

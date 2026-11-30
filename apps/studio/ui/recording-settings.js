// Settings › This computer › Recording (#839): the host details, in their one home. Who is
// responsible for this computer's recordings and how to reach them, and the notice for phones.
// Present › Record in the editor and the operator window show them and link here.
(() => {
  const { invoke } = window.__TAURI__.core;
  /** @type {(id: string) => any} */
  const $ = (id) => document.getElementById(id);
  let saved = { contact: '', notice: '' };

  const changed = () => $('host-contact').value.trim() !== saved.contact || $('host-notice').value.trim() !== saved.notice;
  const show = () => {
    $('host-save').disabled = !changed();
    if (changed()) $('host-saved').textContent = '';
  };

  async function load() {
    // Typing is not overwritten when the window comes forward again.
    if (changed() && document.activeElement?.closest('#tab-recording')) return;
    const host = await invoke('recording_host').catch(() => null);
    saved = { contact: host?.contact ?? '', notice: host?.notice ?? '' };
    $('host-contact').value = saved.contact;
    $('host-notice').value = saved.notice;
    $('host-saved').textContent = saved.contact ? '' : 'Nothing can be recorded until someone is named.';
    show();
  }

  $('host-contact').addEventListener('input', show);
  $('host-notice').addEventListener('input', show);
  $('host-save').addEventListener('click', async () => {
    const details = { contact: $('host-contact').value.trim(), notice: $('host-notice').value.trim() };
    try {
      await invoke('set_recording_host', { details });
      saved = details;
      $('host-saved').textContent = details.contact ? 'Saved. The next recording uses these.' : 'Saved. Nothing can be recorded until someone is named.';
    } catch (e) {
      $('host-saved').textContent = String(e);
    }
    show();
  });
  window.addEventListener('focus', () => void load());
  void load();
})();

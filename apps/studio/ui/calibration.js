// The Calibration tab. The tool itself runs on the table surface, where the person can see
// the projector's light on the model; this tab opens and closes it and shows what is saved.
(() => {
  async function loadCalibration() {
    try {
      const state = await invoke('calibration_state');
      const saved = state.projector;
      let status;
      if (!state.site) status = 'Nothing is running. Open a table from Home first.';
      // A saved map view is a calibration too: the one a table brought from the old app carries (#793).
      else if (!saved && state.view)
        status = `${state.site} uses its saved table view. The projector's corners are not set yet: calibrate on the table to fit the picture to the model.`;
      else if (!saved) status = `${state.site} is not calibrated. The table is shown flat.`;
      else {
        const when = saved.saved_at ? ` on ${new Date(saved.saved_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' })}` : '';
        const error = typeof saved.error_px === 'number' ? `, average error ${saved.error_px.toFixed(1)} px` : '';
        status = `${state.site} was calibrated${when}${error}.`;
      }
      $('calibration-status').textContent = status;
      // The saved view as a compact compass: north as it lies on the table, then bearing and zoom.
      if (state.site && state.view) $('calibration-status').prepend(compass(state.view));
      $('calibration-start').textContent = saved ? 'Calibrate again on the table' : 'Start calibrating on the table';
      $('calibration-start').disabled = $('calibration-stop').disabled = !state.table;
      $('calibration-clear').disabled = !saved;
      $('calibration-hint').textContent = state.site && !state.table ? 'No window is showing the table. Give a display the table under Screens, then Present from the editor.' : '';
    } catch (e) {
      showError(String(e));
    }
  }
  window.loadCalibration = loadCalibration;

  /** A pill with a north arrow turned as north lies on the table, the bearing and the zoom. */
  function compass(view) {
    const pill = document.createElement('span');
    pill.className = 'status-pill compass-pill';
    pill.title = `Saved table view: centre ${view.center.lon.toFixed(5)}, ${view.center.lat.toFixed(5)}, bearing ${view.bearing.toFixed(2)}°, zoom ${view.zoom.toFixed(2)}`;
    // The table's up faces the bearing, so north sits that many degrees the other way.
    pill.innerHTML = `<svg viewBox="-8 -8 16 16" width="16" height="16" aria-hidden="true"><circle r="7" fill="none" stroke="currentColor" stroke-opacity=".35"/><g transform="rotate(${(-view.bearing).toFixed(1)})"><path d="M0 -6 L2.6 1.5 L0 0 L-2.6 1.5 Z" fill="var(--danger)"/><path d="M0 6 L2.6 1.5 L0 0 L-2.6 1.5 Z" fill="currentColor" fill-opacity=".45"/></g></svg>`;
    pill.append(`${Math.round(view.bearing)}° · zoom ${view.zoom.toFixed(1)}`);
    return pill;
  }

  const run = (command, args) => async () => {
    showError();
    try {
      await invoke(command, args);
    } catch (e) {
      showError(String(e));
    }
    await loadCalibration();
  };
  $('calibration-start').addEventListener('click', run('calibration_mode', { active: true }));
  // Done: the tool leaves the table and this window closes, as people expect of a Done (#813).
  $('calibration-stop').addEventListener('click', async () => {
    showError();
    try {
      await invoke('calibration_mode', { active: false });
    } catch (e) {
      showError(String(e));
      return;
    }
    await window.__TAURI__.window.getCurrentWindow().close();
  });
  $('calibration-clear').addEventListener('click', run('calibration_clear'));
  // Saving happens on the table; pick it up when the person comes back to this window.
  window.addEventListener('focus', () => !$('tab-calibration').hidden && loadCalibration());
})();

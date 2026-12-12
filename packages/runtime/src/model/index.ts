import type { Connection, ProjectorCalibration, Role } from '@mrstudio/sdk';

import type { TableView } from '../table/table.ts';
import { reportError } from '../shared/diagnostics.ts';
import { CalibrationTool } from './calibrate.ts';

/**
 * Turns the model surface on for a table view: loads the twin, follows the host's projector
 * calibration, and makes the calibration tool reachable. The tool opens with `?calibrate` in
 * the address, with Shift+C on the surface, or when a controller sends `calibration.mode`.
 */
export async function installModel(view: TableView, connection: Connection, role: Role, options: { remoteCalibration?: boolean } = {}): Promise<void> {
  const model = await view.attachModel();
  if (!model) {
    // No model view, so nothing can go through a calibration: a projected table that has one
    // stays dark rather than show the flat map unwarped (#1042).
    if (role !== 'table') return;
    const result = await connection.request<{ projector: ProjectorCalibration | null }>('calibration.get').catch(() => ({ projector: null }));
    if (result.projector) {
      view.withhold();
      reportError(new Error('the table is calibrated but its model view could not start (no WebGL), so it stays dark rather than project unwarped'));
    }
    return;
  }
  // The projected table uses the calibration. The dev surface is a flat preview unless asked otherwise.
  const query = new URLSearchParams(location.search);
  const follow = role === 'table' || query.has('projector');
  const load = async () => {
    const result = await connection.request<{ projector: ProjectorCalibration | null }>('calibration.get').catch(() => ({ projector: null }));
    model.setCalibration(result.projector, follow);
  };
  await load();
  connection.on('calibration', (p: { projector: ProjectorCalibration | null }) => model.setCalibration(p.projector, follow));
  connection.on('welcome', () => void load());

  const tool = new CalibrationTool(view.container, model, connection, view.site, role === 'table');
  // The editor's own map never takes the tool from a remote request: the editor asks for it on the projected table (#153).
  if (options.remoteCalibration !== false) {
    // Closed on the table itself (Close, Save, Esc): the controllers' Calibrate buttons hear it too (#198).
    // A close a controller asked for is not announced again: that second "off" could arrive after
    // the next "on" and shut the tool that had just opened (#1153).
    const close = tool.close.bind(tool);
    tool.close = () => {
      const open = tool.isOpen;
      close();
      if (open) void connection.request('calibration.mode', { active: false }).catch(() => {});
    };
    connection.on('calibration.mode', (p: { active: boolean }) => (p.active ? tool.open() : close()));
  }
  if (query.has('calibrate')) tool.open();
  window.addEventListener('keydown', (event) => {
    const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement;
    if (event.key === 'C' && event.shiftKey && !event.ctrlKey && !event.metaKey && !typing) tool.toggle();
  });
}

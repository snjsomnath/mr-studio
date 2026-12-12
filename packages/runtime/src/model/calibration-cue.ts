import { modelBoxOf, projectorHidesModel } from '@mrstudio/sdk';
import type { Connection, ProjectorCalibration } from '@mrstudio/sdk';

import { el } from '../controller/control-widgets.ts';
import { t } from '../shared/i18n.ts';

/**
 * A saved calibration that cannot show the model is not used: the table shows the flat map
 * instead of going blank (#1135, ModelView.setCalibration). This line on the controller says so,
 * and what to do, for as long as that calibration is the saved one. The table judges by the
 * twin; this by the corners the calibration was made from, which lie on the same model.
 */
export function calibrationCue(connection: Connection): HTMLElement {
  const cue = el('div', 'calibration-cue');
  cue.setAttribute('role', 'status');
  cue.hidden = true;
  const show = (projector: ProjectorCalibration | null | undefined) => {
    const box = projector ? modelBoxOf(projector.pairs ?? []) : null;
    const hidden = projector && box ? projectorHidesModel(projector.matrix, projector.image, box) : null;
    cue.hidden = !hidden;
    cue.textContent = hidden ? t('The saved projector calibration cannot be used ({why}), so the table shows the flat map. Press Calibrate and place points at different heights, such as roof corners.', { why: hidden }) : '';
  };
  const load = () => void connection.request<{ projector: ProjectorCalibration | null }>('calibration.get').then((r) => show(r.projector), () => {});
  connection.on('calibration', (p: { projector: ProjectorCalibration | null }) => show(p.projector));
  connection.on('welcome', load);
  load();
  return cue;
}

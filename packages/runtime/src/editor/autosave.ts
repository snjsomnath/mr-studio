/**
 * AutoSave on or off (#931), as in Word: the switch at the left of the title bar, the Save
 * button beside it while AutoSave is off, and the questions before discarding or leaving.
 *
 * The host keeps the save point (`save.*` requests, `save.changed`): with AutoSave off the
 * table still changes live on the projector and the controller, and its files are still
 * written, so nothing is lost if the app stops. Save moves the save point to now; Discard
 * goes back to it, as one step in the version history that Undo takes back.
 */
import type { Connection } from '@mrstudio/sdk';

import { el } from '../controller/controls.ts';
import { icon } from './icons.ts';
import { keys } from './ribbon/file-menu.ts';

/** Where saving stands, from the host. */
export interface SaveStatus {
  autosave: boolean;
  unsaved: boolean;
  /** When the save point was made, seconds since 1970, while AutoSave is off. */
  saved_at?: number;
  /** The kept revision that matches the save point, for Version history to mark. */
  saved?: number;
  /** The table follows a git repository (#1048): what it says is published to everyone who gets it. */
  repository?: boolean;
  /** After Discard: data files moved aside to `.mrstudio/discarded/`. */
  discarded?: { moved: string[]; folder?: string };
}

/** The time as the editor shows it. */
export const clock = (at: number): string => new Date(at * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** What the person chose when leaving a table with unsaved changes. */
export type LeaveChoice = 'save' | 'discard' | 'cancel';

export class AutoSave {
  /** Where saving stands; AutoSave on until the host says otherwise. */
  status: SaveStatus = { autosave: true, unsaved: false };
  /** The switch: `AutoSave ( ) On`. */
  readonly pill: HTMLButtonElement;
  /** Save, shown while AutoSave is off. */
  readonly saveButton: HTMLButtonElement;
  private readonly connection: Connection;
  private readonly listeners: ((status: SaveStatus) => void)[] = [];
  /** The host knows AutoSave (an older one does not: the switch stays hidden). */
  private known = false;

  constructor(connection: Connection) {
    this.connection = connection;
    this.pill = el('button', 'ed-autosave');
    this.pill.type = 'button';
    this.pill.setAttribute('role', 'switch');
    this.pill.hidden = true;
    this.pill.addEventListener('click', () => void this.set(!this.status.autosave));
    this.saveButton = el('button', 'ed-icon-button ed-save-button');
    this.saveButton.type = 'button';
    this.saveButton.append(icon('save', 16));
    this.saveButton.ariaLabel = 'Save';
    this.saveButton.hidden = true;
    this.saveButton.addEventListener('click', () => void this.save());
    connection.on('save.changed', (status: SaveStatus) => this.take(status));
    connection.on('welcome', () => void this.refresh());
    this.draw();
    void this.refresh();
  }

  /** Called with every change in where saving stands. */
  onChange(listener: (status: SaveStatus) => void): void {
    this.listeners.push(listener);
  }

  /** AutoSave is off and something changed since the last Save. */
  get unsaved(): boolean {
    return this.known && !this.status.autosave && this.status.unsaved;
  }

  /** AutoSave is off. */
  get off(): boolean {
    return this.known && !this.status.autosave;
  }

  async refresh(): Promise<void> {
    try {
      this.take(await this.connection.request<SaveStatus>('save.state'));
    } catch {
      // An older host: every change is saved as it is made, and there is no switch.
    }
  }

  /** Turns AutoSave on (which saves, as in Word) or off. */
  async set(on: boolean): Promise<void> {
    this.take(await this.connection.request<SaveStatus>('save.autosave', { on }));
  }

  /** Save: the table as it is now becomes the saved version. Nothing to do with AutoSave on. */
  async save(): Promise<void> {
    if (!this.off) return;
    this.take(await this.connection.request<SaveStatus>('save.now'));
  }

  /** Discard: back to the saved version, after asking. Answers whether it was done. */
  async discard(ask = true): Promise<SaveStatus | null> {
    if (!this.unsaved) return null;
    if (ask && !(await confirmDiscard(this.status.saved_at))) return null;
    const status = await this.connection.request<SaveStatus>('save.discard');
    this.take(status);
    return status;
  }

  private take(status: SaveStatus): void {
    this.known = true;
    this.status = status;
    this.draw();
    for (const listener of this.listeners) listener(status);
  }

  private draw(): void {
    const on = this.status.autosave;
    this.pill.hidden = !this.known;
    this.pill.setAttribute('aria-checked', String(on));
    this.pill.classList.toggle('is-on', on);
    this.pill.replaceChildren(el('span', 'ed-autosave-label', 'AutoSave'), el('span', 'ed-autosave-track', on ? 'On' : 'Off'));
    this.pill.title = on
      ? 'AutoSave is on: every change is saved as you make it. Turn it off to try things out and keep the saved version until you press Save.'
      : `AutoSave is off: the table changes as you work, and Save (${keys('S')}) keeps the changes. File › Discard unsaved changes goes back to the saved version. Turning AutoSave on saves.`;
    this.saveButton.hidden = !this.known || on;
    this.saveButton.disabled = !this.status.unsaved;
    this.saveButton.title = this.status.unsaved ? `Save (${keys('S')})` : 'Saved: nothing has changed since';
  }
}

/** A question in the editor's own dialog style, as the app's webview may not show the browser's. */
function question(title: string, text: string, buttons: { label: string; value: string; primary?: boolean }[], cancel: string): Promise<string> {
  return new Promise((resolve) => {
    const dialog = el('dialog', 'ed-leave');
    dialog.append(el('h2', undefined, title), el('p', undefined, text));
    const actions = el('div', 'ed-leave-actions');
    const done = (answer: string): void => {
      dialog.close();
      dialog.remove();
      resolve(answer);
    };
    let primary: HTMLButtonElement | null = null;
    for (const b of buttons) {
      const node = el('button', `ed-button${b.primary ? ' is-primary' : ''}`, b.label);
      node.type = 'button';
      node.addEventListener('click', () => done(b.value));
      actions.append(node);
      if (b.primary) primary = node;
    }
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      done(cancel);
    });
    dialog.append(actions);
    (document.querySelector('.ed') ?? document.body).append(dialog);
    dialog.showModal();
    primary?.focus();
  });
}

/** Asks before Discard. */
export async function confirmDiscard(savedAt?: number): Promise<boolean> {
  const when = savedAt ? ` at ${clock(savedAt)}` : '';
  const answer = await question(
    'Discard unsaved changes?',
    `The table goes back to the version saved${when}. Undo or Version history can still bring the changes back, and data added since is kept in the table's discarded folder.`,
    [
      { label: 'Cancel', value: 'cancel' },
      { label: 'Discard changes', value: 'discard', primary: true },
    ],
    'cancel',
  );
  return answer === 'discard';
}

/** Asks before leaving a table with unsaved changes, as Word does. */
export async function askLeave(name: string): Promise<LeaveChoice> {
  return (await question(
    `Save changes to “${name}”?`,
    'AutoSave is off and the table has changes that are not saved. Don’t save puts it back to the saved version.',
    [
      { label: 'Cancel', value: 'cancel' },
      { label: 'Don’t save', value: 'discard' },
      { label: 'Save', value: 'save', primary: true },
    ],
    'cancel',
  )) as LeaveChoice;
}

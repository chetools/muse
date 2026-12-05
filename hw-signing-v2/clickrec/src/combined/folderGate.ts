/**
 * The folder gate for the combined Best Take app: recording cannot
 * start without a granted recordings folder, on a browser that can
 * grant one. There is no silent fallback to browser storage for a
 * project — the OPFS/blob tiers of the standalone app remain available
 * to that app only.
 */

export interface FolderGateInput {
  /** `window.showDirectoryPicker` exists (Chromium desktop). */
  fsAccessSupported: boolean;
  /** A recordings folder is granted and active for this session. */
  folderGranted: boolean;
  /** A stored folder handle exists but its permission has not been re-granted via a user gesture yet. */
  regrantPending: boolean;
  /** Whether the granted folder is the one the open project lives in; null when no project is open. */
  folderMatchesProject: boolean | null;
}

export type FolderGateCode =
  | 'ok'
  | 'unsupported-browser'
  | 'no-folder'
  | 'regrant-required'
  | 'folder-mismatch';

export interface FolderGateResult {
  canRecord: boolean;
  code: FolderGateCode;
  /** Plain explanation for the student when recording is blocked. */
  message: string;
}

export function assessFolderGate(input: FolderGateInput): FolderGateResult {
  if (!input.fsAccessSupported) {
    return {
      canRecord: false,
      code: 'unsupported-browser',
      message:
        'This browser cannot save recordings to a folder, so a Best Take project cannot be recorded here. Use Chrome or Edge on a laptop or desktop computer. Safari and Firefox cannot grant an app access to a folder.',
    };
  }
  if (input.regrantPending && !input.folderGranted) {
    return {
      canRecord: false,
      code: 'regrant-required',
      message:
        'Your recordings folder from a previous visit needs your permission again before recording can start. Use the Reconnect Folder button, which must come from a click, and approve access to the same folder.',
    };
  }
  if (!input.folderGranted) {
    return {
      canRecord: false,
      code: 'no-folder',
      message:
        'Choose a recordings folder before recording. First create a folder for recordings in Explorer or Finder — for example ClickRec Recordings inside Documents — then choose that folder here. Chrome blocks Documents, Downloads and Desktop themselves. Recordings are never saved only in the browser for a project: browser storage can be cleared or evicted, and it cannot move to another laptop.',
    };
  }
  if (input.folderMatchesProject === false) {
    return {
      canRecord: false,
      code: 'folder-mismatch',
      message:
        'The folder you granted is not the folder this project lives in. Reconnect the project’s own folder before recording, so sections of one submission are never split across two folders.',
    };
  }
  return { canRecord: true, code: 'ok', message: '' };
}

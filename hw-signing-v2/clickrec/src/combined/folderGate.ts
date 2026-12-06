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
        'This app works only in Google Chrome, because only Chrome gives a web page continuing access to a folder on your computer. Open this page in Chrome on a laptop or desktop computer to record.',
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
        'Choose the folder for this homework before recording. First make one folder for this homework — for example a folder named “CHE 234 \u2014 Homework 2” (any name you will recognise works) inside Documents (your file app: Explorer on Windows, Finder on a Mac) — then choose that folder here. The Documents folder itself cannot be chosen, but a folder inside it can. Everything for this homework \u2014 recordings and edits \u2014 is saved in that folder, not inside the browser, so the folder can be copied to another computer.',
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

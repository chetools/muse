import { describe, expect, it } from 'vitest';
import { assessFolderGate } from './folderGate';

const granted = {
  fsAccessSupported: true,
  folderGranted: true,
  regrantPending: false,
};

describe('assessFolderGate', () => {
  it('allows recording when a folder is granted', () => {
    expect(assessFolderGate(granted).canRecord).toBe(true);
  });

  it('allows recording for any granted folder — the granted folder is the project, so no folder can mismatch', () => {
    const result = assessFolderGate(granted);
    expect(result.canRecord).toBe(true);
    expect(result.code).toBe('ok');
  });

  it('blocks a browser without the File System Access API (non-Chromium)', () => {
    const result = assessFolderGate({ ...granted, fsAccessSupported: false });
    expect(result.canRecord).toBe(false);
    expect(result.code).toBe('unsupported-browser');
    expect(result.message).toContain('only in Google Chrome');
  });

  it('blocks recording with no folder granted, with no browser-storage fallback', () => {
    const result = assessFolderGate({ ...granted, folderGranted: false });
    expect(result.canRecord).toBe(false);
    expect(result.code).toBe('no-folder');
    expect(result.message).toContain('one folder for this homework');
  });

  it('blocks recording while a stored folder awaits re-grant via a user gesture', () => {
    const result = assessFolderGate({ ...granted, folderGranted: false, regrantPending: true });
    expect(result.canRecord).toBe(false);
    expect(result.code).toBe('regrant-required');
  });
});

import { describe, expect, it } from 'vitest';
import { assessFolderGate } from './folderGate';

const granted = {
  fsAccessSupported: true,
  folderGranted: true,
  regrantPending: false,
  folderMatchesProject: true,
};

describe('assessFolderGate', () => {
  it('allows recording when a matching folder is granted', () => {
    expect(assessFolderGate(granted).canRecord).toBe(true);
  });

  it('blocks a browser without the File System Access API (non-Chromium)', () => {
    const result = assessFolderGate({ ...granted, fsAccessSupported: false });
    expect(result.canRecord).toBe(false);
    expect(result.code).toBe('unsupported-browser');
    expect(result.message).toContain('only in Google Chrome');
  });

  it('blocks recording with no folder granted, with no browser-storage fallback', () => {
    const result = assessFolderGate({ ...granted, folderGranted: false, folderMatchesProject: null });
    expect(result.canRecord).toBe(false);
    expect(result.code).toBe('no-folder');
    expect(result.message).toContain('one folder for this homework');
  });

  it('blocks recording while a stored folder awaits re-grant via a user gesture', () => {
    const result = assessFolderGate({ ...granted, folderGranted: false, regrantPending: true });
    expect(result.canRecord).toBe(false);
    expect(result.code).toBe('regrant-required');
  });

  it('blocks recording when the granted folder is not the project folder', () => {
    const result = assessFolderGate({ ...granted, folderMatchesProject: false });
    expect(result.canRecord).toBe(false);
    expect(result.code).toBe('folder-mismatch');
  });
});

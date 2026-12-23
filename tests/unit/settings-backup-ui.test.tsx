import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  createTrainerDb,
  toggleStarDirection,
  type TrainerDb,
} from '../../src/modules/storage-backup';
import { SettingsPage } from '../../src/features/settings/SettingsPage';
import { useAppStore } from '../../src/stores/useAppStore';

const dbs: TrainerDb[] = [];

function freshDb(name: string): TrainerDb {
  const db = createTrainerDb(`settings-ui-${name}-${Date.now()}-${Math.random()}`);
  dbs.push(db);
  return db;
}

afterEach(async () => {
  await useAppStore.getState().disconnectSmartCube();
  while (dbs.length > 0) {
    const db = dbs.pop();
    if (db) {
      db.close();
      await db.delete();
    }
  }
});

describe('SettingsPage: 6-gesture CW remapper, U8 abort mode, and CFOP1 backup UI', () => {
  it('persists U8 abort mode & gesture remapping and generates a valid CFOP1 backup code', async () => {
    const db = freshDb('ui');
    await useAppStore.getState().init(db);
    await toggleStarDirection(db, 'F2L-1', 'BL', true);

    render(<SettingsPage />);

    // 1. Open Gestures subview from Settings Hub, verify only 6 CW gestures exist, change U8 abort mode & remap R4
    fireEvent.click(screen.getByRole('button', { name: /điều khiển 6 cử chỉ/i }));
    expect(screen.queryByLabelText(/gán chức năng cho U'4/i)).toBeNull();
    expect(screen.queryByLabelText(/gán chức năng cho R'4/i)).toBeNull();
    const u8Select = screen.getByLabelText(/hành vi khi xoay/i);
    fireEvent.change(u8Select, { target: { value: 'dnf' } });
    await waitFor(() => {
      expect(useAppStore.getState().settings.u8AbortMode).toBe('dnf');
    });

    const r4Select = screen.getByLabelText(/gán chức năng cho R4 ở playground-idle/i);
    fireEvent.change(r4Select, { target: { value: 'NAV_TRAINING' } });
    await waitFor(() => {
      expect(useAppStore.getState().settings.gestureConfig.maps['playground-idle'].R4).toBe(
        'NAV_TRAINING',
      );
    });

    // 2. Go back to Settings Hub and open Backup & Restore subview
    fireEvent.click(screen.getByRole('button', { name: /cài đặt/i }));
    fireEvent.click(screen.getByRole('button', { name: /sao lưu & chuyển máy/i }));

    // 3. Generate compact CFOP1 backup code via button
    const genBtn = screen.getByRole('button', { name: /tạo & copy mã/i });
    fireEvent.click(genBtn);

    const codeBox = await screen.findByTestId('generated-backup-code');
    const code = (codeBox as HTMLTextAreaElement).value;
    expect(code.startsWith('CFOP1')).toBe(true);

    // 4. Corrupted backup code shows inline validation error without altering existing data
    const pasteInput = screen.getByLabelText(/dán mã sao lưu từ thiết bị khác/i);
    fireEvent.change(pasteInput, { target: { value: 'CFOP1Z:corrupted_checksum.AAAA' } });
    fireEvent.click(screen.getByRole('button', { name: /khôi phục từ mã/i }));
    const alertEl = await screen.findByRole('alert');
    expect(alertEl.textContent).toMatch(/không hợp lệ|checksum/i);
    expect(useAppStore.getState().settings.u8AbortMode).toBe('dnf');

    // 5. Restore exported CFOP1 code into a brand-new cleared DB recovers stars, U8 mode & gesture remap
    const cleanDb = freshDb('restored');
    await useAppStore.getState().init(cleanDb);
    expect(useAppStore.getState().settings.u8AbortMode).toBe('cancel');

    fireEvent.change(pasteInput, { target: { value: code } });
    fireEvent.click(screen.getByRole('button', { name: /khôi phục từ mã/i }));
    await screen.findByText(/khôi phục thành công/i, {}, { timeout: 5000 });

    expect(useAppStore.getState().settings.u8AbortMode).toBe('dnf');
    expect(useAppStore.getState().settings.gestureConfig.maps['playground-idle'].R4).toBe(
      'NAV_TRAINING',
    );
    const restoredPref = await cleanDb.algPreferences.get('F2L-1::BL');
    expect(restoredPref?.starred).toBe(true);
  });
});

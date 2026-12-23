import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CubeConnectionPill } from '../../src/components/CubeConnectionPill';
import { MockGanCubeClient } from '../../src/modules/gan-ble';
import { createTrainerDb, type TrainerDb } from '../../src/modules/storage-backup';
import { useAppStore } from '../../src/stores/useAppStore';

const dbs: TrainerDb[] = [];

afterEach(async () => {
  cleanup();
  await useAppStore.getState().disconnectSmartCube();
  useAppStore.setState({
    unexpectedDisconnect: false,
    lastConnectedDeviceName: null,
    lastConnectedWasMock: false,
    toast: null,
  });
  while (dbs.length > 0) {
    const db = dbs.pop();
    if (db) {
      db.close();
      await db.delete();
    }
  }
});

describe('Unexpected BLE disconnect detection & 1-tap Reconnect', () => {
  it('surfaces 1-tap Kết nối lại pill on unexpected cube sleep/drop and reconnects cleanly on click', async () => {
    const db = createTrainerDb(`ble-reconnect-${Date.now()}`);
    dbs.push(db);
    await useAppStore.getState().init(db);
    await useAppStore.getState().connectSmartCube(true);

    render(<CubeConnectionPill />);
    expect(screen.getByText('92%')).toBeTruthy();

    const mock = useAppStore.getState().client as MockGanCubeClient;
    expect(mock).toBeInstanceOf(MockGanCubeClient);

    // Simulate GAN i4 auto-sleep / BLE drop (NOT intentional disconnect)
    act(() => {
      mock.simulateUnexpectedDisconnect();
    });

    expect(useAppStore.getState().connectionStatus).toBe('disconnected');
    expect(useAppStore.getState().unexpectedDisconnect).toBe(true);
    expect(useAppStore.getState().lastConnectedDeviceName).toBe('GAN-i4-MOCK');
    expect(useAppStore.getState().toast?.message).toContain('vừa ngắt kết nối');

    // Prominent 1-tap reconnect button appears in header
    const reconnectBtn = screen.getByTestId('ble-reconnect-btn');
    expect(reconnectBtn.textContent).toContain('Kết nối lại');

    // Clicking reconnect re-establishes the session and clears warning state
    fireEvent.click(reconnectBtn);
    await screen.findByText('92%');
    expect(useAppStore.getState().connectionStatus).toBe('connected');
    expect(useAppStore.getState().unexpectedDisconnect).toBe(false);
  });

  it('does NOT show unexpected reconnect warning when user intentionally clicks Disconnect', async () => {
    const db = createTrainerDb(`ble-intentional-${Date.now()}`);
    dbs.push(db);
    await useAppStore.getState().init(db);
    await useAppStore.getState().connectSmartCube(true);

    render(<CubeConnectionPill />);
    await act(async () => {
      await useAppStore.getState().disconnectSmartCube();
    });

    expect(useAppStore.getState().connectionStatus).toBe('disconnected');
    expect(useAppStore.getState().unexpectedDisconnect).toBe(false);
    expect(screen.queryByTestId('ble-reconnect-btn')).toBeNull();
    expect(screen.getByText('Connect')).toBeTruthy();
  });
});

import { parseAndroidUiXml } from '../diff/ui-diff.js';
import type { DeviceInfo, UiNode } from '../types.js';
import { runBuffer, runText } from './exec.js';
import type { DeviceDriver } from './types.js';

const KEY_MAP: Record<string, string> = {
  back: 'KEYCODE_BACK',
  home: 'KEYCODE_HOME',
  enter: 'KEYCODE_ENTER',
  recents: 'KEYCODE_APP_SWITCH',
  delete: 'KEYCODE_DEL',
  tab: 'KEYCODE_TAB',
};

export class AndroidDriver implements DeviceDriver {
  readonly platform = 'android' as const;

  async listDevices(): Promise<DeviceInfo[]> {
    let output: string;
    try {
      output = await runText('adb', ['devices', '-l']);
    } catch {
      return [];
    }

    const lines = output.split('\n').slice(1);
    const devices: DeviceInfo[] = [];

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      const parts = line.split(/\s+/);
      const id = parts[0];
      const state = parts[1];
      if (!id || !state) continue;

      const modelMatch = line.match(/model:([^\s]+)/);
      const name = modelMatch ? modelMatch[1].replace(/_/g, ' ') : id;
      const kind = id.startsWith('emulator-') ? 'emulator' : 'physical';

      devices.push({ id, platform: 'android', kind, name, state });
    }

    return devices;
  }

  async captureScreen(deviceId: string): Promise<Buffer> {
    return runBuffer('adb', ['-s', deviceId, 'exec-out', 'screencap', '-p']);
  }

  async getUiTree(deviceId: string): Promise<UiNode[]> {
    const dumpPath = '/sdcard/mprobe_ui.xml';
    await runText('adb', [
      '-s',
      deviceId,
      'shell',
      'uiautomator',
      'dump',
      dumpPath,
    ]);
    const xml = await runText('adb', ['-s', deviceId, 'exec-out', 'cat', dumpPath]);
    return parseAndroidUiXml(xml);
  }

  async tap(deviceId: string, x: number, y: number): Promise<void> {
    await runText('adb', [
      '-s',
      deviceId,
      'shell',
      'input',
      'tap',
      String(Math.round(x)),
      String(Math.round(y)),
    ]);
  }

  async swipe(
    deviceId: string,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    durationMs = 300
  ): Promise<void> {
    await runText('adb', [
      '-s',
      deviceId,
      'shell',
      'input',
      'swipe',
      String(Math.round(x1)),
      String(Math.round(y1)),
      String(Math.round(x2)),
      String(Math.round(y2)),
      String(Math.round(durationMs)),
    ]);
  }

  async inputText(deviceId: string, text: string): Promise<void> {
    const escaped = text.replace(/ /g, '%s');
    await runText('adb', ['-s', deviceId, 'shell', 'input', 'text', escaped]);
  }

  async pressKey(deviceId: string, key: string): Promise<void> {
    const keycode = KEY_MAP[key.toLowerCase()] ?? key;
    await runText('adb', ['-s', deviceId, 'shell', 'input', 'keyevent', keycode]);
  }
}

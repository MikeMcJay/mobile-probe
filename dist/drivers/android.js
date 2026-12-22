import { parseAndroidUiXml } from '../diff/ui-diff.js';
import { runBuffer, runText } from './exec.js';
const KEY_MAP = {
    back: 'KEYCODE_BACK',
    home: 'KEYCODE_HOME',
    enter: 'KEYCODE_ENTER',
    recents: 'KEYCODE_APP_SWITCH',
    delete: 'KEYCODE_DEL',
    tab: 'KEYCODE_TAB',
};
export class AndroidDriver {
    platform = 'android';
    async listDevices() {
        let output;
        try {
            output = await runText('adb', ['devices', '-l']);
        }
        catch {
            return [];
        }
        const lines = output.split('\n').slice(1);
        const devices = [];
        for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line)
                continue;
            const parts = line.split(/\s+/);
            const id = parts[0];
            const state = parts[1];
            if (!id || !state)
                continue;
            const modelMatch = line.match(/model:([^\s]+)/);
            const name = modelMatch ? modelMatch[1].replace(/_/g, ' ') : id;
            const kind = id.startsWith('emulator-') ? 'emulator' : 'physical';
            devices.push({ id, platform: 'android', kind, name, state });
        }
        return devices;
    }
    async captureScreen(deviceId) {
        return runBuffer('adb', ['-s', deviceId, 'exec-out', 'screencap', '-p']);
    }
    async getUiTree(deviceId) {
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
    async tap(deviceId, x, y) {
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
    async swipe(deviceId, x1, y1, x2, y2, durationMs = 300) {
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
    async inputText(deviceId, text) {
        const escaped = text.replace(/ /g, '%s');
        await runText('adb', ['-s', deviceId, 'shell', 'input', 'text', escaped]);
    }
    async pressKey(deviceId, key) {
        const keycode = KEY_MAP[key.toLowerCase()] ?? key;
        await runText('adb', ['-s', deviceId, 'shell', 'input', 'keyevent', keycode]);
    }
}

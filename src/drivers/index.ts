import type { DeviceInfo, Platform } from '../types.js';
import { AndroidDriver } from './android.js';
import { IosDriver } from './ios.js';
import { IosWdaDriver } from './ios-wda.js';
import type { DeviceDriver } from './types.js';

const androidDriver = new AndroidDriver();
const iosDriver = new IosDriver();
const iosWdaDriver = new IosWdaDriver();

export function getDriver(platform: Platform, device?: DeviceInfo): DeviceDriver {
  if (platform === 'android') return androidDriver;
  if (device?.kind === 'physical' || device?.id.startsWith('wda:')) {
    return iosWdaDriver;
  }
  return iosDriver;
}

export async function listAllDevices(platform?: Platform): Promise<DeviceInfo[]> {
  if (platform === 'android') return androidDriver.listDevices();
  if (platform === 'ios') {
    const [simulators, wdaDevices] = await Promise.all([
      iosDriver.listDevices(),
      iosWdaDriver.listDevices(),
    ]);
    return [...simulators, ...wdaDevices];
  }
  const [android, simulators, wdaDevices] = await Promise.all([
    androidDriver.listDevices(),
    iosDriver.listDevices(),
    iosWdaDriver.listDevices(),
  ]);
  return [...android, ...simulators, ...wdaDevices];
}

export async function resolveDevice(
  deviceId?: string,
  platform?: Platform
): Promise<{ device: DeviceInfo; driver: DeviceDriver }> {
  const devices = await listAllDevices(platform);
  if (devices.length === 0) {
    throw new Error(
      platform
        ? `No connected ${platform} devices found.`
        : 'No connected Android or iOS devices found.'
    );
  }

  const device = deviceId
    ? devices.find((d) => d.id === deviceId)
    : devices.find((d) => d.state === 'device' || d.state === 'booted') ?? devices[0];

  if (!device) {
    throw new Error(`Device "${deviceId}" not found.`);
  }

  return { device, driver: getDriver(device.platform, device) };
}

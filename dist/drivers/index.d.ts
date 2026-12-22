import type { DeviceInfo, Platform } from '../types.js';
import type { DeviceDriver } from './types.js';
export declare function getDriver(platform: Platform, device?: DeviceInfo): DeviceDriver;
export declare function listAllDevices(platform?: Platform): Promise<DeviceInfo[]>;
export declare function resolveDevice(deviceId?: string, platform?: Platform): Promise<{
    device: DeviceInfo;
    driver: DeviceDriver;
}>;

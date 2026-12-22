#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { Command } from 'commander';
import { diffImageBuffers } from './diff/frame-diff.js';
import { listAllDevices } from './drivers/index.js';
import { startMcpServer } from './mcp.js';
import { ProbeSession } from './session.js';
import type { Platform, Rect, SwipeDirection } from './types.js';
import { VERSION } from './version.js';

const program = new Command();

program
  .name('mprobe')
  .description('Low-token, low-latency UI diff & motion tool for Android and iOS (CLI + MCP).')
  .version(VERSION);

program
  .command('devices')
  .description('List connected Android & iOS devices')
  .option('-p, --platform <platform>', 'android or ios')
  .action(async (opts: { platform?: Platform }) => {
    const devices = await listAllDevices(opts.platform);
    console.log(JSON.stringify(devices, null, 2));
  });

program
  .command('snapshot')
  .description('Capture frame metadata and compact UI tree')
  .option('-d, --device <id>', 'Device ID / UDID')
  .option('-p, --platform <platform>', 'android or ios')
  .option('--no-ui', 'Skip UI tree extraction')
  .action(async (opts: { device?: string; platform?: Platform; ui: boolean }) => {
    const session = new ProbeSession();
    const res = await session.snapshot(opts.device, opts.platform, opts.ui);
    console.log(JSON.stringify(res));
  });

program
  .command('swipe')
  .description('Swipe in a direction and return compact motion/diff JSON')
  .argument('<direction>', 'up | down | left | right')
  .option('-d, --device <id>', 'Device ID / UDID')
  .option('-p, --platform <platform>', 'android or ios')
  .option('--region <x,y,w,h>', 'Restrict diff to region of interest')
  .option('--duration <ms>', 'Swipe duration in ms', '300')
  .option('--settle <ms>', 'Initial wait after swipe before capture (ms)')
  .option('--no-settle-wait', 'Disable multi-frame settle polling and use a single capture')
  .option('--settle-timeout <ms>', 'Max wait for screen to settle in ms', '4000')
  .option('--settle-interval <ms>', 'Delay between settle poll frames in ms', '120')
  .option('--settle-threshold <pct>', 'Changed pixel % threshold for settled frames', '0.5')
  .option('--with-ui-diff', 'Also compute UI tree diff', false)
  .action(
    async (
      direction: SwipeDirection,
      opts: {
        device?: string;
        platform?: Platform;
        region?: string;
        duration: string;
        settle?: string;
        settleWait: boolean;
        settleTimeout: string;
        settleInterval: string;
        settleThreshold: string;
        withUiDiff: boolean;
      }
    ) => {
      const session = new ProbeSession();
      const res = await session.swipeDirection(direction, {
        deviceId: opts.device,
        platform: opts.platform,
        region: parseRegion(opts.region),
        durationMs: Number(opts.duration),
        ...(opts.settle !== undefined ? { settleMs: Number(opts.settle) } : {}),
        waitForSettle: opts.settleWait,
        settleTimeoutMs: Number(opts.settleTimeout),
        settleIntervalMs: Number(opts.settleInterval),
        settleThresholdPct: Number(opts.settleThreshold),
        includeUiDiff: opts.withUiDiff,
      });
      console.log(JSON.stringify(res));
    }
  );

program
  .command('tap')
  .description('Tap coordinates and return compact screen & UI diff JSON')
  .argument('<x>', 'X coordinate')
  .argument('<y>', 'Y coordinate')
  .option('-d, --device <id>', 'Device ID / UDID')
  .option('-p, --platform <platform>', 'android or ios')
  .option('--region <x,y,w,h>', 'Restrict diff to region of interest')
  .option('--settle <ms>', 'Initial wait after tap before capture (ms)')
  .option('--no-settle-wait', 'Disable multi-frame settle polling and use a single capture')
  .option('--settle-timeout <ms>', 'Max wait for screen to settle in ms', '4000')
  .option('--settle-interval <ms>', 'Delay between settle poll frames in ms', '120')
  .option('--settle-threshold <pct>', 'Changed pixel % threshold for settled frames', '0.5')
  .option('--no-ui-diff', 'Skip UI tree diff')
  .action(
    async (
      x: string,
      y: string,
      opts: {
        device?: string;
        platform?: Platform;
        region?: string;
        settle?: string;
        settleWait: boolean;
        settleTimeout: string;
        settleInterval: string;
        settleThreshold: string;
        uiDiff: boolean;
      }
    ) => {
      const session = new ProbeSession();
      const res = await session.tapAndDiff(Number(x), Number(y), {
        deviceId: opts.device,
        platform: opts.platform,
        region: parseRegion(opts.region),
        ...(opts.settle !== undefined ? { settleMs: Number(opts.settle) } : {}),
        waitForSettle: opts.settleWait,
        settleTimeoutMs: Number(opts.settleTimeout),
        settleIntervalMs: Number(opts.settleInterval),
        settleThresholdPct: Number(opts.settleThreshold),
        includeUiDiff: opts.uiDiff,
      });
      console.log(JSON.stringify(res));
    }
  );

program
  .command('diff')
  .description('Compare two local screenshots and output compact motion/diff JSON')
  .argument('<before>', 'Path to before image')
  .argument('<after>', 'Path to after image')
  .option('--direction <dir>', 'Expected swipe direction (up|down|left|right)')
  .option('--region <x,y,w,h>', 'Restrict diff to region of interest')
  .action(
    async (
      beforePath: string,
      afterPath: string,
      opts: { direction?: SwipeDirection; region?: string }
    ) => {
      const [beforeBuf, afterBuf] = await Promise.all([
        readFile(beforePath),
        readFile(afterPath),
      ]);
      const res = await diffImageBuffers(
        beforeBuf,
        afterBuf,
        { region: parseRegion(opts.region) },
        { expectedDirection: opts.direction }
      );
      console.log(JSON.stringify(res));
    }
  );

program
  .command('mcp')
  .description('Start the mobile-probe MCP server over stdio')
  .action(async () => {
    await startMcpServer();
  });

function parseRegion(raw?: string): Rect | undefined {
  if (!raw) return undefined;
  const parts = raw.split(',').map((n) => Number(n.trim()));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) {
    throw new Error(`Invalid --region "${raw}". Expected x,y,width,height`);
  }
  return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
}

program.parseAsync(process.argv).catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(JSON.stringify({ error: message }));
  process.exit(1);
});

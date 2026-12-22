import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const execFileAsync = promisify(execFile);
export async function runText(cmd, args, timeoutMs = 15_000) {
    const { stdout } = await execFileAsync(cmd, args, {
        timeout: timeoutMs,
        maxBuffer: 16 * 1024 * 1024,
    });
    return stdout;
}
export async function runBuffer(cmd, args, timeoutMs = 15_000) {
    const { stdout } = await execFileAsync(cmd, args, {
        timeout: timeoutMs,
        encoding: 'buffer',
        maxBuffer: 32 * 1024 * 1024,
    });
    return stdout;
}

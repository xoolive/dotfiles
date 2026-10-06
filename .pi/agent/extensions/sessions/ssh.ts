import { spawn } from "node:child_process";

const TIMEOUT = 60_000;
const MAX_STDERR = 64 * 1024;

export function runRemote(host: string, script: string, maxStdout: number): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		const child = spawn("ssh", ["-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "--", host, "node", "-"], { stdio: ["pipe", "pipe", "pipe"] });
		const stdout: Buffer[] = [], stderr: Buffer[] = [];
		let outBytes = 0, errBytes = 0, settled = false, overflow = false;
		const finish = (error?: Error, output?: Buffer) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			error ? reject(error) : resolve(output!);
		};
		const timer = setTimeout(() => { child.kill("SIGTERM"); finish(new Error(`SSH timed out after ${TIMEOUT / 1000} seconds`)); }, TIMEOUT);
		child.stdout.on("data", (chunk: Buffer) => {
			outBytes += chunk.length;
			if (outBytes > maxStdout) { overflow = true; child.kill("SIGTERM"); return; }
			stdout.push(chunk);
		});
		child.stderr.on("data", (chunk: Buffer) => {
			const kept = chunk.subarray(0, Math.max(0, MAX_STDERR - errBytes));
			stderr.push(kept); errBytes += kept.length;
		});
		child.on("error", finish);
		child.on("close", (code) => {
			if (settled) return;
			if (overflow) return finish(new Error("Remote response is too large"));
			if (code !== 0) {
				const detail = Buffer.concat(stderr).toString("utf8").trim();
				return finish(new Error(`SSH failed (${code ?? "signal"})${detail ? `: ${detail}` : ""}`));
			}
			finish(undefined, Buffer.concat(stdout));
		});
		child.stdin.end(script);
	});
}

export function framedJson(output: Buffer, marker: string): { metadata: unknown; content: Buffer } {
	const prefix = Buffer.from(marker);
	const start = output.indexOf(prefix);
	if (start < 0 || (start > 0 && output[start - 1] !== 10)) throw new Error("Remote host returned invalid metadata");
	const end = output.indexOf(10, start);
	if (end < 0) throw new Error("Remote host returned incomplete metadata");
	try { return { metadata: JSON.parse(output.subarray(start + prefix.length, end).toString("utf8")), content: output.subarray(end + 1) }; }
	catch { throw new Error("Remote host returned invalid metadata"); }
}

import { SessionManager } from "@earendil-works/pi-coding-agent";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import type { SessionRow } from "./types.ts";

function command(name: string, args: string[]): Promise<string> {
	return new Promise((done) => { const child = spawn(name, args, { stdio: ["ignore", "pipe", "ignore"] }); const out: Buffer[] = []; child.stdout.on("data", (x: Buffer) => out.push(x)); child.on("error", () => done("")); child.on("close", () => done(Buffer.concat(out).toString())); });
}

async function activeCwds(): Promise<Map<string, string[]>> {
	const pids = (await command("pgrep", ["-x", "pi"])).split(/\s+/).filter((pid) => /^\d+$/.test(pid));
	const values = await Promise.all(pids.map(async (pid) => ({ pid, out: await command("lsof", ["-n", "-p", pid, "-a", "-d", "cwd", "-Fn"]) })));
	const result = new Map<string, string[]>();
	for (const { pid, out } of values) { const cwd = out.split("\n").find((x) => x.startsWith("n"))?.slice(1); if (cwd) result.set(resolve(cwd), [...(result.get(resolve(cwd)) ?? []), pid]); }
	return result;
}

export function assignActivePids(rows: SessionRow[], active: Map<string, string[]>): SessionRow[] {
	const groups = new Map<string, SessionRow[]>();
	for (const row of rows) { row.activePids = []; const cwd = resolve(row.session.cwd); groups.set(cwd, [...(groups.get(cwd) ?? []), row]); }
	for (const [cwd, pids] of active) (groups.get(cwd) ?? []).sort((a, b) => b.session.modified.getTime() - a.session.modified.getTime()).slice(0, pids.length).forEach((row, index) => row.activePids.push(pids[index]));
	return rows;
}

export async function listLocalSessions(): Promise<SessionRow[]> {
	const [sessions, active] = await Promise.all([SessionManager.listAll(), activeCwds()]);
	return assignActivePids(sessions.map((session) => ({ session, activePids: [] })), active).sort((a, b) => Number(b.activePids.length > 0) - Number(a.activePids.length > 0) || b.session.modified.getTime() - a.session.modified.getTime());
}

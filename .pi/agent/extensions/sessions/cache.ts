import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";

export async function cacheRemoteSession(host: string, sourcePath: string, content: Buffer): Promise<string> {
	const hostKey = createHash("sha256").update(host).digest("hex").slice(0, 16);
	const contentKey = createHash("sha256").update(content).digest("hex").slice(0, 16);
	const stem = basename(sourcePath).replace(/\.jsonl$/i, "");
	const target = resolve(getAgentDir(), "sync-cache", hostKey, `${stem}-${contentKey}.jsonl`);
	const temporary = `${target}.tmp-${process.pid}-${randomUUID()}`;
	await mkdir(dirname(target), { recursive: true });
	try {
		await writeFile(temporary, content, { flag: "wx", mode: 0o600 });
		try { await link(temporary, target); }
		catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
			if (!(await readFile(target)).equals(content)) throw new Error("Session cache hash collision or corruption");
		}
	} finally { await rm(temporary, { force: true }); }
	return target;
}

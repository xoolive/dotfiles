import { homedir } from "node:os";
import { isAbsolute, relative, resolve, sep } from "node:path";

const OVERRIDES: Record<string, { local: string; remote: string }> = {
	tiger: { local: "Library/CloudStorage/Dropbox/slides/tutorial", remote: "Documents/Dropbox/slides/tutorial" },
};

export function parseRemote(value: string, required = false): string | undefined {
	const remote = value.trim();
	if (!remote && required) throw new Error("Usage: /sync <remote>");
	if (!remote) return undefined;
	if (remote.startsWith("-") || /[\s\0]/.test(remote)) throw new Error("Remote must be a single SSH host or user@host without options");
	return remote;
}

export function remoteCwdForLocal(remote: string, cwd: string): string {
	const rel = relative(resolve(homedir()), resolve(cwd));
	if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new Error(`Current directory is outside the local home directory: ${cwd}`);
	const local = rel.split(sep).join("/");
	const override = OVERRIDES[remote];
	if (!override) return local;
	if (local !== override.local) throw new Error(`/sync ${remote} is only configured for ~/${override.local}`);
	return override.remote;
}

export function localCwdForRemote(remote: string, remoteHome: string, remoteCwd: string): string | undefined {
	const rel = relative(resolve(remoteHome), resolve(remoteCwd));
	if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return undefined;
	const remoteRelative = rel.split(sep).join("/");
	const override = OVERRIDES[remote];
	return resolve(homedir(), override?.remote === remoteRelative ? override.local : remoteRelative);
}

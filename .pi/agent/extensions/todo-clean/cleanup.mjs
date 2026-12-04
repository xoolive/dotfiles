// The rpiv-todo replay contract stores complete snapshots in branch entries.
const statuses = new Set(["pending", "in_progress", "completed", "deleted"]);
function validSnapshot(data) {
  return data && Number.isSafeInteger(data.nextId) && Array.isArray(data.tasks) && data.tasks.every(t =>
    t && Number.isSafeInteger(t.id) && typeof t.subject === "string" && statuses.has(t.status) &&
    [t.description, t.activeForm, t.owner].every(v => v === undefined || typeof v === "string") &&
    (t.blockedBy === undefined || (Array.isArray(t.blockedBy) && t.blockedBy.every(Number.isSafeInteger))) &&
    (t.metadata === undefined || (t.metadata !== null && typeof t.metadata === "object"))
  );
}

export function latestSnapshot(entries) {
  let snapshot, legacy;
  for (const e of entries) {
    if (e.type === "custom" && e.customType === "rpiv-todo-state" && validSnapshot(e.data)) snapshot = e.data;
    if (e.type === "message" && e.message?.role === "toolResult" && e.message.toolName === "todo" && validSnapshot(e.message.details)) legacy = e.message.details;
  }
  return snapshot ?? legacy;
}

export function cleanCompleted(snapshot) {
  const required = new Set(snapshot.tasks.filter(t => t.status === "pending" || t.status === "in_progress").flatMap(t => t.blockedBy ?? []));
  let cleaned = 0, retained = 0;
  const tasks = snapshot.tasks.map(t => {
    if (t.status !== "completed") return t;
    if (required.has(t.id)) { retained++; return t; }
    cleaned++;
    return { ...t, status: "deleted" };
  });
  return { tasks, nextId: snapshot.nextId, cleaned, retained };
}

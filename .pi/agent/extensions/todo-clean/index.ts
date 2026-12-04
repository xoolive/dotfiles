import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { cleanCompleted, latestSnapshot } from "./cleanup.mjs";

export default function (pi: ExtensionAPI) {
  pi.registerCommand("todo-clean", {
    description: "Masquer les tâches terminées de la branche courante sans toucher aux tâches actives",
    handler: async (_args, ctx) => {
      await ctx.waitForIdle();
      const snapshot = latestSnapshot(ctx.sessionManager.getBranch());
      if (!snapshot) {
        ctx.ui.notify("Aucune tâche à nettoyer dans cette branche.", "info");
        return;
      }
      const { tasks, nextId, cleaned, retained } = cleanCompleted(snapshot);
      if (!cleaned) {
        ctx.ui.notify(retained ? `${retained} tâche(s) terminée(s) conservée(s) : encore référencées par des tâches actives.` : "Aucune tâche terminée à nettoyer.", "info");
        return;
      }
      pi.appendEntry("rpiv-todo-state", { action: "list", params: {}, tasks, nextId });
      ctx.ui.notify(`${cleaned} tâche(s) terminée(s) masquée(s)${retained ? ` ; ${retained} conservée(s) comme dépendances` : ""}. Rechargement des extensions…`, "info");
      // rpiv-todo replays branch snapshots at session_start; reload updates its
      // in-memory store and overlay without relying on package-private modules.
      await ctx.reload();
    },
  });
}

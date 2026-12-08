import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export async function audit(
  supabase: SupabaseClient,
  actorId: string,
  action: string,
  entityType: string,
  entityId: string | null,
  details: Record<string, unknown> = {},
) {
  const { error } = await supabase
    .from("audit_logs")
    .insert({ actor_id: actorId, action, entity_type: entityType, entity_id: entityId, details });
  if (error) console.error("audit log failed", action, error.message);
}

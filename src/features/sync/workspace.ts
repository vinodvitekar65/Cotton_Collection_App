import { getDatabase } from '@/src/db/database';
import { supabase } from '@/src/services/supabase';
import { notifySyncedDataChanged } from '@/src/features/sync/revision';

export type ActiveWorkspace = { id: string; name: string };

/** Resolve the signed-in account's existing workspace on a new device.
 * This lets the same account use the app on two phones without entering an
 * invitation code on the second phone. */
export async function resolveAccountWorkspace(): Promise<ActiveWorkspace | null> {
  if (!supabase) return null;
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!session) return null;

  const db = await getDatabase();
  const settings = await db.getAllAsync<{ key: string; value: string }>(
    "SELECT key,value FROM app_settings WHERE key IN ('workspace_id','workspace_account_id')",
  );
  const savedId = settings.find((item) => item.key === 'workspace_id')?.value;
  const savedAccountId = settings.find((item) => item.key === 'workspace_account_id')?.value;
  if (savedAccountId && savedAccountId !== session.user.id) {
    throw new Error('This device is linked to a different signed-in account. Sign in with the same account used on the other phone, then open Shared workspace.');
  }

  let workspace: ActiveWorkspace | null = null;
  if (savedId) {
    const { data, error } = await supabase.from('workspaces').select('id,name').eq('id', savedId).maybeSingle();
    if (error) throw error;
    if (data?.id && data.name) workspace = { id: data.id, name: data.name };
  }

  // A fresh install on the second phone has no local workspace ID. Find the
  // signed-in owner's workspace. RLS only returns workspaces this user can see.
  if (!workspace && !savedId) {
    const { data, error } = await supabase.from('workspaces').select('id,name')
      .eq('owner_id', session.user.id).eq('is_active', true).order('created_at').limit(1).maybeSingle();
    if (error) throw error;
    if (data?.id && data.name) workspace = { id: data.id, name: data.name };
  }

  if (!workspace) return null;
  const oldName = settings.find((item) => item.key === 'workspace_name')?.value;
  const connectionChanged = savedId !== workspace.id || oldName !== workspace.name || savedAccountId !== session.user.id;
  await db.withTransactionAsync(async () => {
    await db.runAsync("INSERT INTO app_settings(key,value) VALUES('workspace_id',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=datetime('now')", workspace!.id);
    await db.runAsync("INSERT INTO app_settings(key,value) VALUES('workspace_name',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=datetime('now')", workspace!.name);
    await db.runAsync("INSERT INTO app_settings(key,value) VALUES('workspace_account_id',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=datetime('now')", session.user.id);
  });
  if (connectionChanged) notifySyncedDataChanged();
  return workspace;
}

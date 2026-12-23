// 持股同步到私人庫：原生外掛的橋接（android HoldSyncPlugin.java）。金鑰只交給原生端存，讀不回來。
import { Capacitor, registerPlugin } from "@capacitor/core";

export interface SyncInfo { tokenSet: boolean; repo: string }
interface Native {
  info(): Promise<SyncInfo>;
  configure(o: { token?: string; repo?: string }): Promise<SyncInfo>;
  clear(): Promise<SyncInfo>;
  test(): Promise<{ ok: boolean; code: string }>;
  push(o: { json: string }): Promise<{ ok: boolean; code: string }>;
}
const HoldSync = registerPlugin<Native>("HoldSync");
const native = () => Capacitor.isNativePlatform();

export async function syncInfo(): Promise<SyncInfo | undefined> { if (!native()) return undefined; try { return await HoldSync.info(); } catch { return undefined; } }
export async function syncConfigure(o: { token?: string; repo?: string }): Promise<SyncInfo | undefined> { if (!native()) return undefined; try { return await HoldSync.configure(o); } catch { return undefined; } }
export async function syncClear(): Promise<SyncInfo | undefined> { if (!native()) return undefined; try { return await HoldSync.clear(); } catch { return undefined; } }
export async function syncTest(): Promise<string> { if (!native()) return "old_app"; try { return (await HoldSync.test()).code; } catch { return "old_app"; } }
export async function syncPush(json: string): Promise<string> { if (!native()) return "old_app"; try { return (await HoldSync.push({ json })).code; } catch { return "old_app"; } }

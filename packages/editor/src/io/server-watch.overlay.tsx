/**
 * Liga o vigia do servidor do VNbobo (W17, ROB-06 — `server-watch.ts`) enquanto o editor está aberto. Invisível.
 */
import { useEffect } from 'react';
import { useEditorEnv } from '../app/env.tsx';
import type { OverlayDef } from '../app/extensions.tsx';
import { installServerWatch } from './server-watch.ts';

function ServerWatchHost() {
  const env = useEditorEnv();
  useEffect(() => {
    const w = installServerWatch(env.store);
    return () => w.dispose();
  }, [env.store]);
  return null;
}

// W20: sem servidor não há o que vigiar (`needsServer`)
export const OVERLAYS: readonly OverlayDef[] = [
  { id: 'io.serverWatch', order: 0, component: ServerWatchHost, needsServer: true },
];

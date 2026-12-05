/**
 * Recomendações do pack para a instância do launcher: memória e argumentos Java. O zip do Prism nasce com elas;
 * nas atualizações o Workbench Sync só compara e avisa (o launcher guarda a configuração da instância).
 */

import type { Loader } from './mods.ts';

export interface InstanceSettings {
  /** Memória máxima recomendada, em MB (0 ou ausente = sem recomendação) */
  memoryMb?: number;
  /** Abaixo disso o pack não roda direito, em MB */
  minMemoryMb?: number;
  /** Argumentos Java extras (ex.: flags do coletor de lixo) */
  javaArgs?: string;
}

export const MAX_MEMORY_MB = 64 * 1024;
export const MAX_JAVA_ARGS = 1000;

/** Normaliza o que veio do site: números inteiros dentro dos limites, argumentos numa linha só. */
export function cleanInstanceSettings(s: unknown): InstanceSettings {
  const o = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
  const mem = (v: unknown) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) && n >= 512 && n <= MAX_MEMORY_MB ? n : undefined;
  };
  const out: InstanceSettings = {};
  const memoryMb = mem(o.memoryMb);
  const minMemoryMb = mem(o.minMemoryMb);
  if (memoryMb) out.memoryMb = memoryMb;
  if (minMemoryMb) out.minMemoryMb = memoryMb ? Math.min(minMemoryMb, memoryMb) : minMemoryMb;
  const args =
    typeof o.javaArgs === 'string'
      ? o.javaArgs
          .replace(/[\r\n\t]+/g, ' ')
          .trim()
          .slice(0, MAX_JAVA_ARGS)
      : '';
  if (args) out.javaArgs = args;
  return out;
}

export const sameInstanceSettings = (a: InstanceSettings = {}, b: InstanceSettings = {}) =>
  (a.memoryMb ?? 0) === (b.memoryMb ?? 0) && (a.minMemoryMb ?? 0) === (b.minMemoryMb ?? 0) && (a.javaArgs ?? '') === (b.javaArgs ?? '');

export const gb = (mb?: number) => (mb ? `${(mb / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} GB` : '—');

/** Componente do loader no mmc-pack.json do Prism/MultiMC */
export const PRISM_LOADER_UID: Record<Loader, string> = {
  neoforge: 'net.neoforged',
  forge: 'net.minecraftforge',
  fabric: 'net.fabricmc.fabric-loader',
  quilt: 'org.quiltmc.quilt-loader',
};

/** Comando de pré-lançamento do Prism: roda o Workbench Sync (fora de mods/) antes de o jogo abrir. */
export const prelaunchCommand = (link?: string) => `"$INST_JAVA" -jar "$INST_MC_DIR/workbench-sync.jar" prelaunch "$INST_MC_DIR" "$INST_DIR"${link ? ` "${link}"` : ''}`;

/** Valor no formato .cfg do Qt: entre aspas (com escapes) quando precisa. */
const qtValue = (v: string) => (/^[\w./:$@+-]*$/.test(v) ? v : `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`);

/** instance.cfg e mmc-pack.json de uma instância do Prism com o pack. */
export function prismInstanceFiles(o: { name: string; mcVersion: string; loader: Loader; loaderVersion: string; settings: InstanceSettings }) {
  const cfg: [string, string][] = [
    ['ConfigVersion', '1.3'],
    ['InstanceType', 'OneSix'],
    ['name', o.name],
    ['iconKey', 'default'],
    ['OverrideCommands', 'true'],
    ['PreLaunchCommand', prelaunchCommand()],
    ['PostExitCommand', ''],
    ['WrapperCommand', ''],
  ];
  if (o.settings.memoryMb) cfg.push(['OverrideMemory', 'true'], ['MinMemAlloc', String(Math.min(512, o.settings.memoryMb))], ['MaxMemAlloc', String(o.settings.memoryMb)]);
  if (o.settings.javaArgs) cfg.push(['OverrideJavaArgs', 'true'], ['JvmArgs', o.settings.javaArgs]);
  const instanceCfg = `[General]\n${cfg.map(([k, v]) => `${k}=${qtValue(v)}`).join('\n')}\n`;
  const components: Record<string, unknown>[] = [{ uid: 'net.minecraft', version: o.mcVersion, important: true }];
  if (o.loaderVersion) components.push({ uid: PRISM_LOADER_UID[o.loader], version: o.loaderVersion });
  const mmcPack = JSON.stringify({ components, formatVersion: 1 }, null, 4);
  return { instanceCfg, mmcPack };
}

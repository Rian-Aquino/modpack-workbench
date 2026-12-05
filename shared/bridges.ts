/**
 * Camadas de tradução: mods que fazem mods de outro loader (ou de outra versão do MC) rodarem no pack.
 *
 * Há dois jeitos de uma camada aparecer:
 * - Ponte de loader (lista abaixo): com ela no pack, mods de outro loader do mesmo MC passam a valer.
 *   Ex.: Sinytra Connector roda mods Fabric no NeoForge.
 * - Versão exata exigida (vem do Modrinth, sem cadastro): um mod nativo do pack exige uma versão
 *   específica de outro mod — essa versão vale mesmo sendo de outro loader/MC.
 *   Ex.: Roxy exige a voxy 0.2.16-beta para Fabric 1.21.11 e a faz rodar no NeoForge 1.21.1.
 */

import type { Loader } from './mods.ts';

export interface LoaderBridge {
  modId: string;
  name: string;
  /** Loaders onde a ponte roda (o loader do pack) */
  hosts: Loader[];
  /** Loaders cujos mods ela carrega */
  guests: Loader[];
}

export const LOADER_BRIDGES: LoaderBridge[] = [{ modId: 'mr-u58R1TMW', name: 'Sinytra Connector', hosts: ['neoforge', 'forge'], guests: ['fabric'] }];

/**
 * Dependências de mods traduzidos que, no loader do pack, são atendidas por outro mod.
 * Ex.: um mod Fabric exige o Fabric API; no NeoForge quem faz esse papel é o Forgified Fabric API.
 */
export const GUEST_SUBSTITUTES: { guest: Loader; hosts: Loader[]; dep: string; by: string; name: string }[] = [
  { guest: 'fabric', hosts: ['neoforge', 'forge'], dep: 'mr-P7dR8mSH', by: 'mr-Aqlf1Shp', name: 'Forgified Fabric API' },
];

/** Pontes que valem para o pack (estão nele e rodam no loader dele). */
export const activeBridges = (loader: string, modIds: string[]) => LOADER_BRIDGES.filter((b) => b.hosts.includes(loader as Loader) && modIds.includes(b.modId));

/** Pontes que poderiam ser usadas no loader do pack (para sugerir quando um mod não tem versão). */
export const possibleBridges = (loader: string) => LOADER_BRIDGES.filter((b) => b.hosts.includes(loader as Loader));

/** Loaders extras cujas versões o montador precisa conhecer (das pontes possíveis no loader do pack). */
export const extraLoaders = (loader: string) => [...new Set(possibleBridges(loader).flatMap((b) => b.guests))].filter((l) => l !== loader);

/**
 * Translation layers: mods that make mods from another loader (or another MC version) run in the pack.
 *
 * A layer shows up in two ways:
 * - Loader bridge (list below): with it in the pack, mods from another loader of the same MC become valid.
 *   E.g. Sinytra Connector runs Fabric mods on NeoForge.
 * - Exact required version (comes from Modrinth, nothing to register): a native mod of the pack requires a specific
 *   version of another mod — that version is valid even if it is for another loader/MC.
 *   E.g. Roxy requires voxy 0.2.16-beta for Fabric 1.21.11 and makes it run on NeoForge 1.21.1.
 */

import type { Loader } from './mods.ts';

export interface LoaderBridge {
  modId: string;
  name: string;
  /** Loaders the bridge runs on (the pack's loader) */
  hosts: Loader[];
  /** Loaders whose mods it loads */
  guests: Loader[];
}

export const LOADER_BRIDGES: LoaderBridge[] = [{ modId: 'mr-u58R1TMW', name: 'Sinytra Connector', hosts: ['neoforge', 'forge'], guests: ['fabric'] }];

/**
 * Dependencies of translated mods that, on the pack's loader, are fulfilled by another mod.
 * E.g. a Fabric mod requires Fabric API; on NeoForge, Forgified Fabric API plays that role.
 */
export const GUEST_SUBSTITUTES: { guest: Loader; hosts: Loader[]; dep: string; by: string; name: string }[] = [
  { guest: 'fabric', hosts: ['neoforge', 'forge'], dep: 'mr-P7dR8mSH', by: 'mr-Aqlf1Shp', name: 'Forgified Fabric API' },
];

/** Bridges that apply to the pack (they are in it and run on its loader). */
export const activeBridges = (loader: string, modIds: string[]) => LOADER_BRIDGES.filter((b) => b.hosts.includes(loader as Loader) && modIds.includes(b.modId));

/** Bridges that could be used on the pack's loader (to suggest when a mod has no version). */
export const possibleBridges = (loader: string) => LOADER_BRIDGES.filter((b) => b.hosts.includes(loader as Loader));

/** Extra loaders whose versions the builder needs to know (from the bridges possible on the pack's loader). */
export const extraLoaders = (loader: string) => [...new Set(possibleBridges(loader).flatMap((b) => b.guests))].filter((l) => l !== loader);

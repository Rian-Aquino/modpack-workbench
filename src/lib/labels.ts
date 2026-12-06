import i18n from '../i18n';
import { envDetailKey, modEnv, type ModEnv, type ModInfo } from '../../shared/mods';

/** Translated label of where a mod runs: Client, Server, Both. */
export const envLabel = (env: ModEnv) => i18n.t(`mods.env.${env}`);

/** Short sentence explaining where a mod runs (for tooltips and the mod page). */
export const envDetail = (m: Pick<ModInfo, 'clientSide' | 'serverSide'>) => i18n.t(`mods.envDetail.${envDetailKey(m)}`);

export { modEnv };

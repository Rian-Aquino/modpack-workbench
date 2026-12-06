import { useTranslation } from 'react-i18next';
import { ActionIcon, Box, Button, Menu, Text, Tooltip } from '@mantine/core';
import { IconCheck, IconPlaylistAdd, IconPlus } from '@tabler/icons-react';
import type { Loader, ModInfo } from '../lib/types';
import { LOADERS } from '../lib/types';
import { addToPack, createPack, usePacks } from '../lib/packs';
import { goLogin, useCurrentUser } from '../lib/auth';
import { loaderLabel } from '../lib/packCheck';
import { sortMcDesc } from '../lib/versions';
import { notifyError, notifyOk } from '../lib/notify';
import { go } from '../lib/router';

/** "Add to pack" button: picks one of your packs or creates a new one with the mod already in it. */
export function AddToPackMenu({ mod, compact }: { mod: ModInfo; compact?: boolean }) {
  const { t } = useTranslation();
  const { user } = useCurrentUser();
  const { packs } = usePacks();
  const inAny = !!packs?.some((p) => p.modIds.includes(mod.id));

  // the Tooltip wraps Menu.Target (otherwise the click doesn't open the menu)
  const target = compact ? (
    <Tooltip label={inAny ? t('browser.addToPack.alreadyIn') : t('browser.addToPack.add')}>
      <Menu.Target>
        <ActionIcon variant={inAny ? 'light' : 'default'} size="lg" aria-label={t('browser.addToPack.add')}>
          {inAny ? <IconCheck size={18} /> : <IconPlaylistAdd size={18} />}
        </ActionIcon>
      </Menu.Target>
    </Tooltip>
  ) : (
    <Menu.Target>
      <Button variant="light" leftSection={<IconPlaylistAdd size={16} />}>
        {t('browser.addToPack.add')}
      </Button>
    </Menu.Target>
  );

  if (!user)
    return compact ? null : (
      <Button variant="light" leftSection={<IconPlaylistAdd size={16} />} onClick={goLogin}>
        {t('browser.addToPack.signIn')}
      </Button>
    );

  const createWith = async () => {
    const mc = sortMcDesc(mod.gameVersions).find((v) => /^\d+\.\d+(\.\d+)?$/.test(v)) ?? '1.21.1';
    const loader = (LOADERS.find((l) => mod.loaders.includes(l)) ?? 'neoforge') as Loader;
    try {
      const p = await createPack({
        name: t('browser.addToPack.newPackName', { mod: mod.name }),
        mcVersion: mc,
        loader,
        modIds: [mod.id],
      });
      go(`packs/${p.id}`);
    } catch (e) {
      notifyError((e as Error).message, t('browser.addToPack.createFailed'));
    }
  };

  return (
    // don't let the click "leak" to the mod card (which would open the mod page)
    <Box onClick={(e) => e.stopPropagation()}>
      <Menu position="bottom-end" width={280} withinPortal>
        {target}
        <Menu.Dropdown>
          {!!packs?.length && <Menu.Label>{t('browser.addToPack.yourPacks')}</Menu.Label>}
          {packs?.map((p) => {
            const has = p.modIds.includes(mod.id);
            return (
              <Menu.Item
                key={p.id}
                disabled={has}
                leftSection={has ? <IconCheck size={16} /> : <IconPlus size={16} />}
                rightSection={
                  <Text size="xs" c="dimmed">
                    {p.mcVersion} · {loaderLabel(p.loader)}
                  </Text>
                }
                onClick={() => {
                  addToPack(p, [mod.id]);
                  notifyOk(t('browser.addToPack.addedMsg', { mod: mod.name, pack: p.name }), t('browser.addToPack.added'));
                }}
              >
                <Text size="sm" truncate maw={130}>
                  {p.name}
                </Text>
              </Menu.Item>
            );
          })}
          {!!packs?.length && <Menu.Divider />}
          <Menu.Item leftSection={<IconPlus size={16} />} onClick={createWith}>
            {t('browser.addToPack.newWithMod')}
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </Box>
  );
}

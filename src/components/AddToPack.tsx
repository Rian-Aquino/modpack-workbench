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

/** Botão "Adicionar ao pack": escolhe um dos seus packs ou cria um novo já com o mod. */
export function AddToPackMenu({ mod, compact }: { mod: ModInfo; compact?: boolean }) {
  const { user } = useCurrentUser();
  const { packs } = usePacks();
  const inAny = !!packs?.some((p) => p.modIds.includes(mod.id));

  // o Tooltip fica por fora do Menu.Target (senão o clique não abre o menu)
  const target = compact ? (
    <Tooltip label={inAny ? 'Já está em um pack seu — adicionar a outro' : 'Adicionar a um pack'}>
      <Menu.Target>
        <ActionIcon variant={inAny ? 'light' : 'default'} size="lg" aria-label="Adicionar a um pack">
          {inAny ? <IconCheck size={18} /> : <IconPlaylistAdd size={18} />}
        </ActionIcon>
      </Menu.Target>
    </Tooltip>
  ) : (
    <Menu.Target>
      <Button variant="light" leftSection={<IconPlaylistAdd size={16} />}>
        Adicionar a um pack
      </Button>
    </Menu.Target>
  );

  if (!user)
    return compact ? null : (
      <Button variant="light" leftSection={<IconPlaylistAdd size={16} />} onClick={goLogin}>
        Entrar para montar packs
      </Button>
    );

  const createWith = async () => {
    const mc = sortMcDesc(mod.gameVersions).find((v) => /^\d+\.\d+(\.\d+)?$/.test(v)) ?? '1.21.1';
    const loader = (LOADERS.find((l) => mod.loaders.includes(l)) ?? 'neoforge') as Loader;
    try {
      const p = await createPack({
        name: `Pack com ${mod.name}`,
        mcVersion: mc,
        loader,
        modIds: [mod.id],
      });
      go(`packs/${p.id}`);
    } catch (e) {
      notifyError((e as Error).message, 'Não foi possível criar o pack');
    }
  };

  return (
    // não deixa o clique "vazar" para o cartão do mod (que abriria a ficha)
    <Box onClick={(e) => e.stopPropagation()}>
      <Menu position="bottom-end" width={280} withinPortal>
        {target}
        <Menu.Dropdown>
          {!!packs?.length && <Menu.Label>Seus packs</Menu.Label>}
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
                  notifyOk(`${mod.name} foi para “${p.name}”.`, 'Adicionado');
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
            Novo pack com este mod
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </Box>
  );
}

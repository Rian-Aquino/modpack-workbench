import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Badge, Box, Button, Drawer, Group, Loader, Paper, SimpleGrid, Skeleton, Stack, Text, Title } from '@mantine/core';
import { IconArrowsExchange, IconDevicesPc, IconDownload, IconExternalLink, IconLink, IconPuzzle, IconReplace, IconTags } from '@tabler/icons-react';
import type { ModInfo } from '../lib/types';
import { searchMods, useModDeps, useMods } from '../lib/mods';
import { acceptedTags, useModTags, useTagIndex } from '../lib/community';
import { loaderLabel } from '../lib/packCheck';
import { sortMcDesc } from '../lib/versions';
import { EnvBadge, fmtDownloads, ModIcon, SourceBadge } from './common';
import { depModId, envDetail } from '../lib/types';
import { ModTagChips, ModTagVoter, PairRelations } from './community';
import { SectionTitle } from './ui';
import { AddToPackMenu } from './AddToPack';

const DEP_LABEL = { required: 'exige', optional: 'opcional', incompatible: 'incompatível', embedded: 'embutido' } as const;
const SIDE = { required: 'obrigatório', optional: 'opcional', unsupported: 'não vai', unknown: '?' } as const;

/** Gaveta lateral com a ficha do mod (`modId` vazio = fechada). */
export function ModDrawer({ modId, onClose, onOpen }: { modId: string | null | undefined; onClose: () => void; onOpen: (id: string) => void }) {
  // guarda o último id para o conteúdo não sumir durante a animação de fechar
  const last = useRef(modId);
  if (modId) last.current = modId;
  return (
    <Drawer opened={!!modId} onClose={onClose} withCloseButton={false} padding="xl" overlayProps={{ backgroundOpacity: 0.45, blur: 2 }}>
      {last.current && <ModSheet modId={last.current} onClose={onClose} onOpen={onOpen} />}
    </Drawer>
  );
}

function Section({ title, icon, children }: { title: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <Box component="section">
      <SectionTitle icon={icon}>{title}</SectionTitle>
      {children}
    </Box>
  );
}

/** Ficha de um mod: dados da plataforma, tags e relações da comunidade, dependências. */
function ModSheet({ modId, onClose, onOpen }: { modId: string; onClose: () => void; onOpen: (id: string) => void }) {
  const mod = useMods([modId]).get(modId);
  const { loading: depsLoading, deps } = useModDeps(modId);
  const depMods = useMods(deps.map((d) => depModId(d)!));
  const index = useTagIndex();
  const scores = useModTags([modId]).get(modId);

  // outros mods com a mesma capacidade (catálogo do servidor)
  const caps = acceptedTags(scores)
    .filter((s) => index.byId.get(s.tagId)?.kind === 'capability')
    .map((s) => s.tagId);
  const capsKey = caps.join(',');
  const [siblings, setSiblings] = useState<ModInfo[]>([]);
  useEffect(() => {
    let stale = false;
    setSiblings([]);
    if (!capsKey) return;
    Promise.all(
      capsKey
        .split(',')
        .slice(0, 3)
        .map((tag) => searchMods({ tag, limit: 8 })),
    )
      .then((rs) => {
        if (stale) return;
        const seen = new Set([modId]);
        setSiblings(rs.flatMap((r) => r.hits).filter((m) => !seen.has(m.id) && (seen.add(m.id), true)));
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [capsKey, modId]);
  const siblingTags = useModTags(siblings.map((s) => s.id));

  if (!mod)
    return (
      <Stack>
        <Group justify="space-between">
          <Group gap="sm">
            <Skeleton height={64} width={64} radius="md" />
            <Stack gap={6}>
              <Skeleton height={18} width={180} />
              <Skeleton height={12} width={120} />
            </Stack>
          </Group>
          <Drawer.CloseButton onClick={onClose} />
        </Group>
        <Skeleton height={60} />
        <Skeleton height={120} />
      </Stack>
    );

  const releases = sortMcDesc(mod.gameVersions).filter((v) => /^\d+(\.\d+)+$/.test(v));

  return (
    <Stack gap="xl">
      <Stack gap="md">
        <Group justify="space-between" wrap="nowrap" align="flex-start">
          <Group wrap="nowrap" gap="md">
            <ModIcon mod={mod} size="xl" />
            <Box style={{ minWidth: 0 }}>
              <Title order={2} fz={22}>
                {mod.name}
              </Title>
              <Group gap="md" mt={6} c="dimmed">
                <Group gap={4} wrap="nowrap">
                  <IconDownload size={14} />
                  <Text size="sm" c="dimmed">
                    {fmtDownloads(mod.downloads)}
                  </Text>
                </Group>
                <SourceBadge mod={mod} />
              </Group>
            </Box>
          </Group>
          <Drawer.CloseButton onClick={onClose} />
        </Group>
        {mod.description && <Text size="sm">{mod.description}</Text>}
        <Group gap="xs">
          <AddToPackMenu mod={mod} />
          <Button component="a" href={mod.url} target="_blank" rel="noreferrer" variant="default" rightSection={<IconExternalLink size={14} />}>
            {mod.source === 'curseforge' ? 'CurseForge' : 'Modrinth'}
          </Button>
        </Group>
        <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="xs">
          <Paper withBorder p={10} radius="md">
            <Group gap={4} c="dimmed" wrap="nowrap" mb={6}>
              <IconDevicesPc size={14} />
              <Text size="xs" c="dimmed">
                Onde roda
              </Text>
            </Group>
            <EnvBadge mod={mod} size="md" />
            <Text size="xs" c="dimmed" mt={6}>
              {envDetail(mod)}
            </Text>
            <Text size="xs" c="dimmed" mt={4}>
              Cliente: {SIDE[mod.clientSide] ?? '?'} · Servidor: {SIDE[mod.serverSide] ?? '?'}
            </Text>
          </Paper>
          <Fact icon={<IconPuzzle size={14} />} label="Loaders" value={mod.loaders.map(loaderLabel).join(', ') || '—'} />
        </SimpleGrid>
        {releases.length > 0 && (
          <Group gap={4}>
            <Text size="xs" c="dimmed" mr={4}>
              Minecraft:
            </Text>
            {releases.slice(0, 10).map((v) => (
              <Badge key={v} size="sm" variant="default">
                {v}
              </Badge>
            ))}
            {releases.length > 10 && (
              <Text size="xs" c="dimmed">
                +{releases.length - 10}
              </Text>
            )}
          </Group>
        )}
      </Stack>

      <Section title="Tags da comunidade" icon={<IconTags size={14} />}>
        <ModTagVoter mod={mod} />
      </Section>

      <Section title="Dependências" icon={<IconLink size={14} />}>
        {depsLoading ? (
          <Group gap="xs">
            <Loader size="xs" />
            <Text size="sm" c="dimmed">
              Baixando dependências…
            </Text>
          </Group>
        ) : !deps.length ? (
          <Text size="sm" c="dimmed">
            Nenhuma dependência declarada.
          </Text>
        ) : (
          <Stack gap={4}>
            {deps.map((d) => {
              const id = depModId(d)!;
              const dm = depMods.get(id);
              return (
                <Paper key={d.projectId} withBorder p={8} className="hover-card clickable" onClick={() => onOpen(id)}>
                  <Group gap="sm" wrap="nowrap">
                    {dm ? <ModIcon mod={dm} /> : <Skeleton height={28} width={28} />}
                    <Text size="sm" fw={500} style={{ flex: 1 }} truncate>
                      {dm?.name ?? d.projectId}
                    </Text>
                    <Text size="xs" c="dimmed" visibleFrom="xs">
                      {d.loaders.map(loaderLabel).join(', ')}
                    </Text>
                    <Badge size="sm" color={d.type === 'required' ? 'grass' : d.type === 'incompatible' ? 'red' : 'gray'}>
                      {DEP_LABEL[d.type]}
                    </Badge>
                  </Group>
                </Paper>
              );
            })}
          </Stack>
        )}
      </Section>

      <Section title="Relação com outros mods" icon={<IconArrowsExchange size={14} />}>
        <PairRelations mod={mod} onOpen={onOpen} />
      </Section>

      {siblings.length > 0 && (
        <Section title="Alternativas (mesma capacidade)" icon={<IconReplace size={14} />}>
          <Stack gap={4}>
            {siblings.map((s) => (
              <Paper key={s.id} withBorder p={8} className="hover-card clickable" onClick={() => onOpen(s.id)}>
                <Group gap="sm" wrap="nowrap">
                  <ModIcon mod={s} />
                  <Text size="sm" fw={500} style={{ flex: 1 }} truncate>
                    {s.name}
                  </Text>
                  <ModTagChips index={index} quiet scores={siblingTags.get(s.id)?.filter((x) => caps.includes(x.tagId))} />
                </Group>
              </Paper>
            ))}
          </Stack>
        </Section>
      )}
    </Stack>
  );
}

function Fact({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <Paper withBorder p={8} radius="md">
      <Group gap={4} c="dimmed" wrap="nowrap">
        {icon}
        <Text size="xs" c="dimmed">
          {label}
        </Text>
      </Group>
      <Text size="sm" fw={500} mt={2} lineClamp={2}>
        {value}
      </Text>
    </Paper>
  );
}

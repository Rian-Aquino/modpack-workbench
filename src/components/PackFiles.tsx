import { useMemo, useState } from 'react';
import { ActionIcon, Badge, Box, Card, Code, Group, ScrollArea, Stack, Text, TextInput, Tooltip } from '@mantine/core';
import { IconEye, IconEyeOff, IconFileText, IconFolder, IconSearch, IconX } from '@tabler/icons-react';
import { updatePack } from '../lib/packs';
import { notifyOk } from '../lib/notify';
import type { Pack } from '../lib/types';
import { FILE_ROOTS, type PackFile } from '../../shared/packFiles';

export const fileSize = (b: number) => (b < 1024 ? `${b} B` : b < 1024 * 1024 ? `${Math.round(b / 1024)} KB` : `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB`);

const dirOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);

/**
 * Configs e arquivos extras do rascunho. Entram pela instância no modo desenvolvedor; aqui dá para ver e tirar
 * do pack (o arquivo ou a pasta vai para a lista de ignorados, para a instância não mandar de novo).
 */
export function PackFilesCard({ pack }: { pack: Pack }) {
  const files = pack.files ?? [];
  const ignored = pack.ignoredFiles ?? [];
  const [q, setQ] = useState('');

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const map = new Map<string, PackFile[]>();
    for (const f of files) {
      if (needle && !f.path.toLowerCase().includes(needle)) continue;
      const dir = dirOf(f.path);
      map.set(dir, [...(map.get(dir) ?? []), f]);
    }
    return [...map.entries()];
  }, [files, q]);
  const total = files.reduce((s, f) => s + f.size, 0);

  const ignore = (pattern: string) => {
    const isDir = pattern.endsWith('/');
    const left = files.filter((f) => (isDir ? !f.path.startsWith(pattern) : f.path !== pattern));
    updatePack(pack.id, { files: left, ignoredFiles: [...new Set([...ignored, pattern])].sort() });
    notifyOk(`${pattern} saiu do rascunho e a instância não manda mais.`);
  };
  const unignore = (pattern: string) => updatePack(pack.id, { ignoredFiles: ignored.filter((x) => x !== pattern) });

  return (
    <Card p="md">
      <Group justify="space-between" align="flex-start" wrap="nowrap" mb={6}>
        <Box>
          <Group gap={6}>
            <IconFileText size={16} />
            <Text fw={700}>Configs</Text>
            {files.length > 0 && (
              <Badge size="sm" variant="light" color="gray">
                {files.length} · {fileSize(total)}
              </Badge>
            )}
          </Group>
          <Text size="xs" c="dimmed" mt={2}>
            {files.length
              ? 'Vão com a próxima versão publicada. No jogador, um config só é trocado quando o pack mudou aquele arquivo; o que ele mexeu nos outros fica como está.'
              : `Nenhum config no rascunho. Com o modo desenvolvedor, a instância manda as pastas ${FILE_ROOTS.join(', ')} junto com os mods.`}
          </Text>
        </Box>
      </Group>

      {files.length > 8 && <TextInput size="xs" mb="xs" placeholder="Filtrar pelo caminho" leftSection={<IconSearch size={14} />} value={q} onChange={(e) => setQ(e.currentTarget.value)} />}

      {files.length > 0 && (
        <ScrollArea.Autosize mah={360} type="auto" offsetScrollbars>
          <Stack gap={8}>
            {groups.map(([dir, list]) => (
              <Box key={dir}>
                <Group gap={6} wrap="nowrap">
                  <IconFolder size={14} style={{ opacity: 0.6, flexShrink: 0 }} />
                  <Text size="xs" fw={600} c="dimmed" style={{ flex: 1, minWidth: 0 }} truncate>
                    {dir}
                  </Text>
                  {dir.split('/').length > 2 && (
                    <Tooltip label="Tirar a pasta do pack e ignorar">
                      <ActionIcon size="sm" variant="subtle" color="gray" onClick={() => ignore(dir)} aria-label={`Ignorar ${dir}`}>
                        <IconEyeOff size={14} />
                      </ActionIcon>
                    </Tooltip>
                  )}
                </Group>
                {list.map((f) => (
                  <Group key={f.path} gap={6} wrap="nowrap" pl={20}>
                    <Text size="sm" style={{ flex: 1, minWidth: 0 }} truncate title={f.path}>
                      {f.path.slice(dir.length)}
                    </Text>
                    <Text size="xs" c="dimmed" style={{ flexShrink: 0 }}>
                      {fileSize(f.size)}
                    </Text>
                    <Tooltip label="Ver o arquivo">
                      <ActionIcon size="sm" variant="subtle" color="gray" component="a" href={`/api/packs/${pack.id}/files/${f.sha512}`} target="_blank" rel="noreferrer" aria-label={`Ver ${f.path}`}>
                        <IconEye size={14} />
                      </ActionIcon>
                    </Tooltip>
                    <Tooltip label="Tirar do pack e ignorar">
                      <ActionIcon size="sm" variant="subtle" color="gray" onClick={() => ignore(f.path)} aria-label={`Ignorar ${f.path}`}>
                        <IconEyeOff size={14} />
                      </ActionIcon>
                    </Tooltip>
                  </Group>
                ))}
              </Box>
            ))}
            {!groups.length && (
              <Text size="sm" c="dimmed">
                Nenhum arquivo com “{q}”.
              </Text>
            )}
          </Stack>
        </ScrollArea.Autosize>
      )}

      {ignored.length > 0 && (
        <Box mt="sm">
          <Text size="xs" c="dimmed" mb={4}>
            Ignorados (a instância não manda):
          </Text>
          <Group gap={6}>
            {ignored.map((x) => (
              <Badge
                key={x}
                variant="light"
                color="gray"
                tt="none"
                rightSection={
                  <ActionIcon size="xs" variant="transparent" color="gray" onClick={() => unignore(x)} aria-label={`Voltar a mandar ${x}`}>
                    <IconX size={10} />
                  </ActionIcon>
                }
              >
                <Code bg="transparent" fz="xs">
                  {x}
                </Code>
              </Badge>
            ))}
          </Group>
          <Text size="xs" c="dimmed" mt={4}>
            Tire da lista para a instância voltar a mandar no próximo envio.
          </Text>
        </Box>
      )}
    </Card>
  );
}

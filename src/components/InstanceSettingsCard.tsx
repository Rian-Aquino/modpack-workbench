import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Box, Card, Group, NumberInput, Text, TextInput } from '@mantine/core';
import { IconCpu } from '@tabler/icons-react';
import { updatePack } from '../lib/packs';
import type { Pack } from '../lib/types';
import type { InstanceSettings } from '../../shared/instance';

const toGb = (mb?: number) => (mb ? mb / 1024 : '');
const toMb = (gb: string | number) => (typeof gb === 'number' && gb > 0 ? Math.round(gb * 1024) : undefined);

/**
 * Recommended memory and Java arguments. They go out with the next published version: the Prism zip starts with them,
 * and on updates Workbench Sync warns players who were still on the previous recommendation.
 */
export function InstanceSettingsCard({ pack }: { pack: Pack }) {
  const { t } = useTranslation();
  const saved = pack.instanceSettings ?? {};
  const [memory, setMemory] = useState<string | number>(toGb(saved.memoryMb));
  const [minMemory, setMinMemory] = useState<string | number>(toGb(saved.minMemoryMb));
  const [args, setArgs] = useState(saved.javaArgs ?? '');

  // follow changes made elsewhere (version restore, another tab); not the ones this card saved itself
  const mine = useRef(JSON.stringify(saved));
  useEffect(() => {
    if (JSON.stringify(saved) === mine.current) return;
    mine.current = JSON.stringify(saved);
    setMemory(toGb(saved.memoryMb));
    setMinMemory(toGb(saved.minMemoryMb));
    setArgs(saved.javaArgs ?? '');
  }, [pack.id, saved.memoryMb, saved.minMemoryMb, saved.javaArgs]);

  const save = (next: { memory?: string | number; minMemory?: string | number; args?: string }) => {
    const s: InstanceSettings = {};
    const mem = toMb(next.memory ?? memory);
    const min = toMb(next.minMemory ?? minMemory);
    const a = (next.args ?? args).trim();
    if (mem) s.memoryMb = mem;
    if (min) s.minMemoryMb = mem ? Math.min(min, mem) : min;
    if (a) s.javaArgs = a;
    mine.current = JSON.stringify(s);
    updatePack(pack.id, { instanceSettings: s });
  };

  return (
    <Card p="md">
      <Group gap={6} mb={2}>
        <IconCpu size={16} />
        <Text fw={700}>{t('versions.instance.title')}</Text>
      </Group>
      <Text size="xs" c="dimmed" mb="sm">
        {t('versions.instance.hint')}
      </Text>
      <Group grow align="flex-start" gap="sm">
        <NumberInput
          size="xs"
          label={t('versions.instance.memory')}
          suffix=" GB"
          min={1}
          max={64}
          step={0.5}
          decimalScale={1}
          placeholder={t('versions.instance.none')}
          value={memory}
          onChange={(v) => {
            setMemory(v);
            save({ memory: v });
          }}
        />
        <NumberInput
          size="xs"
          label={t('versions.instance.minimum')}
          description={t('versions.instance.minimumHint')}
          suffix=" GB"
          min={1}
          max={64}
          step={0.5}
          decimalScale={1}
          placeholder={t('versions.instance.optional')}
          value={minMemory}
          onChange={(v) => {
            setMinMemory(v);
            save({ minMemory: v });
          }}
        />
      </Group>
      <Box mt="sm">
        <TextInput
          size="xs"
          label={t('versions.instance.javaArgs')}
          placeholder={t('versions.instance.javaArgsPlaceholder')}
          ff="monospace"
          value={args}
          onChange={(e) => {
            setArgs(e.currentTarget.value);
            save({ args: e.currentTarget.value });
          }}
        />
      </Box>
    </Card>
  );
}

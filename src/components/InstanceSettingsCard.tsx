import { useEffect, useRef, useState } from 'react';
import { Box, Card, Group, NumberInput, Text, TextInput } from '@mantine/core';
import { IconCpu } from '@tabler/icons-react';
import { updatePack } from '../lib/packs';
import type { Pack } from '../lib/types';
import type { InstanceSettings } from '../../shared/instance';

const toGb = (mb?: number) => (mb ? mb / 1024 : '');
const toMb = (gb: string | number) => (typeof gb === 'number' && gb > 0 ? Math.round(gb * 1024) : undefined);

/**
 * Memória e argumentos Java recomendados. Vão com a próxima versão publicada: o zip do Prism já nasce com eles,
 * e nas atualizações o Workbench Sync avisa quem ainda estava com a recomendação anterior.
 */
export function InstanceSettingsCard({ pack }: { pack: Pack }) {
  const saved = pack.instanceSettings ?? {};
  const [memory, setMemory] = useState<string | number>(toGb(saved.memoryMb));
  const [minMemory, setMinMemory] = useState<string | number>(toGb(saved.minMemoryMb));
  const [args, setArgs] = useState(saved.javaArgs ?? '');

  // quando o pack muda por fora (restaurar versão, outra aba), acompanha; o que este cartão gravou, não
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
        <Text fw={700}>Instância recomendada</Text>
      </Group>
      <Text size="xs" c="dimmed" mb="sm">
        Vai com a próxima versão publicada. A instância do Prism já nasce com estes valores. Nas atualizações nada é trocado sozinho: o Workbench Sync avisa quem ainda estava com a recomendação
        anterior e nunca mexe no que o jogador escolheu.
      </Text>
      <Group grow align="flex-start" gap="sm">
        <NumberInput
          size="xs"
          label="Memória recomendada"
          suffix=" GB"
          min={1}
          max={64}
          step={0.5}
          decimalScale={1}
          placeholder="sem recomendação"
          value={memory}
          onChange={(v) => {
            setMemory(v);
            save({ memory: v });
          }}
        />
        <NumberInput
          size="xs"
          label="Mínima"
          description="Abaixo disso o Workbench Sync avisa sempre"
          suffix=" GB"
          min={1}
          max={64}
          step={0.5}
          decimalScale={1}
          placeholder="opcional"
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
          label="Argumentos Java"
          placeholder="opcional, ex.: -XX:+UseZGC -XX:+ZGenerational"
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

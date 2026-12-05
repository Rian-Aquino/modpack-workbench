import { useCallback, useEffect, useState } from 'react';
import { Badge, Box, Button, Code, Group, List, Text } from '@mantine/core';
import { IconCode, IconDownload, IconPlugOff } from '@tabler/icons-react';
import { api } from '../lib/api';
import { refreshPack } from '../lib/packs';
import { confirmAction, notifyError, notifyOk } from '../lib/notify';
import type { Pack } from '../lib/types';
import { timeAgo } from './ui';

type DevKey = { active: false } | { active: true; createdAt: number; lastUsedAt: number | null };

/**
 * Modo desenvolvedor: um kit com uma chave que deixa o Workbench Sync da sua instância mandar a lista de mods
 * para o rascunho deste pack. A versão continua sendo publicada aqui no site.
 */
export function DevModeSection({ pack }: { pack: Pack }) {
  const [key, setKey] = useState<DevKey | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api<DevKey>(`/packs/${pack.id}/dev-key`).then(setKey, () => setKey(null));
  }, [pack.id]);
  useEffect(load, [load]);

  // quem volta do jogo para o site vê o rascunho que a instância mandou
  useEffect(() => {
    if (!key?.active) return;
    const onFocus = () => {
      void refreshPack(pack.id);
      load();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [key?.active, pack.id, load]);

  const download = async (format: 'prism' | 'kit') => {
    setBusy(true);
    try {
      const res = await fetch(`/api/packs/${pack.id}/dev-kit${format === 'prism' ? '?format=prism' : ''}`, { method: 'POST', credentials: 'include' });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `Erro ${res.status}`);
      const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'dev-kit.zip';
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      load();
      notifyOk(format === 'prism' ? 'Instância de desenvolvedor baixada. No Prism: Adicionar instância → Importar.' : 'Kit de desenvolvedor baixado. Extraia na pasta da sua instância.');
    } catch (e) {
      notifyError((e as Error).message, 'Não deu para gerar o kit');
    }
    setBusy(false);
  };

  const askDownload = (format: 'prism' | 'kit') =>
    key?.active
      ? confirmAction({
          title: 'Gerar uma chave nova?',
          message: 'A instância de desenvolvedor anterior para de enviar mudanças. Use a nova.',
          confirmLabel: 'Gerar e baixar',
          onConfirm: () => download(format),
        })
      : void download(format);

  const revoke = () =>
    confirmAction({
      title: 'Desligar o modo desenvolvedor?',
      message: 'O kit de desenvolvedor para de enviar mudanças para este pack. A instância continua recebendo as versões normalmente.',
      confirmLabel: 'Desligar',
      danger: true,
      onConfirm: async () => {
        try {
          await api(`/packs/${pack.id}/dev-key`, { method: 'DELETE' });
          load();
          notifyOk('Modo desenvolvedor desligado.');
        } catch (e) {
          notifyError((e as Error).message);
        }
      },
    });

  return (
    <Box mt="lg">
      <Group gap={6} mb={4}>
        <IconCode size={16} />
        <Text size="sm" fw={600}>
          Modo desenvolvedor
        </Text>
        {key?.active && (
          <Badge size="xs" color="grass" variant="light">
            ligado
          </Badge>
        )}
      </Group>
      <Text size="xs" c="dimmed" mb={6}>
        Para montar o pack testando no jogo: adicione, troque ou tire mods na pasta <Code>mods</Code> da sua instância. Ao abrir o jogo, o Workbench Sync identifica cada .jar no Modrinth e no
        CurseForge e oferece mandar a lista para o rascunho deste pack. Depois é só publicar a versão aqui.
      </Text>
      <List size="xs" c="dimmed" spacing={2} mb="sm">
        <List.Item>
          A instância do Prism vem com o rascunho atual (Minecraft, loader, memória), o link do canal Teste e a sua chave; o kit é para outros launchers. Não passe nenhum dos dois para os jogadores:
          com a chave, dá para mudar o rascunho.
        </List.Item>
        <List.Item>.jar que não está em nenhuma das plataformas entra como mod próprio (o arquivo vai para o servidor do site; dá para trocar por um link no cartão “Mods próprios”).</List.Item>
        <List.Item>
          Cada editor do pack baixa a própria instância. O site junta as mudanças: o que outro editor fez no rascunho continua lá, e se os dois mexeram no mesmo mod a janela do jogo pergunta qual
          fica.
        </List.Item>
      </List>
      <Group gap="xs">
        <Button size="xs" variant="light" leftSection={<IconDownload size={14} />} loading={busy} onClick={() => askDownload('prism')}>
          Instância de desenvolvedor (Prism)
        </Button>
        {pack.loader === 'neoforge' && (
          <Button size="xs" variant="subtle" loading={busy} onClick={() => askDownload('kit')}>
            Kit (outros launchers)
          </Button>
        )}
        {key?.active && (
          <Button size="xs" variant="subtle" color="red" leftSection={<IconPlugOff size={14} />} onClick={revoke}>
            Desligar
          </Button>
        )}
      </Group>
      {key?.active && (
        <Text size="xs" c="dimmed" mt={6}>
          Kit gerado {timeAgo(key.createdAt)}
          {key.lastUsedAt ? ` · a instância mandou mudanças ${timeAgo(key.lastUsedAt)}` : ' · ainda não usado'}.
        </Text>
      )}
    </Box>
  );
}

import { useEffect, useState } from 'react';
import { ActionIcon, Badge, Box, Button, Card, FileButton, Group, Paper, Select, Stack, Text, TextInput, Tooltip } from '@mantine/core';
import { IconDownload, IconPackage, IconTrash, IconUpload } from '@tabler/icons-react';
import { updatePack, uploadOwnMod } from '../lib/packs';
import { confirmAction, notifyError, notifyOk } from '../lib/notify';
import type { Pack } from '../lib/types';
import { fileSize } from './PackFiles';
import { DELIVERY_LABEL, MAX_OWN_JAR, OWN_DELIVERIES, validHttpsUrl, type OwnDelivery, type OwnMod, type OwnSide } from '../../shared/ownMods';

const SIDE_OPTIONS: { value: OwnSide; label: string }[] = [
  { value: 'both', label: 'Cliente e servidor' },
  { value: 'client', label: 'Só cliente' },
  { value: 'server', label: 'Só servidor' },
];

const DELIVERY_HINT: Record<OwnDelivery, string> = {
  upload: 'O .jar fica no servidor do site e o Workbench Sync baixa daqui.',
  url: 'O Workbench Sync baixa deste link e confere se é exatamente este arquivo (pelo hash).',
  local: 'Cada jogador recebe o .jar de você e coloca à mão; o Workbench Sync procura na pasta Downloads.',
};

/**
 * Mods próprios: .jar que não estão no Modrinth nem no CurseForge. Entram pela instância (modo desenvolvedor) ou
 * por upload aqui; o dev escolhe como cada um chega ao jogador.
 */
export function OwnModsCard({ pack }: { pack: Pack }) {
  const own = pack.ownMods ?? [];
  const [busy, setBusy] = useState(false);

  const upload = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    try {
      for (const f of files) {
        if (f.size > MAX_OWN_JAR) {
          notifyError(`${f.name} passa de ${MAX_OWN_JAR / 1024 / 1024} MB.`);
          continue;
        }
        const r = await uploadOwnMod(pack.id, f);
        if (r.warning) notifyOk(r.warning);
        else notifyOk(`${r.mod.name} ${r.mod.version} está no rascunho.`);
      }
    } catch (e) {
      notifyError((e as Error).message, 'Não deu para enviar o .jar');
    } finally {
      setBusy(false);
    }
  };

  const change = (id: string, patch: Partial<OwnMod>) => updatePack(pack.id, { ownMods: own.map((m) => (m.id === id ? { ...m, ...patch } : m)) });
  const remove = (m: OwnMod) =>
    confirmAction({
      title: 'Tirar do pack',
      message: `${m.name} sai do rascunho. Se o .jar continuar na pasta mods da sua instância de desenvolvedor, ele não volta sozinho: só volta se você trocar o arquivo.`,
      confirmLabel: 'Tirar',
      danger: true,
      onConfirm: () => updatePack(pack.id, { ownMods: own.filter((x) => x.id !== m.id) }),
    });

  return (
    <Card p="md">
      <Group justify="space-between" align="flex-start" wrap="nowrap" mb={own.length ? 'sm' : 0}>
        <Box>
          <Group gap={6}>
            <IconPackage size={16} />
            <Text fw={700}>Mods próprios</Text>
            {own.length > 0 && (
              <Badge size="sm" variant="light" color="gray">
                {own.length}
              </Badge>
            )}
          </Group>
          <Text size="xs" c="dimmed" mt={2}>
            .jar que não estão no Modrinth nem no CurseForge (o seu mod, um build local). Entram pela instância de desenvolvedor ou enviando aqui. Um .jar com o mesmo ID de mod substitui o anterior.
          </Text>
        </Box>
        <FileButton onChange={upload} accept=".jar,application/java-archive" multiple>
          {(props) => (
            <Button {...props} size="xs" variant="light" leftSection={<IconUpload size={14} />} loading={busy} style={{ flexShrink: 0 }}>
              Enviar .jar
            </Button>
          )}
        </FileButton>
      </Group>

      {own.length > 0 && (
        <Stack gap="xs">
          {own.map((m) => (
            <OwnModRow key={m.id} pack={pack} mod={m} onChange={(p) => change(m.id, p)} onRemove={() => remove(m)} />
          ))}
        </Stack>
      )}
    </Card>
  );
}

function OwnModRow({ pack, mod: m, onChange, onRemove }: { pack: Pack; mod: OwnMod; onChange: (p: Partial<OwnMod>) => void; onRemove: () => void }) {
  // o link é gravado ao sair do campo, e só se for válido (ou vazio): enquanto digita, fica aqui
  const [url, setUrl] = useState(m.url);
  useEffect(() => setUrl(m.url), [m.url]);
  const urlOk = !url || validHttpsUrl(url);

  return (
    <Paper withBorder p="sm" radius="md">
      <Group justify="space-between" wrap="nowrap" align="flex-start" gap="sm">
        <Box style={{ minWidth: 0, flex: 1 }}>
          <Group gap={6} wrap="nowrap">
            <Text fw={600} truncate>
              {m.name}
            </Text>
            {m.version && (
              <Text size="sm" c="dimmed" style={{ flexShrink: 0 }}>
                {m.version}
              </Text>
            )}
          </Group>
          <Text size="xs" c="dimmed" truncate title={m.file.filename}>
            {m.file.filename} · {fileSize(m.file.size)}
            {m.modKey && ` · ID ${m.modKey}`}
          </Text>
        </Box>
        <Group gap={4} wrap="nowrap" style={{ flexShrink: 0 }}>
          <Tooltip label="Baixar o .jar">
            <ActionIcon variant="subtle" color="gray" component="a" href={`/api/packs/${pack.id}/own-mods/${m.id}/file`} aria-label={`Baixar ${m.name}`}>
              <IconDownload size={16} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label="Tirar do pack">
            <ActionIcon variant="subtle" color="red" onClick={onRemove} aria-label={`Tirar ${m.name}`}>
              <IconTrash size={16} />
            </ActionIcon>
          </Tooltip>
        </Group>
      </Group>
      <Group grow gap="xs" mt="xs" align="flex-start">
        <Select
          size="xs"
          label="Como chega ao jogador"
          allowDeselect={false}
          data={OWN_DELIVERIES.map((d) => ({ value: d, label: DELIVERY_LABEL[d] }))}
          value={m.delivery}
          onChange={(v) => v && onChange({ delivery: v as OwnDelivery, url: v === 'url' ? m.url : '' })}
        />
        <Select size="xs" label="Lado" allowDeselect={false} data={SIDE_OPTIONS} value={m.side} onChange={(v) => v && onChange({ side: v as OwnSide })} />
      </Group>
      {m.delivery === 'url' && (
        <TextInput
          size="xs"
          mt="xs"
          placeholder="https://github.com/…/releases/download/…/meumod.jar"
          value={url}
          onChange={(e) => setUrl(e.currentTarget.value.trim())}
          onBlur={() => url !== m.url && urlOk && onChange({ url })}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          error={!urlOk ? 'Precisa ser um link https://' : !url ? 'Falta o link: sem ele não dá para publicar' : undefined}
        />
      )}
      <Text size="xs" c="dimmed" mt={6}>
        {DELIVERY_HINT[m.delivery]}
      </Text>
    </Paper>
  );
}

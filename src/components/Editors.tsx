import { useState, type ReactNode } from 'react';
import { ActionIcon, Avatar, Badge, Box, Button, Card, CopyButton, Group, Stack, Text, TextInput, Tooltip } from '@mantine/core';
import { IconActivity, IconCheck, IconCopy, IconDoorExit, IconLink, IconLinkOff, IconPencil, IconRocket, IconStar, IconUpload, IconUserMinus, IconUserPlus, IconUsers } from '@tabler/icons-react';
import { useCurrentUser } from '../lib/auth';
import { forgetPack } from '../lib/packs';
import { disableInvite, inviteUrl, newInvite, removeMember, usePackActivity, usePackMembers } from '../lib/members';
import { confirmAction, notifyError, notifyOk } from '../lib/notify';
import { go } from '../lib/router';
import type { Pack } from '../lib/types';
import type { PackActivity } from '../../shared/mods';
import { SectionTitle, timeAgo } from './ui';

/**
 * Quem edita o pack. Editores mexem no rascunho, mandam pela própria instância e publicam versões; só o dono apaga
 * o pack, troca o link secreto e cuida dos editores. Entra-se por um link de convite que o dono gera.
 */
export function EditorsCard({ pack }: { pack: Pack }) {
  const { user } = useCurrentUser();
  const { members, error, reload } = usePackMembers(pack.id);
  const [busy, setBusy] = useState(false);
  const owner = pack.role === 'owner';

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      if (ok) notifyOk(ok);
      reload();
    } catch (e) {
      notifyError((e as Error).message);
    }
    setBusy(false);
  };

  const remove = (id: string, name: string) =>
    confirmAction({
      title: `Tirar ${name}?`,
      message: `${name} deixa de editar o pack, e a instância de desenvolvedor dele para de mandar mudanças. O que ele já fez no rascunho fica.`,
      confirmLabel: 'Tirar',
      danger: true,
      onConfirm: () => run(() => removeMember(pack.id, id), `${name} não edita mais o pack.`),
    });
  const leave = () =>
    confirmAction({
      title: 'Sair do pack?',
      message: `Você deixa de editar “${pack.name}”. Para voltar, precisa de um convite novo de ${pack.ownerName}.`,
      confirmLabel: 'Sair',
      danger: true,
      onConfirm: async () => {
        try {
          await removeMember(pack.id, user!.id);
          forgetPack(pack.id);
          go('packs');
        } catch (e) {
          notifyError((e as Error).message);
        }
      },
    });

  return (
    <Card p="md">
      <SectionTitle icon={<IconUsers size={14} />}>Editores</SectionTitle>
      <Text size="sm" c="dimmed" mb="sm">
        Editores mexem no rascunho, mandam pela própria instância de desenvolvedor e publicam versões. Só o dono apaga o pack, troca o link e cuida dos editores.
      </Text>
      {error && (
        <Text size="sm" c="red">
          {error}
        </Text>
      )}
      {members && (
        <Stack gap={6}>
          <Person name={members.owner.name} badge="dono" />
          {members.editors.map((e) => (
            <Person
              key={e.id}
              name={e.name}
              sub={`editor ${timeAgo(e.since)}`}
              action={
                owner ? (
                  <Tooltip label="Tirar dos editores">
                    <ActionIcon variant="subtle" color="red" onClick={() => remove(e.id, e.name)} aria-label={`Tirar ${e.name}`}>
                      <IconUserMinus size={16} />
                    </ActionIcon>
                  </Tooltip>
                ) : e.id === user?.id ? (
                  <Button size="compact-xs" variant="subtle" color="red" leftSection={<IconDoorExit size={14} />} onClick={leave}>
                    Sair
                  </Button>
                ) : null
              }
            />
          ))}
          {!members.editors.length && (
            <Text size="xs" c="dimmed">
              Ninguém além do dono ainda.
            </Text>
          )}
        </Stack>
      )}

      {owner && members && (
        <Box mt="md">
          {members.invite ? (
            <>
              <Text size="xs" c="dimmed" mb={4}>
                Link de convite: quem abrir logado entra como editor. Mande só para quem deve editar.
              </Text>
              <InviteField value={inviteUrl(members.invite)} />
              <Group gap="xs" mt={6}>
                <Button
                  size="compact-xs"
                  variant="subtle"
                  leftSection={<IconLink size={14} />}
                  loading={busy}
                  onClick={() => run(() => newInvite(pack.id), 'Link novo gerado; o anterior parou de funcionar.')}
                >
                  Gerar outro link
                </Button>
                <Button size="compact-xs" variant="subtle" color="red" leftSection={<IconLinkOff size={14} />} loading={busy} onClick={() => run(() => disableInvite(pack.id), 'Convites desligados.')}>
                  Desligar convites
                </Button>
              </Group>
            </>
          ) : (
            <Button size="xs" variant="light" leftSection={<IconUserPlus size={14} />} loading={busy} onClick={() => run(() => newInvite(pack.id))}>
              Convidar editores
            </Button>
          )}
        </Box>
      )}
    </Card>
  );
}

function Person({ name, sub, badge, action }: { name: string; sub?: string; badge?: string; action?: ReactNode }) {
  return (
    <Group justify="space-between" wrap="nowrap" gap="sm">
      <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
        <Avatar size={28} color="grass" name={name} />
        <Box style={{ minWidth: 0 }}>
          <Group gap={6} wrap="nowrap">
            <Text size="sm" fw={600} truncate>
              {name}
            </Text>
            {badge && (
              <Badge size="xs" variant="light">
                {badge}
              </Badge>
            )}
          </Group>
          {sub && (
            <Text size="xs" c="dimmed">
              {sub}
            </Text>
          )}
        </Box>
      </Group>
      {action}
    </Group>
  );
}

function InviteField({ value }: { value: string }) {
  return (
    <TextInput
      size="xs"
      readOnly
      value={value}
      onFocus={(e) => e.currentTarget.select()}
      rightSection={
        <CopyButton value={value}>
          {({ copied, copy }) => (
            <ActionIcon variant="subtle" color={copied ? 'grass' : 'gray'} onClick={copy} aria-label="Copiar link de convite">
              {copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
            </ActionIcon>
          )}
        </CopyButton>
      }
    />
  );
}

// ---------------------------------------------------------------- atividade

const FIELD_LABEL: Record<string, string> = {
  name: 'nome',
  mc_version: 'Minecraft',
  loader: 'loader',
  loader_version: 'versão do loader',
  mod_ids: 'mods',
  pinned: 'versões fixadas',
  ignored_warnings: 'avisos ignorados',
  files: 'configs',
  ignored_files: 'arquivos ignorados',
  instance_settings: 'memória e argumentos',
  own_mods: 'mods próprios',
};

const n = (d: Record<string, unknown>, k: string) => Number(d[k] ?? 0);

function describe(a: PackActivity): { icon: ReactNode; text: string } {
  const d = a.data;
  switch (a.action) {
    case 'pack.edit': {
      const fields = ((d.fields as string[]) ?? []).map((f) => FIELD_LABEL[f] ?? f);
      return { icon: <IconPencil size={14} />, text: `editou o rascunho${fields.length ? ` (${fields.join(', ')})` : ''}` };
    }
    case 'pack.dev_push': {
      const parts = [
        n(d, 'added') && `${n(d, 'added')} novo(s)`,
        n(d, 'updated') && `${n(d, 'updated')} trocado(s)`,
        n(d, 'removed') && `${n(d, 'removed')} removido(s)`,
        n(d, 'files') && `${n(d, 'files')} config(s)`,
        n(d, 'conflicts') && `${n(d, 'conflicts')} conflito(s)`,
      ].filter(Boolean);
      return { icon: <IconUpload size={14} />, text: `mandou a instância para o rascunho${parts.length ? ` (${parts.join(', ')})` : ''}` };
    }
    case 'pack.own_mod':
      return { icon: <IconUpload size={14} />, text: `${d.updated ? 'atualizou' : 'enviou'} o mod próprio ${d.name ?? ''} ${d.version ?? ''}`.trim() };
    case 'pack.publish':
      return { icon: <IconRocket size={14} />, text: `publicou a versão ${d.number} (${d.channel === 'stable' ? 'Estável' : 'Teste'})` };
    case 'pack.promote':
      return { icon: <IconStar size={14} />, text: `marcou a ${d.number} como estável` };
    case 'pack.restore':
      return { icon: <IconPencil size={14} />, text: `voltou o rascunho para a ${d.number}` };
    case 'pack.join':
      return { icon: <IconUserPlus size={14} />, text: 'entrou como editor' };
    case 'pack.leave':
      return { icon: <IconDoorExit size={14} />, text: 'saiu do pack' };
    case 'pack.member_remove':
      return { icon: <IconUserMinus size={14} />, text: `tirou ${d.name || 'um editor'} dos editores` };
    case 'pack.invite':
      return { icon: <IconLink size={14} />, text: 'gerou um link de convite' };
    case 'pack.invite_off':
      return { icon: <IconLinkOff size={14} />, text: 'desligou os convites' };
    case 'pack.dev_key':
      return { icon: <IconActivity size={14} />, text: 'baixou uma instância de desenvolvedor' };
    case 'pack.dev_key_revoke':
      return { icon: <IconActivity size={14} />, text: 'desligou o modo desenvolvedor' };
    case 'pack.share_token':
      return { icon: <IconLink size={14} />, text: 'gerou um novo link do pack' };
    default:
      return { icon: <IconActivity size={14} />, text: a.action };
  }
}

export function ActivityCard({ pack }: { pack: Pack }) {
  const { items, error, more, loadMore } = usePackActivity(pack.id, pack.updatedAt);
  return (
    <Card p="md">
      <SectionTitle icon={<IconActivity size={14} />}>Atividade</SectionTitle>
      {error && (
        <Text size="sm" c="red">
          {error}
        </Text>
      )}
      {items && !items.length && (
        <Text size="sm" c="dimmed">
          Nada registrado ainda.
        </Text>
      )}
      {items && items.length > 0 && (
        <Stack gap={8}>
          {items.map((a) => {
            const { icon, text } = describe(a);
            return (
              <Group key={a.id} gap="xs" wrap="nowrap" align="flex-start">
                <Box c="dimmed" mt={2} style={{ flexShrink: 0 }}>
                  {icon}
                </Box>
                <Box style={{ minWidth: 0 }}>
                  <Text size="sm" lh={1.35}>
                    <b>{a.user || 'alguém'}</b> {text}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {timeAgo(a.at)}
                  </Text>
                </Box>
              </Group>
            );
          })}
          {more && (
            <Button size="compact-xs" variant="subtle" onClick={() => loadMore().catch((e) => notifyError((e as Error).message))}>
              Carregar mais
            </Button>
          )}
        </Stack>
      )}
    </Card>
  );
}

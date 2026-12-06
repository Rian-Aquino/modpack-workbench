import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import i18n from '../i18n';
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
 * Who edits the pack. Editors change the draft, send changes from their own instance and publish versions; only the owner
 * deletes the pack, changes the secret link and manages editors. People join through an invitation link the owner creates.
 */
export function EditorsCard({ pack }: { pack: Pack }) {
  const { t } = useTranslation();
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
      title: t('team.editors.removeTitle', { name }),
      message: t('team.editors.removeMsg', { name }),
      confirmLabel: t('team.editors.removeConfirm'),
      danger: true,
      onConfirm: () => run(() => removeMember(pack.id, id), t('team.editors.removed', { name })),
    });
  const leave = () =>
    confirmAction({
      title: t('team.editors.leaveTitle'),
      message: t('team.editors.leaveMsg', { pack: pack.name, owner: pack.ownerName }),
      confirmLabel: t('team.editors.leave'),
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
      <SectionTitle icon={<IconUsers size={14} />}>{t('team.editors.title')}</SectionTitle>
      <Text size="sm" c="dimmed" mb="sm">
        {t('team.editors.hint')}
      </Text>
      {error && (
        <Text size="sm" c="red">
          {error}
        </Text>
      )}
      {members && (
        <Stack gap={6}>
          <Person name={members.owner.name} badge={t('team.editors.owner')} />
          {members.editors.map((e) => (
            <Person
              key={e.id}
              name={e.name}
              sub={t('team.editors.editorSince', { when: timeAgo(e.since) })}
              action={
                owner ? (
                  <Tooltip label={t('team.editors.removeTooltip')}>
                    <ActionIcon variant="subtle" color="red" onClick={() => remove(e.id, e.name)} aria-label={t('team.editors.removeAria', { name: e.name })}>
                      <IconUserMinus size={16} />
                    </ActionIcon>
                  </Tooltip>
                ) : e.id === user?.id ? (
                  <Button size="compact-xs" variant="subtle" color="red" leftSection={<IconDoorExit size={14} />} onClick={leave}>
                    {t('team.editors.leave')}
                  </Button>
                ) : null
              }
            />
          ))}
          {!members.editors.length && (
            <Text size="xs" c="dimmed">
              {t('team.editors.nobody')}
            </Text>
          )}
        </Stack>
      )}

      {owner && members && (
        <Box mt="md">
          {members.invite ? (
            <>
              <Text size="xs" c="dimmed" mb={4}>
                {t('team.editors.inviteHint')}
              </Text>
              <InviteField value={inviteUrl(members.invite)} />
              <Group gap="xs" mt={6}>
                <Button size="compact-xs" variant="subtle" leftSection={<IconLink size={14} />} loading={busy} onClick={() => run(() => newInvite(pack.id), t('team.editors.newLinkDone'))}>
                  {t('team.editors.newLink')}
                </Button>
                <Button
                  size="compact-xs"
                  variant="subtle"
                  color="red"
                  leftSection={<IconLinkOff size={14} />}
                  loading={busy}
                  onClick={() => run(() => disableInvite(pack.id), t('team.editors.disabled'))}
                >
                  {t('team.editors.disable')}
                </Button>
              </Group>
            </>
          ) : (
            <Button size="xs" variant="light" leftSection={<IconUserPlus size={14} />} loading={busy} onClick={() => run(() => newInvite(pack.id))}>
              {t('team.editors.invite')}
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
  const { t } = useTranslation();
  return (
    <TextInput
      size="xs"
      readOnly
      value={value}
      onFocus={(e) => e.currentTarget.select()}
      rightSection={
        <CopyButton value={value}>
          {({ copied, copy }) => (
            <ActionIcon variant="subtle" color={copied ? 'grass' : 'gray'} onClick={copy} aria-label={t('team.editors.copyInvite')}>
              {copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
            </ActionIcon>
          )}
        </CopyButton>
      }
    />
  );
}

// ---------------------------------------------------------------- activity

const FIELDS = ['name', 'mc_version', 'loader', 'loader_version', 'mod_ids', 'pinned', 'ignored_warnings', 'files', 'ignored_files', 'instance_settings', 'own_mods'] as const;
const fieldLabel = (f: string) => ((FIELDS as readonly string[]).includes(f) ? i18n.t(`team.activity.fields.${f as (typeof FIELDS)[number]}`) : f);

const n = (d: Record<string, unknown>, k: string) => Number(d[k] ?? 0);

function describe(a: PackActivity): { icon: ReactNode; text: string } {
  const d = a.data;
  const t = i18n.t;
  switch (a.action) {
    case 'pack.edit': {
      const fields = ((d.fields as string[]) ?? []).map(fieldLabel);
      return { icon: <IconPencil size={14} />, text: fields.length ? t('team.activity.editFields', { fields: fields.join(', ') }) : t('team.activity.edit') };
    }
    case 'pack.dev_push': {
      const parts = (['added', 'updated', 'removed', 'files', 'conflicts'] as const).filter((k) => n(d, k)).map((k) => t(`team.activity.parts.${k}`, { count: n(d, k) }));
      return { icon: <IconUpload size={14} />, text: parts.length ? t('team.activity.devPushParts', { parts: parts.join(', ') }) : t('team.activity.devPush') };
    }
    case 'pack.own_mod': {
      const vars = { name: String(d.name ?? ''), version: String(d.version ?? '') };
      return { icon: <IconUpload size={14} />, text: (d.updated ? t('team.activity.ownUpdated', vars) : t('team.activity.ownUploaded', vars)).trim() };
    }
    case 'pack.publish':
      return {
        icon: <IconRocket size={14} />,
        text: t('team.activity.publish', { number: d.number, channel: t(d.channel === 'stable' ? 'packVersions.channel.stable' : 'packVersions.channel.test') }),
      };
    case 'pack.promote':
      return { icon: <IconStar size={14} />, text: t('team.activity.promote', { number: d.number }) };
    case 'pack.restore':
      return { icon: <IconPencil size={14} />, text: t('team.activity.restore', { number: d.number }) };
    case 'pack.join':
      return { icon: <IconUserPlus size={14} />, text: t('team.activity.join') };
    case 'pack.leave':
      return { icon: <IconDoorExit size={14} />, text: t('team.activity.leave') };
    case 'pack.member_remove':
      return { icon: <IconUserMinus size={14} />, text: t('team.activity.memberRemove', { name: d.name || t('team.activity.anEditor') }) };
    case 'pack.invite':
      return { icon: <IconLink size={14} />, text: t('team.activity.invite') };
    case 'pack.invite_off':
      return { icon: <IconLinkOff size={14} />, text: t('team.activity.inviteOff') };
    case 'pack.dev_key':
      return { icon: <IconActivity size={14} />, text: t('team.activity.devKey') };
    case 'pack.dev_key_revoke':
      return { icon: <IconActivity size={14} />, text: t('team.activity.devKeyRevoke') };
    case 'pack.share_token':
      return { icon: <IconLink size={14} />, text: t('team.activity.shareToken') };
    default:
      return { icon: <IconActivity size={14} />, text: a.action };
  }
}

export function ActivityCard({ pack }: { pack: Pack }) {
  const { t } = useTranslation();
  const { items, error, more, loadMore } = usePackActivity(pack.id, pack.updatedAt);
  return (
    <Card p="md">
      <SectionTitle icon={<IconActivity size={14} />}>{t('team.activity.title')}</SectionTitle>
      {error && (
        <Text size="sm" c="red">
          {error}
        </Text>
      )}
      {items && !items.length && (
        <Text size="sm" c="dimmed">
          {t('team.activity.empty')}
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
                    <b>{a.user || t('team.activity.someone')}</b> {text}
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
              {t('common.loadMore')}
            </Button>
          )}
        </Stack>
      )}
    </Card>
  );
}

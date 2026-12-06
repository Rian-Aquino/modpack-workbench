import { useEffect, useMemo, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { ActionIcon, Alert, Anchor, Badge, Box, Button, Card, Grid, Group, Select, Stack, Tabs, Text, Textarea, TextInput, Title, UnstyledButton } from '@mantine/core';
import { IconBinaryTree2, IconBulb, IconConfetti, IconLock, IconLogin2, IconPlugConnectedX, IconRefresh, IconShieldCheck, IconTagOff } from '@tabler/icons-react';
import { confirmAction } from '../lib/notify';
import { acceptedTags, loadTags, mergeTag, proposeTag, tagColor, updateTag, useModTags, useTagIndex, type TagIndex } from '../lib/community';
import { searchMods } from '../lib/mods';
import type { ModInfo } from '../lib/types';
import { goLogin, isModerator, useCurrentUser } from '../lib/auth';
import { api } from '../lib/api';
import { go } from '../lib/router';
import { EnvBadge, fmtDownloads, ModIcon, SourceBadge } from '../components/common';
import { CTagChip, ModTagVoter, pct } from '../components/community';
import { ActionLink, Empty, LoadingRows, Page, PageHeader, SectionTitle } from '../components/ui';
import { locale } from '../i18n';
import { TAG_KINDS, wilson, type CommunityTag, type TagKind } from '../../shared/community';

type Tab = 'tree' | 'propose' | 'triage' | 'moderation';

export function TagsPage({ arg }: { arg?: string }) {
  const { t: tr } = useTranslation();
  const { user } = useCurrentUser();
  const index = useTagIndex();
  const tab: Tab | 'detail' = !arg ? 'tree' : (['propose', 'triage', 'moderation'] as string[]).includes(arg) ? (arg as Tab) : 'detail';
  const proposedCount = index.tags.filter((t) => t.status === 'proposed').length;

  return (
    <Page>
      <PageHeader title={tr('tags.title')} description={<Trans i18nKey="tags.description" components={{ b: <b /> }} />} />
      <Tabs value={tab === 'detail' ? 'tree' : tab} onChange={(v) => go(v === 'tree' ? 'tags' : `tags/${v}`)} mb="md">
        <Tabs.List>
          <Tabs.Tab value="tree" leftSection={<IconBinaryTree2 size={16} />}>
            {tr('tags.tabs.tree')}
          </Tabs.Tab>
          <Tabs.Tab value="triage" leftSection={<IconTagOff size={16} />}>
            {tr('tags.tabs.triage')}
          </Tabs.Tab>
          <Tabs.Tab value="propose" leftSection={<IconBulb size={16} />}>
            {tr('tags.tabs.propose')}
          </Tabs.Tab>
          {isModerator(user) && (
            <Tabs.Tab
              value="moderation"
              leftSection={<IconShieldCheck size={16} />}
              rightSection={
                proposedCount > 0 ? (
                  <Badge size="xs" color="yellow" circle>
                    {proposedCount}
                  </Badge>
                ) : undefined
              }
            >
              {tr('tags.tabs.moderation')}
            </Tabs.Tab>
          )}
        </Tabs.List>
      </Tabs>
      {index.state === 'error' ? (
        <Empty
          icon={<IconPlugConnectedX size={26} />}
          title={tr('tags.serverDown')}
          action={
            <Button variant="default" leftSection={<IconRefresh size={16} />} onClick={() => loadTags(true)}>
              {tr('tags.tryAgain')}
            </Button>
          }
        >
          {index.error}
        </Empty>
      ) : index.state !== 'ready' ? (
        <LoadingRows count={8} height={36} />
      ) : tab === 'tree' ? (
        <Tree index={index} />
      ) : tab === 'detail' ? (
        <TagDetail index={index} id={arg!} />
      ) : tab === 'propose' ? (
        <ProposeForm index={index} />
      ) : tab === 'triage' ? (
        <Triage />
      ) : (
        <Moderation index={index} />
      )}
    </Page>
  );
}

// ---------------- tree ----------------

function Tree({ index }: { index: TagIndex }) {
  const { t: tr } = useTranslation();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Set<string>>(() => new Set(index.children(null).map((t) => t.id)));
  const s = q.trim().toLowerCase();
  const matches = (t: CommunityTag): boolean => !s || t.name.toLowerCase().includes(s) || t.description.toLowerCase().includes(s) || index.children(t.id).some(matches);

  const Node = ({ t, depth }: { t: CommunityTag; depth: number }) => {
    const kids = index.children(t.id).filter(matches);
    const isOpen = !!s || open.has(t.id);
    const toggle = () => {
      const n = new Set(open);
      if (n.has(t.id)) n.delete(t.id);
      else n.add(t.id);
      setOpen(n);
    };
    return (
      <>
        <Group className="tree-row" gap={6} wrap="nowrap" py={4} pr={4} pl={depth * 20 + 4}>
          <ActionIcon size="sm" variant="subtle" color="gray" style={{ visibility: kids.length ? 'visible' : 'hidden' }} onClick={toggle}>
            {isOpen ? '▾' : '▸'}
          </ActionIcon>
          {t.kind === 'category' ? (
            <UnstyledButton onClick={toggle}>
              <Text fw={700} size="sm" c={depth === 0 ? tagColor(index, t.id) : undefined}>
                {t.name}
              </Text>
            </UnstyledButton>
          ) : (
            <CTagChip index={index} tagId={t.id} onClick={() => go(`tags/${t.id}`)} />
          )}
          {t.kind !== 'category' && (
            <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
              {tr(`community.tagKind.${t.kind}.label`)}
            </Text>
          )}
          {t.status === 'proposed' && (
            <Badge size="xs" color="yellow">
              {tr('tags.tree.proposed')}
            </Badge>
          )}
          <Text size="xs" c="dimmed" truncate style={{ flex: 1 }}>
            {t.description}
          </Text>
          {t.kind !== 'category' && (
            <Text size="xs" c="dimmed" ta="right" miw={64} style={{ flexShrink: 0 }}>
              {tr('tags.tree.mods', { count: t.modCount })}
            </Text>
          )}
        </Group>
        {isOpen && kids.map((k) => <Node key={k.id} t={k} depth={depth + 1} />)}
      </>
    );
  };

  return (
    <Stack>
      <Group>
        <TextInput placeholder={tr('tags.tree.filter')} value={q} onChange={(e) => setQ(e.currentTarget.value)} w={280} />
        <Text size="xs" c="dimmed">
          {tr('tags.tree.summary', { count: index.votable.length })}
        </Text>
      </Group>
      <Card p={0}>
        {index
          .children(null)
          .filter(matches)
          .map((t) => (
            <Node key={t.id} t={t} depth={0} />
          ))}
      </Card>
    </Stack>
  );
}

// ---------------- detail ----------------

function TagDetail({ index, id }: { index: TagIndex; id: string }) {
  const { t: tr } = useTranslation();
  const { user } = useCurrentUser();
  const tag = index.byId.get(id);
  const [mods, setMods] = useState<{ id: string; name: string; iconUrl: string | null; up: number; down: number }[] | null>(null);
  useEffect(() => {
    setMods(null);
    api<typeof mods>(`/tags/${encodeURIComponent(id)}/mods`)
      .then(setMods)
      .catch(() => setMods([]));
  }, [id, tag?.modCount]);

  if (!tag) return <Empty icon={<IconTagOff size={26} />} title={tr('tags.detail.notFound')} />;
  if (tag.aliasOf)
    return (
      <Empty>
        <Trans i18nKey="tags.detail.merged" values={{ name: tag.name, target: index.byId.get(tag.aliasOf)?.name }} components={{ link: <Anchor href={`#/tags/${tag.aliasOf}`} /> }} />
      </Empty>
    );
  const children = index.children(id);
  return (
    <Grid gap="md" align="flex-start">
      <Grid.Col span={{ base: 12, lg: isModerator(user) ? 7 : 12 }}>
        <Card>
          <Stack gap="sm">
            <Text size="xs" c="dimmed">
              {index.path(id)}
            </Text>
            <Group gap="xs">
              <Title order={2} c={tagColor(index, id)}>
                {tag.kind === 'capability' && '◆ '}
                {tag.name}
              </Title>
              <Badge color="gray">{tr(`community.tagKind.${tag.kind}.label`)}</Badge>
              {tag.status !== 'approved' && <Badge color="yellow">{tag.status}</Badge>}
            </Group>
            <Text size="sm" c={tag.description ? undefined : 'dimmed'}>
              {tag.description || tr('tags.detail.noDescription')}
            </Text>
            <Text size="xs" c="dimmed">
              {tr(`community.tagKind.${tag.kind}.help`)}
            </Text>
            {children.length > 0 && (
              <Group gap={4}>
                <Text size="xs" c="dimmed">
                  {tr('tags.detail.subtags')}
                </Text>
                {children.map((c) => (
                  <CTagChip key={c.id} index={index} tagId={c.id} onClick={() => go(`tags/${c.id}`)} />
                ))}
              </Group>
            )}
            <Box mt="xs">
              <SectionTitle>{tr('tags.detail.mods')}</SectionTitle>
              {!mods ? (
                <Text size="sm" c="dimmed">
                  {tr('common.loading')}
                </Text>
              ) : !mods.length ? (
                <Text size="sm" c="dimmed">
                  {tr('tags.detail.noVotes')}
                </Text>
              ) : (
                <Stack gap={4}>
                  {mods.map((m) => (
                    <Group key={m.id} gap="sm" wrap="nowrap">
                      <ModIcon mod={m} />
                      <Anchor size="sm" href={`#/catalog/${m.id}`} style={{ flex: 1 }}>
                        {m.name}
                      </Anchor>
                      <Text size="xs" c="dimmed">
                        {tr('tags.detail.votes', { pct: pct(m.up, m.down), count: m.up + m.down, confidence: Math.round(wilson(m.up, m.down) * 100) })}
                      </Text>
                    </Group>
                  ))}
                </Stack>
              )}
            </Box>
          </Stack>
        </Card>
      </Grid.Col>
      {isModerator(user) && (
        <Grid.Col span={{ base: 12, lg: 5 }}>
          <TagEditor index={index} tag={tag} />
        </Grid.Col>
      )}
    </Grid>
  );
}

function TagEditor({ index, tag }: { index: TagIndex; tag: CommunityTag }) {
  const { t: tr } = useTranslation();
  const [name, setName] = useState(tag.name);
  const [description, setDescription] = useState(tag.description);
  const [kind, setKind] = useState<TagKind>(tag.kind);
  const [parentId, setParentId] = useState(tag.parentId ?? '');
  const [mergeInto, setMergeInto] = useState<string | null>(null);
  useEffect(() => {
    setName(tag.name);
    setDescription(tag.description);
    setKind(tag.kind);
    setParentId(tag.parentId ?? '');
  }, [tag]);
  return (
    <Card>
      <Stack gap="sm">
        <Title order={2}>{tr('tags.editor.title')}</Title>
        <TextInput label={tr('tags.editor.name')} value={name} onChange={(e) => setName(e.currentTarget.value)} />
        <Textarea label={tr('tags.editor.description')} autosize minRows={3} value={description} onChange={(e) => setDescription(e.currentTarget.value)} />
        <KindSelect value={kind} onChange={setKind} />
        <ParentSelect index={index} value={parentId} onChange={setParentId} exclude={tag.id} />
        <Group gap="xs">
          <Button onClick={() => updateTag(tag.id, { name, description, kind, parentId: parentId || null })}>{tr('common.save')}</Button>
          {tag.status === 'proposed' && (
            <Button variant="default" onClick={() => updateTag(tag.id, { status: 'approved' })}>
              {tr('tags.editor.approve')}
            </Button>
          )}
          {tag.status !== 'deprecated' && (
            <Button
              variant="light"
              color="red"
              onClick={() =>
                confirmAction({
                  title: tr('tags.editor.deprecate'),
                  message: tr('tags.editor.deprecateMsg'),
                  confirmLabel: tr('tags.editor.deprecate'),
                  danger: true,
                  onConfirm: () => updateTag(tag.id, { status: 'deprecated' }),
                })
              }
            >
              {tr('tags.editor.deprecate')}
            </Button>
          )}
          {tag.status === 'deprecated' && (
            <Button variant="default" onClick={() => updateTag(tag.id, { status: 'approved' })}>
              {tr('tags.editor.restore')}
            </Button>
          )}
        </Group>
        <SectionTitle>{tr('tags.editor.merge')}</SectionTitle>
        <Group gap="xs" wrap="nowrap">
          <Select
            style={{ flex: 1 }}
            searchable
            placeholder={tr('tags.editor.mergeTarget')}
            value={mergeInto}
            onChange={setMergeInto}
            data={index.votable.filter((t) => t.id !== tag.id).map((t) => ({ value: t.id, label: index.path(t.id) }))}
          />
          <Button
            color="red"
            variant="light"
            disabled={!mergeInto}
            onClick={() => {
              if (!mergeInto) return;
              confirmAction({
                title: tr('tags.editor.mergeTitle'),
                message: tr('tags.editor.mergeMsg', { name: tag.name, target: index.byId.get(mergeInto)?.name }),
                confirmLabel: tr('tags.editor.mergeConfirm'),
                danger: true,
                onConfirm: async () => {
                  await mergeTag(tag.id, mergeInto);
                  go(`tags/${mergeInto}`);
                },
              });
            }}
          >
            {tr('tags.editor.mergeConfirm')}
          </Button>
        </Group>
      </Stack>
    </Card>
  );
}

function KindSelect({ value, onChange }: { value: TagKind; onChange: (k: TagKind) => void }) {
  const { t: tr } = useTranslation();
  return (
    <Select
      label={tr('tags.kind')}
      allowDeselect={false}
      description={tr(`community.tagKind.${value}.help`)}
      data={TAG_KINDS.map((k) => ({ value: k, label: tr(`community.tagKind.${k}.label`) }))}
      value={value}
      onChange={(v) => v && onChange(v as TagKind)}
    />
  );
}

function ParentSelect({ index, value, onChange, exclude }: { index: TagIndex; value: string; onChange: (v: string) => void; exclude?: string }) {
  const { t: tr } = useTranslation();
  const options = index.tags.filter((t) => t.id !== exclude && t.status !== 'deprecated' && t.status !== 'rejected').sort((a, b) => index.path(a.id).localeCompare(index.path(b.id)));
  return (
    <Select
      label={tr('tags.parent')}
      searchable
      allowDeselect={false}
      value={value}
      onChange={(v) => onChange(v ?? '')}
      data={[{ value: '', label: tr('tags.root') }, ...options.map((t) => ({ value: t.id, label: index.path(t.id) }))]}
    />
  );
}

// ---------------- propose ----------------

function ProposeForm({ index }: { index: TagIndex }) {
  const { t: tr } = useTranslation();
  const { user } = useCurrentUser();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<TagKind>('capability');
  const [parentId, setParentId] = useState('');
  const similar = useMemo(() => {
    const s = name.trim().toLowerCase();
    if (s.length < 3) return [];
    return index.tags.filter((t) => t.name.toLowerCase().includes(s) || s.includes(t.name.toLowerCase())).slice(0, 6);
  }, [name, index]);

  if (!user)
    return (
      <Empty
        icon={<IconLock size={26} />}
        title={tr('tags.propose.signInTitle')}
        action={
          <Button leftSection={<IconLogin2 size={16} />} onClick={goLogin}>
            {tr('tags.propose.signIn')}
          </Button>
        }
      >
        {tr('tags.propose.signInHint')}
      </Empty>
    );
  return (
    <Card maw={640}>
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          {isModerator(user) ? tr('tags.propose.asModerator') : tr('tags.propose.asUser')}
        </Text>
        <TextInput label={tr('tags.editor.name')} value={name} onChange={(e) => setName(e.currentTarget.value)} placeholder={tr('tags.propose.namePlaceholder')} />
        {similar.length > 0 && (
          <Group gap={4}>
            <Text size="xs" c="yellow">
              {tr('tags.propose.similar')}
            </Text>
            {similar.map((t) => (
              <CTagChip key={t.id} index={index} tagId={t.id} onClick={() => go(`tags/${t.id}`)} />
            ))}
          </Group>
        )}
        <Textarea
          label={tr('tags.editor.description')}
          description={tr('tags.propose.descriptionHint')}
          autosize
          minRows={3}
          value={description}
          onChange={(e) => setDescription(e.currentTarget.value)}
        />
        <KindSelect value={kind} onChange={setKind} />
        <ParentSelect index={index} value={parentId} onChange={setParentId} />
        <Group>
          <Button
            disabled={!name.trim()}
            onClick={async () => {
              const r = await proposeTag({ name: name.trim(), description, kind, parentId: parentId || null }).catch(() => undefined);
              if (r) {
                setName('');
                setDescription('');
                go(`tags/${r.id}`);
              }
            }}
          >
            {isModerator(user) ? tr('tags.propose.create') : tr('tags.propose.send')}
          </Button>
        </Group>
      </Stack>
    </Card>
  );
}

// ---------------- triage ----------------

/** Queue of mods the server already knows that have no accepted tag yet (most downloaded first). */
function Triage() {
  const { t: tr } = useTranslation();
  const { user } = useCurrentUser();
  const index = useTagIndex();
  const [queue, setQueue] = useState<ModInfo[] | null>(null);
  const [total, setTotal] = useState(0);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  useEffect(() => {
    searchMods({ untagged: true, limit: 100 })
      .then((r) => {
        setQueue(r.hits);
        setTotal(r.total);
      })
      .catch((e) => setError((e as Error).message));
  }, []);
  const ids = useMemo(() => (queue ?? []).map((m) => m.id), [queue]);
  const scores = useModTags(ids);
  if (error)
    return (
      <Alert color="red" variant="light">
        {error}
      </Alert>
    );
  if (!queue) return <LoadingRows count={1} height={260} />;
  // a mod stays on screen until the person moves on, even after it gets a tag
  const rest = queue.filter((m) => !skipped.has(m.id));
  const mod = rest[0];
  const tagged = !!mod && acceptedTags(scores.get(mod.id)).some((s) => index.active(s.tagId));

  return (
    <Stack>
      <Text size="sm" c="dimmed">
        {tr('tags.triage.intro')}
      </Text>
      {!user && (
        <Text size="sm">
          <Trans i18nKey="tags.triage.signInToVote" components={{ link: <ActionLink onClick={goLogin} /> }} />
        </Text>
      )}
      {!mod ? (
        <Empty icon={<IconConfetti size={26} />} title={tr('tags.triage.emptyTitle')}>
          {tr('tags.triage.empty')}
        </Empty>
      ) : (
        <Card maw={760}>
          <Stack>
            <Group justify="space-between">
              <Text size="xs" c="dimmed">
                {tr('tags.triage.left', { count: Math.max(total - skipped.size, rest.length) })}
              </Text>
              <Button variant={tagged ? 'filled' : 'default'} onClick={() => setSkipped(new Set(skipped).add(mod.id))}>
                {tagged ? tr('tags.triage.next') : tr('tags.triage.skip')}
              </Button>
            </Group>
            <Group wrap="nowrap" align="flex-start">
              <ModIcon mod={mod} size="lg" />
              <Stack gap={6} style={{ minWidth: 0 }}>
                <Group gap="xs">
                  <Text fw={700} size="lg">
                    {mod.name}
                  </Text>
                  <SourceBadge mod={mod} />
                  <EnvBadge mod={mod} />
                  <Text size="xs" c="dimmed">
                    {tr('mods.downloads', { n: fmtDownloads(mod.downloads) })}
                  </Text>
                  <Anchor size="sm" href={mod.url} target="_blank" rel="noreferrer">
                    {tr('tags.triage.open')}
                  </Anchor>
                  <ActionLink onClick={() => go(`catalog/${mod.id}`)}>{tr('tags.triage.fullSheet')}</ActionLink>
                </Group>
                <Text size="sm" c="dimmed">
                  {mod.description}
                </Text>
                <Group gap={4}>
                  {mod.categories.map((c) => (
                    <Badge key={c} size="sm" variant="outline" color="gray">
                      {c}
                    </Badge>
                  ))}
                </Group>
              </Stack>
            </Group>
            <ModTagVoter mod={mod} />
          </Stack>
        </Card>
      )}
    </Stack>
  );
}

// ---------------- moderation ----------------

function Moderation({ index }: { index: TagIndex }) {
  const { t: tr } = useTranslation();
  const { user } = useCurrentUser();
  const proposed = index.tags.filter((t) => t.status === 'proposed');
  const [log, setLog] = useState<{ id: number; action: string; entity_id: string; data: string; created_at: number; user_name: string | null }[]>([]);
  const [users, setUsers] = useState<{ id: string; name: string; email: string; role: string }[]>([]);
  useEffect(() => {
    api<typeof log>('/admin/audit')
      .then(setLog)
      .catch(() => {});
    if (user?.role === 'admin')
      api<typeof users>('/admin/users')
        .then(setUsers)
        .catch(() => {});
  }, [user?.role, index.tags.length]);
  if (!isModerator(user)) return <Empty icon={<IconLock size={26} />} title={tr('tags.moderation.onlyModerators')} />;

  return (
    <Stack>
      <Card>
        <Title order={2} mb="sm">
          {tr('tags.moderation.proposed', { count: proposed.length })}
        </Title>
        {!proposed.length && (
          <Text size="sm" c="dimmed">
            {tr('tags.moderation.nothing')}
          </Text>
        )}
        <Stack gap={0}>
          {proposed.map((t) => (
            <Group key={t.id} className="tree-row" wrap="nowrap" py={6}>
              <Box style={{ flex: 1, minWidth: 0 }}>
                <Group gap={6}>
                  <Anchor size="sm" href={`#/tags/${t.id}`}>
                    {t.name}
                  </Anchor>
                  <Badge size="xs" color="gray">
                    {tr(`community.tagKind.${t.kind}.label`)}
                  </Badge>
                  <Text size="xs" c="dimmed">
                    {index.path(t.id)}
                  </Text>
                </Group>
                <Text size="xs" c="dimmed">
                  {t.description}
                </Text>
              </Box>
              <Button size="compact-sm" onClick={() => updateTag(t.id, { status: 'approved' })}>
                {tr('tags.moderation.approve')}
              </Button>
              <Button size="compact-sm" variant="default" onClick={() => go(`tags/${t.id}`)}>
                {tr('tags.moderation.editMerge')}
              </Button>
              <Button size="compact-sm" variant="light" color="red" onClick={() => updateTag(t.id, { status: 'rejected' })}>
                {tr('tags.moderation.reject')}
              </Button>
            </Group>
          ))}
        </Stack>
      </Card>

      {user?.role === 'admin' && users.length > 0 && (
        <Card>
          <Title order={2} mb="sm">
            {tr('tags.moderation.users')}
          </Title>
          <Stack gap={4}>
            {users.map((u) => (
              <Group key={u.id} gap="sm" wrap="nowrap">
                <Text size="sm" style={{ flex: 1 }}>
                  {u.name}{' '}
                  <Text span size="xs" c="dimmed">
                    {u.email}
                  </Text>
                </Text>
                <Select
                  size="xs"
                  w={140}
                  allowDeselect={false}
                  disabled={u.id === user.id}
                  value={u.role}
                  data={[
                    { value: 'user', label: tr('tags.moderation.roles.user') },
                    { value: 'moderator', label: tr('tags.moderation.roles.moderator') },
                    { value: 'admin', label: tr('tags.moderation.roles.admin') },
                  ]}
                  onChange={async (role) => {
                    if (!role) return;
                    await api(`/admin/users/${u.id}`, { method: 'PATCH', body: { role } });
                    setUsers(users.map((x) => (x.id === u.id ? { ...x, role } : x)));
                  }}
                />
              </Group>
            ))}
          </Stack>
        </Card>
      )}

      <Card>
        <Title order={2} mb="sm">
          {tr('tags.moderation.history')}
        </Title>
        <Stack gap={2}>
          {log.map((l) => (
            <Text key={l.id} size="xs">
              <Text span c="dimmed" inherit>
                {new Date(l.created_at).toLocaleString(locale())}
              </Text>{' '}
              · {l.user_name ?? '—'} · <b>{l.action}</b> {l.entity_id}
            </Text>
          ))}
        </Stack>
      </Card>
    </Stack>
  );
}

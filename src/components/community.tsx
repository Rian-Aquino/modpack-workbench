import { useMemo, useState } from 'react';
import { ActionIcon, Anchor, Badge, Box, Button, Collapse, Group, Select, Stack, Text, TextInput, Tooltip } from '@mantine/core';
import { IconChevronDown, IconChevronUp, IconTrash } from '@tabler/icons-react';
import type { ModInfo } from '../lib/types';
import { confirmAction } from '../lib/notify';
import { acceptedTags, createPair, deletePair, isCommunityMod, tagColor, useModTags, usePairs, useTagIndex, votePair, voteTag, type TagIndex } from '../lib/community';
import { useCurrentUser, goLogin, isModerator } from '../lib/auth';
import { suggestTags } from '../lib/featureKb';
import { go } from '../lib/router';
import { ModSearch, SearchBox } from './common';
import { ActionLink } from './ui';
import { isAccepted, PAIR_KINDS, PAIR_LABEL, PAIR_SHORT, pct, TAG_KIND_LABEL, type ModTagScore, type PairKind } from '../../shared/community';

export { pct };

export const PAIR_COLOR: Record<PairKind, string> = { incompatible: 'red', redundant: 'yellow', complementary: 'grass', needs_patch: 'blue' };

export function CTagChip({ index, tagId, score, onClick }: { index: TagIndex; tagId: string; score?: ModTagScore; onClick?: () => void }) {
  const t = index.byId.get(tagId);
  if (!t) return null;
  const color = tagColor(index, tagId);
  return (
    <Tooltip label={`${index.path(tagId)} · ${TAG_KIND_LABEL[t.kind]}${score ? ` · ${score.up} concordam, ${score.down} discordam` : ''}`}>
      <Badge
        color={color}
        variant="light"
        onClick={onClick}
        style={{ cursor: onClick ? 'pointer' : undefined, opacity: score && !isAccepted(score.up, score.down) ? 0.55 : 1, border: `1px solid ${color}55` }}
        rightSection={score ? <span style={{ opacity: 0.7 }}>{pct(score.up, score.down)}</span> : undefined}
      >
        {t.kind === 'capability' && '◆ '}
        {t.name}
      </Badge>
    </Tooltip>
  );
}

/** Chips das tags aceitas de um mod; sem tag, mostra "sem tag" (ou nada, com `quiet`). */
export function ModTagChips({ index, scores, max = 6, quiet }: { index: TagIndex; scores: ModTagScore[] | undefined; max?: number; quiet?: boolean }) {
  // só tags ativas (obsoletas, como as antigas "Só cliente", não aparecem)
  const acc = acceptedTags(scores).filter((s) => index.active(s.tagId));
  if (!acc.length)
    return quiet ? null : (
      <Text size="xs" c="dimmed">
        sem tag
      </Text>
    );
  return (
    <Group gap={4}>
      {acc.slice(0, max).map((s) => (
        <CTagChip key={s.tagId} index={index} tagId={s.tagId} />
      ))}
      {acc.length > max && (
        <Text size="xs" c="dimmed">
          +{acc.length - max}
        </Text>
      )}
    </Group>
  );
}

/** Busca de tag por nome/caminho. */
export function TagSearch({ index, exclude, onPick, placeholder, size }: { index: TagIndex; exclude?: Set<string>; onPick: (tagId: string) => void; placeholder?: string; size?: 'xs' | 'sm' }) {
  const [q, setQ] = useState('');
  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return index.votable.filter((t) => !exclude?.has(t.id) && (t.name.toLowerCase().includes(s) || index.path(t.id).toLowerCase().includes(s) || t.description.toLowerCase().includes(s))).slice(0, 12);
  }, [q, index, exclude]);
  return (
    <SearchBox
      size={size}
      value={q}
      onChange={setQ}
      items={results}
      getKey={(t) => t.id}
      onPick={(t) => onPick(t.id)}
      placeholder={placeholder ?? 'Buscar tag (ex.: culling, LOD, biomas)…'}
      renderItem={(t) => (
        <Stack gap={0}>
          <Group gap={6}>
            <Text size="sm" c={tagColor(index, t.id)}>
              {t.kind === 'capability' && '◆ '}
              {t.name}
            </Text>
            {t.status === 'proposed' && (
              <Badge size="xs" color="yellow">
                proposta
              </Badge>
            )}
          </Group>
          <Text size="xs" c="dimmed">
            {index.path(t.id)}
          </Text>
        </Stack>
      )}
      empty={
        <>
          Nenhuma tag encontrada.{' '}
          <Anchor size="sm" href="#/tags/propose" onMouseDown={() => setQ('')}>
            Propor “{q.trim()}” →
          </Anchor>
        </>
      }
    />
  );
}

export function VoteButtons({ up, down, mine, onVote, disabled }: { up: number; down: number; mine: number; onVote: (v: 1 | -1 | 0) => void; disabled?: boolean }) {
  return (
    <Group gap={2} wrap="nowrap">
      <Tooltip label="Concordo">
        <Button size="compact-xs" variant={mine === 1 ? 'filled' : 'subtle'} color={mine === 1 ? 'grass' : 'gray'} disabled={disabled} onClick={() => onVote(mine === 1 ? 0 : 1)}>
          <IconChevronUp size={14} style={{ marginRight: 2 }} />
          {up}
        </Button>
      </Tooltip>
      <Tooltip label="Discordo">
        <Button size="compact-xs" variant={mine === -1 ? 'filled' : 'subtle'} color={mine === -1 ? 'red' : 'gray'} disabled={disabled} onClick={() => onVote(mine === -1 ? 0 : -1)}>
          <IconChevronDown size={14} style={{ marginRight: 2 }} />
          {down}
        </Button>
      </Tooltip>
    </Group>
  );
}

/** Seção de tags da comunidade na ficha do mod: votar, adicionar, sugestões. */
export function ModTagVoter({ mod }: { mod: ModInfo }) {
  const index = useTagIndex();
  const { user } = useCurrentUser();
  const scores = useModTags([mod.id]).get(mod.id) ?? [];
  if (index.state === 'error')
    return (
      <Text size="sm" c="yellow">
        Servidor indisponível: {index.error}
      </Text>
    );

  const sorted = scores.filter((s) => index.active(s.tagId)).sort((a, b) => Number(isAccepted(b.up, b.down)) - Number(isAccepted(a.up, a.down)) || b.up - b.down - (a.up - a.down));
  const have = new Set(scores.map((s) => s.tagId));
  const suggestions = suggestTags(mod.slug, mod.categories).filter((t) => !have.has(t) && index.active(t));
  const vote = (tagId: string, v: 1 | -1 | 0) => (user ? voteTag(mod.id, tagId, v) : goLogin());

  return (
    <Stack gap={6}>
      {sorted.length === 0 && (
        <Text size="sm" c="dimmed">
          Nenhuma tag ainda. Adicione abaixo — sua tag conta como um voto “concordo”.
        </Text>
      )}
      {sorted.map((s) => (
        <Group key={s.tagId} justify="space-between" wrap="nowrap">
          <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
            <CTagChip index={index} tagId={s.tagId} score={s} onClick={() => go(`tags/${s.tagId}`)} />
            <Text size="xs" c="dimmed" truncate maw={200}>
              {index.path(s.tagId).split(' › ').slice(0, -1).join(' › ')}
            </Text>
          </Group>
          <VoteButtons up={s.up} down={s.down} mine={s.myVote} onVote={(v) => vote(s.tagId, v)} />
        </Group>
      ))}
      <TagSearch index={index} exclude={have} onPick={(id) => vote(id, 1)} placeholder="+ Adicionar tag…" />
      {suggestions.length > 0 && (
        <Group gap={4}>
          <Text size="xs" c="dimmed">
            Sugestões:
          </Text>
          {suggestions.map((t) => (
            <Tooltip key={t} label={index.path(t)}>
              <Button size="compact-xs" variant="subtle" color={tagColor(index, t)} onClick={() => vote(t, 1)}>
                + {index.byId.get(t)?.name}
              </Button>
            </Tooltip>
          ))}
        </Group>
      )}
      {!user && (
        <Text size="xs" c="dimmed">
          <ActionLink size="xs" onClick={goLogin}>
            Entre
          </ActionLink>{' '}
          para votar.
        </Text>
      )}
    </Stack>
  );
}

/** Relações deste mod com outros (redundante, complementar, incompatível…), votadas pela comunidade. */
export function PairRelations({ mod, onOpen }: { mod: ModInfo; onOpen?: (id: string) => void }) {
  const { user } = useCurrentUser();
  const claims = usePairs([mod.id], 'involving');
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<PairKind>('redundant');
  const [other, setOther] = useState<ModInfo | null>(null);
  const [note, setNote] = useState('');
  const [source, setSource] = useState('');
  if (!isCommunityMod(mod.id)) return null;

  const submit = async () => {
    if (!other) return;
    if (!user) return goLogin();
    await createPair(mod.id, other.id, kind, note, source);
    setOther(null);
    setNote('');
    setSource('');
    setOpen(false);
  };

  return (
    <Stack gap={6}>
      {claims.length === 0 && (
        <Text size="sm" c="dimmed">
          Nenhuma relação registrada.
        </Text>
      )}
      {claims.map((c) => {
        const otherId = c.modA === mod.id ? c.modB : c.modA;
        const otherName = c.modA === mod.id ? c.nameB : c.nameA;
        const accepted = isAccepted(c.up, c.down);
        return (
          <Group key={c.id} justify="space-between" wrap="nowrap" align="flex-start" style={{ opacity: accepted ? 1 : 0.6 }}>
            <Box style={{ minWidth: 0 }}>
              <Text size="sm" component="div">
                <Badge size="sm" color={PAIR_COLOR[c.kind] ?? 'gray'}>
                  {PAIR_SHORT[c.kind]}
                </Badge>{' '}
                com <ActionLink onClick={() => (onOpen ? onOpen(otherId) : go(`catalog/${otherId}`))}>{otherName}</ActionLink>{' '}
                <Text span size="xs" c="dimmed">
                  {pct(c.up, c.down)}
                </Text>
              </Text>
              {(c.note || c.sourceUrl) && (
                <Text size="xs" c="dimmed">
                  {c.note}{' '}
                  {c.sourceUrl && (
                    <Anchor size="xs" href={c.sourceUrl} target="_blank" rel="noreferrer">
                      fonte ↗
                    </Anchor>
                  )}
                </Text>
              )}
            </Box>
            <Group gap={2} wrap="nowrap">
              <VoteButtons up={c.up} down={c.down} mine={c.myVote} onVote={(v) => (user ? votePair(c.id, v) : goLogin())} />
              {isModerator(user) && (
                <Tooltip label="Apagar relação">
                  <ActionIcon size="sm" variant="subtle" color="red" onClick={() => confirmAction({ title: 'Apagar relação', message: 'Esta relação e os votos dela serão apagados.', confirmLabel: 'Apagar', danger: true, onConfirm: () => deletePair(c.id) })}>
                    <IconTrash size={14} />
                  </ActionIcon>
                </Tooltip>
              )}
            </Group>
          </Group>
        );
      })}
      <Box>
        <ActionLink size="sm" onClick={() => setOpen((o) => !o)}>
          {open ? '− Cancelar' : '+ Registrar relação com outro mod'}
        </ActionLink>
        <Collapse expanded={open}>
          <Stack gap={6} mt={6}>
            <Select allowDeselect={false} data={PAIR_KINDS.map((k) => ({ value: k, label: PAIR_LABEL[k] }))} value={kind} onChange={(v) => v && setKind(v as PairKind)} />
            {other ? (
              <Group gap="xs">
                <Text size="sm">
                  com <b>{other.name}</b>
                </Text>
                <Button size="compact-xs" variant="subtle" onClick={() => setOther(null)}>
                  trocar
                </Button>
              </Group>
            ) : (
              <ModSearch exclude={new Set([mod.id])} onPick={setOther} placeholder="Com qual mod?" />
            )}
            <TextInput placeholder="Observação (opcional)" value={note} onChange={(e) => setNote(e.currentTarget.value)} />
            <TextInput placeholder="Link de fonte: issue, wiki… (opcional)" value={source} onChange={(e) => setSource(e.currentTarget.value)} />
            <Button disabled={!other} onClick={submit}>
              Registrar
            </Button>
          </Stack>
        </Collapse>
      </Box>
    </Stack>
  );
}

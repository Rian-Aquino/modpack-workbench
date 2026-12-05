import { useEffect, useState } from 'react';
import { Badge, Group, Loader as Spinner, Select, Text } from '@mantine/core';
import { api } from '../lib/api';
import type { Loader, LoaderVersions } from '../lib/types';
import { loaderLabel } from '../lib/packCheck';

// lista por loader + MC, guardada enquanto a página estiver aberta
const cache = new Map<string, Promise<LoaderVersions>>();
function fetchLoaderVersions(loader: Loader, mc: string) {
  const key = `${loader}|${mc}`;
  let p = cache.get(key);
  if (!p) {
    p = api<LoaderVersions>(`/loader-versions?loader=${loader}&mc=${encodeURIComponent(mc)}`);
    cache.set(key, p);
    p.catch(() => cache.delete(key));
  }
  return p;
}

function useLoaderVersions(loader: Loader, mc: string) {
  const [state, setState] = useState<{ key: string; data?: LoaderVersions; error?: string }>({ key: '' });
  const key = `${loader}|${mc}`;
  useEffect(() => {
    let alive = true;
    fetchLoaderVersions(loader, mc).then(
      (data) => alive && setState({ key, data }),
      (e) => alive && setState({ key, error: (e as Error).message }),
    );
    return () => {
      alive = false;
    };
  }, [key, loader, mc]);
  // enquanto carrega a lista do novo par (loader, MC), não mostra a do par anterior
  return state.key === key ? state : { key };
}

/**
 * Versão do loader: só valores da lista oficial, com busca. Se o valor atual não existir para o par
 * (loader, MC) — pack novo, troca de MC ou de loader —, escolhe sozinho a estável mais nova.
 */
export function LoaderVersionSelect({
  loader,
  mc,
  value,
  onChange,
  size = 'xs',
  w = 190,
  label = 'Versão do loader',
}: {
  loader: Loader;
  mc: string;
  value: string;
  onChange: (v: string) => void;
  size?: 'xs' | 'sm';
  w?: number;
  label?: string;
}) {
  const { data, error } = useLoaderVersions(loader, mc);
  const known = !!data?.versions.some((v) => v.version === value);

  useEffect(() => {
    if (data?.recommended && !known) onChange(data.recommended);
  }, [data, known]); // eslint-disable-line react-hooks/exhaustive-deps

  const stable = new Map(data?.versions.map((v) => [v.version, v.stable]));
  return (
    <Select
      label={label}
      size={size}
      w={w}
      searchable
      allowDeselect={false}
      limit={200}
      placeholder={!data && !error ? 'Carregando…' : data && !data.versions.length ? 'Nenhuma versão' : 'Escolha a versão'}
      rightSection={!data && !error ? <Spinner size={14} /> : undefined}
      data={data?.versions.map((v) => v.version) ?? []}
      value={known ? value : null}
      onChange={(v) => v && onChange(v)}
      nothingFoundMessage="Nenhuma versão com esse número"
      error={error ? 'Não foi possível carregar as versões' : data && !data.versions.length ? `O ${loaderLabel(loader)} não tem versão para o MC ${mc}` : undefined}
      comboboxProps={{ width: 240, position: 'bottom-start' }}
      renderOption={({ option }) => (
        <Group gap={6} wrap="nowrap" justify="space-between" w="100%">
          <Text size="sm">{option.value}</Text>
          {option.value === data?.recommended ? (
            <Badge size="xs" variant="light" color="grass">
              recomendada
            </Badge>
          ) : stable.get(option.value) === false ? (
            <Badge size="xs" variant="light" color="yellow">
              beta
            </Badge>
          ) : null}
        </Group>
      )}
    />
  );
}

import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Group, Loader as Spinner, Select, Text } from '@mantine/core';
import { api } from '../lib/api';
import type { Loader, LoaderVersions } from '../lib/types';
import { loaderLabel } from '../lib/packCheck';

// list per loader + MC, kept while the page is open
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
  // while the list for the new (loader, MC) pair loads, don't show the previous pair's
  return state.key === key ? state : { key };
}

/**
 * Loader version: only values from the official list, searchable. If the current value doesn't exist for the
 * (loader, MC) pair — new pack, MC or loader change — it picks the newest stable one by itself.
 */
export function LoaderVersionSelect({
  loader,
  mc,
  value,
  onChange,
  size = 'xs',
  w = 190,
  label,
}: {
  loader: Loader;
  mc: string;
  value: string;
  onChange: (v: string) => void;
  size?: 'xs' | 'sm';
  w?: number;
  label?: string;
}) {
  const { t } = useTranslation();
  const { data, error } = useLoaderVersions(loader, mc);
  const known = !!data?.versions.some((v) => v.version === value);

  useEffect(() => {
    if (data?.recommended && !known) onChange(data.recommended);
  }, [data, known]); // eslint-disable-line react-hooks/exhaustive-deps

  const stable = new Map(data?.versions.map((v) => [v.version, v.stable]));
  return (
    <Select
      label={label ?? t('versions.loaderVersion.label')}
      size={size}
      w={w}
      searchable
      allowDeselect={false}
      limit={200}
      placeholder={!data && !error ? t('versions.loaderVersion.loading') : data && !data.versions.length ? t('versions.loaderVersion.none') : t('versions.loaderVersion.choose')}
      rightSection={!data && !error ? <Spinner size={14} /> : undefined}
      data={data?.versions.map((v) => v.version) ?? []}
      value={known ? value : null}
      onChange={(v) => v && onChange(v)}
      nothingFoundMessage={t('versions.loaderVersion.nothingFound')}
      error={error ? t('versions.loaderVersion.loadFailed') : data && !data.versions.length ? t('versions.loaderVersion.noneForMc', { loader: loaderLabel(loader), mc }) : undefined}
      comboboxProps={{ width: 240, position: 'bottom-start' }}
      renderOption={({ option }) => (
        <Group gap={6} wrap="nowrap" justify="space-between" w="100%">
          <Text size="sm">{option.value}</Text>
          {option.value === data?.recommended ? (
            <Badge size="xs" variant="light" color="grass">
              {t('versions.loaderVersion.recommended')}
            </Badge>
          ) : stable.get(option.value) === false ? (
            <Badge size="xs" variant="light" color="yellow">
              {t('versions.loaderVersion.beta')}
            </Badge>
          ) : null}
        </Group>
      )}
    />
  );
}

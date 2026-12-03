import { useEffect, useState, type ReactNode } from 'react';
import { Avatar, Badge, Combobox, Group, Loader, Text, TextInput, Tooltip, useCombobox } from '@mantine/core';
import { IconDeviceDesktop, IconDevicesPc, IconHelpCircle, IconServer } from '@tabler/icons-react';
import { ENV_LABEL, envDetail, modEnv, type ModEnv, type ModInfo } from '../lib/types';
import { searchMods } from '../lib/mods';

export function ModIcon({ mod, size }: { mod: { iconUrl?: string | null; name: string }; size?: 'lg' | 'xl' }) {
  return (
    <Avatar src={mod.iconUrl || null} alt="" size={size === 'xl' ? 64 : size === 'lg' ? 48 : 30} radius={size ? 'md' : 'sm'} color="gray" variant="filled">
      {mod.name.slice(0, 1).toUpperCase()}
    </Avatar>
  );
}

export function SourceBadge({ mod }: { mod: Pick<ModInfo, 'source'> }) {
  return mod.source === 'curseforge' ? (
    <Badge size="xs" color="orange">
      CurseForge
    </Badge>
  ) : (
    <Badge size="xs" color="teal">
      Modrinth
    </Badge>
  );
}

export const ENV_COLOR: Record<ModEnv, string> = { client: 'blue', server: 'orange', both: 'violet', unknown: 'gray' };
export const ENV_ICON: Record<ModEnv, typeof IconServer> = { client: IconDeviceDesktop, server: IconServer, both: IconDevicesPc, unknown: IconHelpCircle };

/** Selo do lado onde o mod roda: Cliente, Servidor ou Ambos. */
export function EnvBadge({ mod, size = 'sm' }: { mod: Pick<ModInfo, 'clientSide' | 'serverSide'>; size?: 'xs' | 'sm' | 'md' }) {
  const env = modEnv(mod);
  const Icon = ENV_ICON[env];
  return (
    <Tooltip label={envDetail(mod)} multiline maw={260}>
      <Badge size={size} color={ENV_COLOR[env]} variant="light" leftSection={<Icon size={size === 'xs' ? 10 : 12} />}>
        {ENV_LABEL[env]}
      </Badge>
    </Tooltip>
  );
}

export const fmtDownloads = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} mi` : n >= 1e3 ? `${Math.round(n / 1e3)} mil` : String(n));

/** Campo de texto com lista de resultados embaixo (genérico, usado nas buscas de mod e de tag). */
export function SearchBox<T>({
  value,
  onChange,
  items,
  getKey,
  renderItem,
  onPick,
  placeholder,
  loading,
  empty,
  size = 'sm',
}: {
  value: string;
  onChange: (q: string) => void;
  items: T[];
  getKey: (item: T) => string;
  renderItem: (item: T) => ReactNode;
  onPick: (item: T) => void;
  placeholder?: string;
  loading?: boolean;
  empty?: ReactNode;
  size?: 'xs' | 'sm';
}) {
  const combobox = useCombobox({ onDropdownClose: () => combobox.resetSelectedOption() });
  const show = value.trim().length > 0 && (items.length > 0 || !!empty);
  useEffect(() => {
    combobox.selectFirstOption();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);
  return (
    <Combobox
      store={combobox}
      onOptionSubmit={(key) => {
        const it = items.find((i) => getKey(i) === key);
        if (it) onPick(it);
        onChange('');
        combobox.closeDropdown();
      }}
    >
      <Combobox.Target>
        <TextInput
          size={size}
          placeholder={placeholder}
          value={value}
          rightSection={loading ? <Loader size={14} /> : null}
          onChange={(e) => {
            onChange(e.currentTarget.value);
            combobox.openDropdown();
          }}
          onFocus={() => combobox.openDropdown()}
          onBlur={() => combobox.closeDropdown()}
        />
      </Combobox.Target>
      <Combobox.Dropdown hidden={!show}>
        <Combobox.Options mah={320} style={{ overflowY: 'auto' }}>
          {items.map((it) => (
            <Combobox.Option key={getKey(it)} value={getKey(it)}>
              {renderItem(it)}
            </Combobox.Option>
          ))}
          {items.length === 0 && empty && <Combobox.Empty>{empty}</Combobox.Empty>}
        </Combobox.Options>
      </Combobox.Dropdown>
    </Combobox>
  );
}

/** Campo que busca mods (no Modrinth, via servidor) e devolve o escolhido. */
export function ModSearch({ onPick, exclude, placeholder }: { onPick: (mod: ModInfo) => void; exclude?: Set<string>; placeholder?: string }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<ModInfo[]>([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const s = q.trim();
    if (s.length < 2) return setResults([]);
    setLoading(true);
    const t = setTimeout(() => {
      searchMods({ q: s, limit: 10 })
        .then((r) => setResults(r.hits))
        .catch(() => setResults([]))
        .finally(() => setLoading(false));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  const shown = q.trim().length >= 2 ? results.filter((m) => !exclude?.has(m.id)) : [];
  return (
    <SearchBox
      value={q}
      onChange={setQ}
      items={shown}
      loading={loading}
      getKey={(m) => m.id}
      onPick={onPick}
      placeholder={placeholder ?? 'Buscar mod…'}
      renderItem={(m) => (
        <Group gap="xs" wrap="nowrap">
          <ModIcon mod={m} />
          <Text size="sm" truncate>
            {m.name}
          </Text>
          <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
            {fmtDownloads(m.downloads)} downloads
          </Text>
        </Group>
      )}
    />
  );
}
